using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;
using POSSystem.Data;
using POSSystem.Inventory;
using POSSystem.Loyalty;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // M4 on real PostgreSQL: moving a group of tables into its schema keeps every row, the down migration moves
    // them back to public with every row, and the app still takes an order and makes a bill afterwards.
    [Collection("Postgres")]   // one real-database test class at a time, so Docker is not overloaded
    public class SchemaMovePostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public SchemaMovePostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        private bool DockerMissing()
        {
            if (_pg.Container != null) return false;
            Assert.True(string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CI")), "Docker is required in CI: " + _pg.DockerError);
            return true;
        }

        private WebApplicationFactory<Program> CreateFactory()
        {
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "m4_" + Guid.NewGuid().ToString("N") }.ConnectionString;
            return _factory.WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Development");
                builder.UseSetting("Admin:Email", "admin@test.local");
                builder.UseSetting("Admin:Password", "Test-Passw0rd!");
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseNpgsql(cs));
                });
            });
        }

        private static async Task<HttpClient> SignIn(WebApplicationFactory<Program> factory)
        {
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);
            return client;
        }

        // Rows in every group: a guest with points, a stock item with a move, a menu item, and an order with its bill.
        private static async Task<int> FillRows(WebApplicationFactory<Program> factory)
        {
            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = await db.Tenants.IgnoreQueryFilters().SingleAsync(t => t.Id == 1);
            tenant.Capabilities = null;
            var outlet = await db.Outlets.IgnoreQueryFilters().SingleAsync(o => o.Id == 1);
            outlet.BusinessDayStartHour = TestBusinessDay.SafeStartHour(outlet.TimeZone, DateTime.UtcNow);
            var category = new MenuCategory { Name = "M4 Move Snacks", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var customer = new Customer { Name = "M4 Move Guest", Phone = "9000000401", ConsentAt = DateTime.UtcNow, Points = 10 };
            db.Customers.Add(customer);
            var stock = new StockItem { Name = "M4 Move Paneer", Unit = "kg", Quantity = 2m };
            db.StockItems.Add(stock);
            await db.SaveChangesAsync();
            db.LoyaltyMoves.Add(new LoyaltyMove { CustomerId = customer.Id, Kind = LoyaltyKind.Adjust, Points = 10, BalanceAfter = 10 });
            db.StockMoves.Add(new StockMove { StockItemId = stock.Id, Kind = StockMoveKind.Purchase, Change = 2m, QuantityAfter = 2m });
            var item = new MenuItem { Name = "M4 Move Samosa", Price = 20m, Category = category.Name, CategoryId = category.Id };
            db.MenuItems.Add(item);
            await db.SaveChangesAsync();
            return item.Id;
        }

        private static async Task OrderAndBill(HttpClient client, int menuItemId)
        {
            var order = await client.PostAsJsonAsync("/api/orders", new { orderType = "Takeaway", customerName = "M4 Move", clientOrderId = Guid.NewGuid(), items = new[] { new { menuItemId, quantity = 1 } } });
            Assert.Equal(HttpStatusCode.OK, order.StatusCode);
            var orderId = JsonDocument.Parse(await order.Content.ReadAsStringAsync()).RootElement.GetProperty("orderId").GetInt32();
            Assert.Equal(HttpStatusCode.OK, (await client.PutAsJsonAsync($"/api/orders/{orderId}/status", new { status = "Completed" })).StatusCode);
            var bill = await client.PostAsJsonAsync($"/api/orders/{orderId}/bill", new { });
            Assert.Equal(HttpStatusCode.Created, bill.StatusCode);
        }

        // "Table=rows" for each table and the total of rows, after checking that each table is in exactly one schema: the expected one.
        private static async Task<(string Text, long Total)> Counts(NpgsqlConnection conn, IEnumerable<(string Table, string Schema)> tables, Func<(string Table, string Schema), string> expectedSchema)
        {
            var counts = new List<string>();
            long total = 0;
            foreach (var t in tables.OrderBy(t => t.Table, StringComparer.Ordinal))
            {
                var schema = expectedSchema(t);
                await using (var find = new NpgsqlCommand("SELECT string_agg(table_schema, ',') FROM information_schema.tables WHERE table_name = @t", conn))
                {
                    find.Parameters.AddWithValue("t", t.Table);
                    Assert.Equal(schema, (await find.ExecuteScalarAsync()) as string);
                }
                await using var count = new NpgsqlCommand($"SELECT count(*) FROM {schema}.\"{t.Table}\"", conn);
                var rows = (long)(await count.ExecuteScalarAsync())!;
                counts.Add($"{t.Table}={rows}");
                total += rows;
            }
            return (string.Join(",", counts), total);
        }

        // Tables that a migration after the move makes in a moved schema. Going down past the move drops them,
        // so they are checked apart: in their schema before, gone after the down migration, back after the up one.
        private static readonly string[] MadeAfterMove = { "PaymentChanges" };

        [Fact]
        public void MadeAfterMove_TablesAreInTheSchemaList()
        {
            var listed = AppDbContext.TableSchemas.SelectMany(s => s.Tables).ToHashSet(StringComparer.Ordinal);
            Assert.All(MadeAfterMove, t => Assert.Contains(t, listed));
        }

        // Checks that none of the tables is left in any schema.
        private static async Task Gone(NpgsqlConnection conn, IEnumerable<(string Table, string Schema)> tables)
        {
            foreach (var t in tables)
            {
                await using var find = new NpgsqlCommand("SELECT count(*) FROM information_schema.tables WHERE table_name = @t", conn);
                find.Parameters.AddWithValue("t", t.Table);
                Assert.Equal(0L, (long)(await find.ExecuteScalarAsync())!);
            }
        }

        // Moves the group back to public (down migration of migrationName) and in again; rows stay the same each time.
        private async Task MoveKeepsRows(string migrationName, params string[] schemas)
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = await SignIn(factory);
            var menuItemId = await FillRows(factory);
            await OrderAndBill(client, menuItemId);

            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(schemas.Length, AppDbContext.TableSchemas.Count(s => schemas.Contains(s.Schema)));
            var tables = AppDbContext.TableSchemas.Where(s => schemas.Contains(s.Schema))
                .SelectMany(s => s.Tables.Select(t => (Table: t, s.Schema))).ToList();

            var migrations = db.Database.GetMigrations().ToList();
            var index = migrations.FindIndex(m => m.EndsWith("_" + migrationName, StringComparison.Ordinal));
            Assert.True(index > 0, "Migration not found: " + migrationName);

            await using var conn = new NpgsqlConnection(db.Database.GetConnectionString());
            await conn.OpenAsync();
            var later = tables.Where(t => MadeAfterMove.Contains(t.Table)).ToList();
            tables = tables.Except(later).ToList();
            var inSchema = await Counts(conn, tables, t => t.Schema);
            Assert.True(inSchema.Total > 0, "The test made no rows in " + string.Join(", ", schemas));
            await Counts(conn, later, t => t.Schema);

            var migrator = db.GetService<IMigrator>();
            await migrator.MigrateAsync(migrations[index - 1]);
            Assert.Equal(inSchema.Text, (await Counts(conn, tables, _ => "public")).Text);
            await Gone(conn, later);

            await migrator.MigrateAsync();
            Assert.Equal(inSchema.Text, (await Counts(conn, tables, t => t.Schema)).Text);
            await Counts(conn, later, t => t.Schema);
            Assert.Empty(await db.Database.GetPendingMigrationsAsync());

            // The app still sells with the tables in their schema.
            await OrderAndBill(client, menuItemId);
        }

        [Fact]
        public Task Loyalty_MovesBothWays_KeepingEveryRow() => MoveKeepsRows("M4aLoyaltySchema", "loyalty");

        [Fact]
        public Task Stock_MovesBothWays_KeepingEveryRow() => MoveKeepsRows("M4bStockSchema", "stock");

        [Fact]
        public Task PlatformAndCore_MoveBothWays_KeepingEveryRow() => MoveKeepsRows("M4cPlatformCoreSchema", "platform", "core");

        [Fact]
        public Task MenuAndRestaurant_MoveBothWays_KeepingEveryRow() => MoveKeepsRows("M4dMenuRestaurantSchema", "menu", "restaurant");

        [Fact]
        public Task Billing_MovesBothWays_KeepingEveryRow() => MoveKeepsRows("M4eBillingSchema", "billing");

        [Fact]
        public async Task UnknownMigration_IsReported()
        {
            if (DockerMissing()) return;
            var ex = await Assert.ThrowsAsync<Xunit.Sdk.TrueException>(() => MoveKeepsRows("NoSuchMigration", "loyalty"));
            Assert.Contains("Migration not found: NoSuchMigration", ex.Message);
        }

        [Fact]
        public async Task UnknownSchema_IsRefused()
        {
            if (DockerMissing()) return;
            await Assert.ThrowsAsync<Xunit.Sdk.EqualException>(() => MoveKeepsRows("M4aLoyaltySchema", "nosuchschema"));
        }
    }
}
