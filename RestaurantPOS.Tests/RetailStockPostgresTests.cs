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
    // RTL07a: the grocery stock ledger lives in the retail schema on real PostgreSQL, with the reorder level on products.
    [Collection("Postgres")]
    public class RetailStockPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public RetailStockPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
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
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "rtl07a_" + Guid.NewGuid().ToString("N") }.ConnectionString;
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
        public async Task Stock_moves_are_in_the_retail_schema_and_add_up_to_the_stock()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);

            var added = await client.PostAsJsonAsync("/api/retail/products", new { name = "Kolam Rice loose", gstRate = 0m, mrp = 60m, sellingPrice = 58m, unit = "kg" });
            Assert.True(added.StatusCode == HttpStatusCode.Created, await added.Content.ReadAsStringAsync());
            var id = (await added.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
            Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync($"/api/retail/stock/{id}/count", new { counted = 25.5m })).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync($"/api/retail/stock/{id}/damage", new { quantity = 0.125m, note = "Wet bag" })).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await client.PutAsJsonAsync($"/api/retail/stock/{id}/reorder", new { level = 10.5m })).StatusCode);
            var paid = await client.PostAsJsonAsync("/api/retail/sales", new { lines = new[] { new { productId = id, quantity = 1.375m } }, cash = 100m });
            Assert.True(paid.IsSuccessStatusCode, await paid.Content.ReadAsStringAsync());

            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(db.Database.HasPendingModelChanges());
            await using var conn = new NpgsqlConnection(db.Database.GetConnectionString());
            await conn.OpenAsync();
            Assert.Equal(1L, await Scalar(conn, "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'retail' AND table_name = 'RetailStockMoves'"));
            Assert.Equal(24m, await Scalar(conn, $"SELECT SUM(\"Quantity\") FROM retail.\"RetailStockMoves\" WHERE \"RetailProductId\" = {id}"));
            Assert.Equal(1L, await Scalar(conn, $"SELECT COUNT(*) FROM retail.\"RetailStockMoves\" WHERE \"RetailProductId\" = {id} AND \"Kind\" = 'sale' AND \"RetailSaleId\" IS NOT NULL"));
            Assert.Equal(10.5m, await Scalar(conn, $"SELECT \"ReorderLevel\" FROM retail.\"RetailProducts\" WHERE \"Id\" = {id}"));
        }
    }
}
