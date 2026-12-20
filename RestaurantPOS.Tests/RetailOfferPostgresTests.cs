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
    // RTL11a: grocery offers live in the retail schema on real PostgreSQL, and a paid bill line keeps its offer.
    [Collection("Postgres")]
    public class RetailOfferPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public RetailOfferPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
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
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "rtl11a_" + Guid.NewGuid().ToString("N") }.ConnectionString;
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
        public async Task Offers_are_in_the_retail_schema_and_bill_lines_keep_them()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);

            var added = await client.PostAsJsonAsync("/api/retail/products", new { name = "Parle-G 250 g", hsn = "1905", gstRate = 18m, mrp = 30m, sellingPrice = 28m, unit = "piece" });
            Assert.True(added.StatusCode == HttpStatusCode.Created, await added.Content.ReadAsStringAsync());
            var id = (await added.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
            var offer = await client.PostAsJsonAsync("/api/retail/offers", new { name = "3 for 75", kind = "multi", productId = id, buy = 3, price = 75m });
            Assert.True(offer.StatusCode == HttpStatusCode.Created, await offer.Content.ReadAsStringAsync());
            var offerId = (await offer.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();

            // 7 packets: two sets of 3 for 75 and one at 28 is 178 (9 off each set).
            var paid = await client.PostAsJsonAsync("/api/retail/sales", new { lines = new[] { new { productId = id, quantity = 7m } }, cash = 200m });
            Assert.True(paid.StatusCode == HttpStatusCode.OK, await paid.Content.ReadAsStringAsync());
            var bill = await paid.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
            Assert.Equal(178m, bill.GetProperty("total").GetDecimal());
            var saleId = bill.GetProperty("id").GetInt32();

            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(db.Database.HasPendingModelChanges());
            await using var conn = new NpgsqlConnection(db.Database.GetConnectionString());
            await conn.OpenAsync();
            Assert.Equal(1L, await Scalar(conn, "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'retail' AND table_name = 'RetailOffers'"));
            Assert.Equal(75m, await Scalar(conn, $"SELECT \"Price\" FROM retail.\"RetailOffers\" WHERE \"Id\" = {offerId}"));
            Assert.Equal(18m, await Scalar(conn, $"SELECT \"OfferSaving\" FROM retail.\"RetailSaleLines\" WHERE \"RetailSaleId\" = {saleId}"));
            Assert.Equal("3 for 75", await Scalar(conn, $"SELECT \"OfferName\" FROM retail.\"RetailSaleLines\" WHERE \"RetailSaleId\" = {saleId}"));

            // An offer can't point at a product that doesn't exist.
            await Assert.ThrowsAsync<PostgresException>(() => Scalar(conn,
                "INSERT INTO retail.\"RetailOffers\" (\"TenantId\", \"OutletId\", \"Name\", \"Kind\", \"RetailProductId\", \"Buy\", \"Free\", \"IsActive\", \"CreatedAt\") " +
                "VALUES (1, 1, 'Ghost', 'buyget', 999999, 2, 1, true, now())"));
        }
    }
}
