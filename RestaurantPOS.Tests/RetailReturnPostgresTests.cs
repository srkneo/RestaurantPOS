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
    // RTL08a: grocery returns live in the retail schema on real PostgreSQL, and their stock moves come back in.
    [Collection("Postgres")]
    public class RetailReturnPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public RetailReturnPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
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
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "rtl08a_" + Guid.NewGuid().ToString("N") }.ConnectionString;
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
        public async Task Returns_are_in_the_retail_schema_and_bring_stock_back()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);

            var added = await client.PostAsJsonAsync("/api/retail/products", new { name = "Kolam Rice loose", gstRate = 5m, mrp = 60m, sellingPrice = 60m, unit = "kg" });
            Assert.True(added.StatusCode == HttpStatusCode.Created, await added.Content.ReadAsStringAsync());
            var id = (await added.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
            var paid = await client.PostAsJsonAsync("/api/retail/sales", new { lines = new[] { new { productId = id, quantity = 2.5m } }, cash = 150m });
            Assert.True(paid.StatusCode == HttpStatusCode.OK, await paid.Content.ReadAsStringAsync());
            var bill = await paid.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
            var number = bill.GetProperty("number").GetInt32();
            var saleId = bill.GetProperty("id").GetInt32();

            var back = await client.PostAsJsonAsync($"/api/retail/returns/bill/{number}", new { lines = new[] { new { position = 1, quantity = 1.255m } }, refund = "cash", reason = "Insects in the rice" });
            Assert.True(back.StatusCode == HttpStatusCode.Created, await back.Content.ReadAsStringAsync());
            var returnId = (await back.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();

            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(db.Database.HasPendingModelChanges());
            await using var conn = new NpgsqlConnection(db.Database.GetConnectionString());
            await conn.OpenAsync();
            Assert.Equal(2L, await Scalar(conn, "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'retail' AND table_name IN ('RetailReturns', 'RetailReturnLines')"));
            // 1.255 of 2.5 kg paid 150: 75.30 back.
            Assert.Equal(75.30m, await Scalar(conn, $"SELECT \"Amount\" FROM retail.\"RetailReturns\" WHERE \"Id\" = {returnId}"));
            Assert.Equal(saleId, await Scalar(conn, $"SELECT \"RetailSaleId\" FROM retail.\"RetailReturns\" WHERE \"Id\" = {returnId}"));
            Assert.Equal(1.255m, await Scalar(conn, $"SELECT \"Quantity\" FROM retail.\"RetailReturnLines\" WHERE \"RetailReturnId\" = {returnId}"));
            Assert.Equal(1.255m, await Scalar(conn, $"SELECT SUM(\"Quantity\") FROM retail.\"RetailStockMoves\" WHERE \"RetailProductId\" = {id} AND \"Kind\" = 'return' AND \"RetailSaleId\" = {saleId}"));
            Assert.Equal(-1.245m, await Scalar(conn, $"SELECT SUM(\"Quantity\") FROM retail.\"RetailStockMoves\" WHERE \"RetailProductId\" = {id}"));

            // A return can't point at a bill that doesn't exist, whatever the API does.
            await Assert.ThrowsAsync<PostgresException>(() => Scalar(conn,
                $"INSERT INTO retail.\"RetailReturns\" (\"TenantId\", \"OutletId\", \"RetailSaleId\", \"SaleNumber\", \"Amount\", \"Refund\", \"Reason\", \"CreatedAt\") " +
                "VALUES (1, 1, 999999, 1, 0, 'cash', 'x', now())"));
        }
    }
}
