using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;
using POSSystem.Data;
using POSSystem.Inventory;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // ST5b on real PostgreSQL: the new StockMoves.KitchenOrderId column, the Returned kind in the text column and numeric(12,3) amounts.
    [Collection("Postgres")]
    public class StockReturnPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public StockReturnPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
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
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "st5b_" + Guid.NewGuid().ToString("N") }.ConnectionString;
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

        // Signs in as the seeded admin and returns the client.
        private static async Task<System.Net.Http.HttpClient> SignIn(WebApplicationFactory<Program> factory)
        {
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);
            return client;
        }

        // A safe business-day start hour, a stock item "St5b Pg Paneer" (kg, 2) and a menu item of the same name sold by kg, linked to it; returns (menuItemId, stockId).
        private static async Task<(int MenuItemId, int StockId)> AddLinkedPaneer(WebApplicationFactory<Program> factory)
        {
            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = await db.Tenants.IgnoreQueryFilters().SingleAsync(t => t.Id == 1);
            tenant.Capabilities = null;
            var outlet = await db.Outlets.IgnoreQueryFilters().SingleAsync(o => o.Id == 1);
            outlet.BusinessDayStartHour = TestBusinessDay.SafeStartHour(outlet.TimeZone, DateTime.UtcNow);
            var category = new MenuCategory { Name = "St5b Pg Dairy", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var stock = new StockItem { Name = "St5b Pg Paneer", Unit = "kg", Quantity = 2m };
            db.StockItems.Add(stock);
            await db.SaveChangesAsync();
            var item = new MenuItem { Name = "St5b Pg Paneer", Price = 400m, Category = "St5b Pg Dairy", CategoryId = category.Id, SellUnit = "kg" };
            db.MenuItems.Add(item);
            await db.SaveChangesAsync();
            db.StockLinks.Add(new StockLink { MenuItemId = item.Id, StockItemId = stock.Id });
            await db.SaveChangesAsync();
            return (item.Id, stock.Id);
        }

        [Fact]
        public async Task CreditNote_PutsBack0point1Kg_InRealColumns()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = await SignIn(factory);
            var (menuItemId, stockId) = await AddLinkedPaneer(factory);

            var order = await client.PostAsJsonAsync("/api/orders", new { orderType = "Takeaway", customerName = "St5b Pg", clientOrderId = Guid.NewGuid(), items = new[] { new { menuItemId, quantity = 1, measure = 0.1m } } });
            Assert.Equal(HttpStatusCode.OK, order.StatusCode);
            var orderId = JsonDocument.Parse(await order.Content.ReadAsStringAsync()).RootElement.GetProperty("orderId").GetInt32();
            Assert.Equal(HttpStatusCode.OK, (await client.PutAsJsonAsync($"/api/orders/{orderId}/status", new { status = "Completed" })).StatusCode);

            var bill = await client.PostAsJsonAsync($"/api/orders/{orderId}/bill", new { });
            Assert.Equal(HttpStatusCode.Created, bill.StatusCode);
            var billBody = JsonDocument.Parse(await bill.Content.ReadAsStringAsync()).RootElement;
            var billId = billBody.GetProperty("id").GetInt32();
            var version = billBody.GetProperty("version").GetInt32();

            using (var moveScope = factory.Services.CreateScope())
            {
                var moveDb = moveScope.ServiceProvider.GetRequiredService<AppDbContext>();
                var stored = await moveDb.Bills.IgnoreQueryFilters().SingleAsync(b => b.Id == billId);
                stored.BusinessDate = stored.BusinessDate.AddDays(-1);
                await moveDb.SaveChangesAsync();
            }

            var note = await client.PostAsJsonAsync($"/api/bills/{billId}/credit-note", new { reason = "St5b Pg returned", version });
            Assert.Equal(HttpStatusCode.Created, note.StatusCode);

            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(2m, db.StockItems.IgnoreQueryFilters().AsNoTracking().Single(x => x.Id == stockId).Quantity);
            var used = db.StockMoves.IgnoreQueryFilters().AsNoTracking().Single(m => m.StockItemId == stockId && m.Kind == StockMoveKind.Used);
            Assert.Equal(-0.1m, used.Change);
            Assert.Equal(orderId, used.KitchenOrderId);
            var back = db.StockMoves.IgnoreQueryFilters().AsNoTracking().Single(m => m.StockItemId == stockId && m.Kind == StockMoveKind.Returned);
            Assert.Equal(0.1m, back.Change);
            Assert.Equal(2m, back.QuantityAfter);
            Assert.Equal(orderId, back.KitchenOrderId);
        }
    }
}
