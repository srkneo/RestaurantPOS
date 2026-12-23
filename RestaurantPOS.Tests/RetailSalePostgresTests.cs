using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;
using POSSystem.Data;
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // RTL03: grocery bills on real PostgreSQL: tables in the retail schema, bill numbers unique in an outlet's financial year (GAP02a).
    [Collection("Postgres")]
    public class RetailSalePostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public RetailSalePostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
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
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "rtl03_" + Guid.NewGuid().ToString("N") }.ConnectionString;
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

        private static async Task<object?> Scalar(NpgsqlConnection conn, string sql)
        {
            await using var cmd = new NpgsqlCommand(sql, conn);
            return await cmd.ExecuteScalarAsync();
        }

        [Fact]
        public async Task Bills_are_saved_in_the_retail_schema_with_unique_numbers()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);

            var added = await client.PostAsJsonAsync("/api/retail/products", new { name = "Sugar loose", hsn = "1701", gstRate = 5m, mrp = 52m, sellingPrice = 50m, unit = "kg" });
            Assert.True(added.StatusCode == HttpStatusCode.Created, await added.Content.ReadAsStringAsync());
            var productId = (await added.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
            var paid = await client.PostAsJsonAsync("/api/retail/sales", new { lines = new[] { new { productId, quantity = 1.25m } }, upi = 63m });
            Assert.True(paid.IsSuccessStatusCode, await paid.Content.ReadAsStringAsync());
            var held = await client.PostAsJsonAsync("/api/retail/sales", new { lines = new[] { new { productId, quantity = 2m } }, hold = true });
            Assert.True(held.IsSuccessStatusCode, await held.Content.ReadAsStringAsync());

            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(db.Database.HasPendingModelChanges());
            await using var conn = new NpgsqlConnection(db.Database.GetConnectionString());
            await conn.OpenAsync();
            foreach (var table in new[] { "RetailSales", "RetailSaleLines", "RetailDiscounts" })
                Assert.Equal(1L, await Scalar(conn, $"SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'retail' AND table_name = '{table}'"));
            Assert.Equal(1.250m, await Scalar(conn, "SELECT \"Quantity\" FROM retail.\"RetailSaleLines\" ORDER BY \"Id\" LIMIT 1"));
            Assert.Equal(63.00m, await Scalar(conn, "SELECT \"Total\" FROM retail.\"RetailSales\" WHERE \"Number\" = 1"));
            Assert.Equal(1L, await Scalar(conn, "SELECT COUNT(*) FROM retail.\"RetailSales\" WHERE \"Number\" IS NULL"));

            // GAP02a: a number is unique within one outlet and one financial year; the receipt number carries the year.
            var year = Convert.ToInt32(await Scalar(conn, "SELECT \"FinancialYear\" FROM retail.\"RetailSales\" WHERE \"Number\" = 1"));
            Assert.Equal(RetailBillNumbers.Text("INV", year, 1), await Scalar(conn, "SELECT \"BillNo\" FROM retail.\"RetailSales\" WHERE \"Number\" = 1"));
            db.RetailSales.Add(new RetailSale { Number = 1, FinancialYear = year - 1, Status = RetailSale.Paid, Total = 10m });
            await db.SaveChangesAsync();
            db.ChangeTracker.Clear();
            db.RetailSales.Add(new RetailSale { Number = 1, FinancialYear = year, Status = RetailSale.Paid, Total = 10m });
            await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
        }

        // LOAD1 (22 Dec 2026): eight counters of one shop press Save bill at the same moment, again and again.
        [Fact]
        public async Task Many_counters_at_once_all_get_their_bill_and_no_number_is_missed()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var counters = Enumerable.Range(0, 8).Select(_ => factory.CreateClient()).ToList();
            foreach (var c in counters) Assert.Equal(HttpStatusCode.OK, (await c.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" })).StatusCode);
            var added = await counters[0].PostAsJsonAsync("/api/retail/products", new { name = "Sugar loose", hsn = "1701", gstRate = 5m, mrp = 52m, sellingPrice = 50m, unit = "kg" });
            var productId = (await added.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
            var saved = await Task.WhenAll(counters.Select(async c =>
            {
                var numbers = new List<int>();
                for (var n = 0; n < 5; n++)
                {
                    var paid = await c.PostAsJsonAsync("/api/retail/sales", new { lines = new[] { new { productId, quantity = 1m } }, cash = 50m });
                    Assert.True(paid.IsSuccessStatusCode, await paid.Content.ReadAsStringAsync());
                    numbers.Add((await paid.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("number").GetInt32());
                }
                return numbers;
            }));
            Assert.Equal(Enumerable.Range(1, 40), saved.SelectMany(n => n).OrderBy(n => n));
        }
    }
}
