using System;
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
using Xunit;

namespace RestaurantPOS.Tests
{
    // RTL07b: grocery purchases live in the retail schema on real PostgreSQL; a supplier bill is unique per business.
    [Collection("Postgres")]
    public class RetailPurchasePostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public RetailPurchasePostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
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
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "rtl07b_" + Guid.NewGuid().ToString("N") }.ConnectionString;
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
        public async Task Purchases_are_in_the_retail_schema_and_a_bill_is_entered_once()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);

            var added = await client.PostAsJsonAsync("/api/retail/products", new { name = "Kolam Rice loose", gstRate = 0m, mrp = 60m, sellingPrice = 58m, unit = "kg" });
            Assert.True(added.StatusCode == HttpStatusCode.Created, await added.Content.ReadAsStringAsync());
            var id = (await added.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
            var bill = new { supplier = "Shree Traders", billNo = "ST-77", billDate = DateTime.UtcNow.Date, lines = new[] { new { productId = id, quantity = 25.5m, costPrice = 47.25m, mrp = 55m } } };
            var saved = await client.PostAsJsonAsync("/api/retail/purchases", bill);
            Assert.True(saved.StatusCode == HttpStatusCode.Created, await saved.Content.ReadAsStringAsync());
            var purchaseId = (await saved.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
            Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync("/api/retail/purchases", bill)).StatusCode);

            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(db.Database.HasPendingModelChanges());
            await using var conn = new NpgsqlConnection(db.Database.GetConnectionString());
            await conn.OpenAsync();
            Assert.Equal(2L, await Scalar(conn, "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'retail' AND table_name IN ('RetailPurchases', 'RetailPurchaseLines')"));
            Assert.Equal(1L, await Scalar(conn, "SELECT COUNT(*) FROM retail.\"RetailPurchases\""));
            Assert.Equal(1204.88m, await Scalar(conn, $"SELECT \"Total\" FROM retail.\"RetailPurchases\" WHERE \"Id\" = {purchaseId}"));
            Assert.Equal(25.5m, await Scalar(conn, $"SELECT SUM(\"Quantity\") FROM retail.\"RetailStockMoves\" WHERE \"RetailProductId\" = {id} AND \"Kind\" = 'purchase' AND \"RetailPurchaseId\" = {purchaseId}"));
            Assert.Equal(55m, await Scalar(conn, $"SELECT \"Mrp\" FROM retail.\"RetailProducts\" WHERE \"Id\" = {id}"));
            Assert.Equal(55m, await Scalar(conn, $"SELECT \"SellingPrice\" FROM retail.\"RetailProducts\" WHERE \"Id\" = {id}"));

            // The unique index refuses a second row for the same supplier and bill number, whatever the API does.
            await Assert.ThrowsAsync<PostgresException>(() => Scalar(conn,
                $"INSERT INTO retail.\"RetailPurchases\" (\"TenantId\", \"OutletId\", \"Supplier\", \"SupplierKey\", \"BillNo\", \"BillDate\", \"Total\", \"CreatedAt\") " +
                $"SELECT \"TenantId\", \"OutletId\", \"Supplier\", \"SupplierKey\", \"BillNo\", \"BillDate\", 0, now() FROM retail.\"RetailPurchases\" WHERE \"Id\" = {purchaseId}"));
        }
    }
}
