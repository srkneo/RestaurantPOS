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
    // RTL08b: the grocery khata lives in the retail schema on real PostgreSQL; a phone can be on one customer only.
    [Collection("Postgres")]
    public class RetailKhataPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public RetailKhataPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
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
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "rtl08b_" + Guid.NewGuid().ToString("N") }.ConnectionString;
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
        public async Task Khata_is_in_the_retail_schema_and_keeps_the_balance()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);

            var added = await client.PostAsJsonAsync("/api/retail/products", new { name = "Kolam Rice loose", gstRate = 5m, mrp = 60m, sellingPrice = 60m, unit = "kg" });
            Assert.True(added.StatusCode == HttpStatusCode.Created, await added.Content.ReadAsStringAsync());
            var id = (await added.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
            var customer = await client.PostAsJsonAsync("/api/retail/khata/customers", new { name = "Ramesh Patel", phone = "9825012345", creditLimit = 500m });
            Assert.True(customer.StatusCode == HttpStatusCode.Created, await customer.Content.ReadAsStringAsync());
            var customerId = (await customer.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();

            // 2.5 kg at 60 is 150: 100.50 on khata, the rest in cash.
            var paid = await client.PostAsJsonAsync("/api/retail/sales", new { lines = new[] { new { productId = id, quantity = 2.5m } }, cash = 49.50m, khata = 100.50m, customerId });
            Assert.True(paid.StatusCode == HttpStatusCode.OK, await paid.Content.ReadAsStringAsync());
            var saleId = (await paid.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("id").GetInt32();
            var payment = await client.PostAsJsonAsync($"/api/retail/khata/customers/{customerId}/payments", new { amount = 40.25m, mode = "upi" });
            Assert.True(payment.StatusCode == HttpStatusCode.OK, await payment.Content.ReadAsStringAsync());
            Assert.Equal(60.25m, (await payment.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("balance").GetDecimal());

            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(db.Database.HasPendingModelChanges());
            await using var conn = new NpgsqlConnection(db.Database.GetConnectionString());
            await conn.OpenAsync();
            Assert.Equal(2L, await Scalar(conn, "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'retail' AND table_name IN ('RetailCustomers', 'RetailKhataEntries')"));
            Assert.Equal(100.50m, await Scalar(conn, $"SELECT \"Khata\" FROM retail.\"RetailSales\" WHERE \"Id\" = {saleId}"));
            Assert.Equal(customerId, await Scalar(conn, $"SELECT \"RetailCustomerId\" FROM retail.\"RetailSales\" WHERE \"Id\" = {saleId}"));
            Assert.Equal(saleId, await Scalar(conn, $"SELECT \"RetailSaleId\" FROM retail.\"RetailKhataEntries\" WHERE \"Kind\" = 'bill' AND \"RetailCustomerId\" = {customerId}"));
            Assert.Equal(2L, await Scalar(conn, $"SELECT COUNT(*) FROM retail.\"RetailKhataEntries\" WHERE \"RetailCustomerId\" = {customerId}"));

            // The same mobile number can't be on two customers of one business, whatever the API does.
            await Assert.ThrowsAsync<PostgresException>(() => Scalar(conn,
                "INSERT INTO retail.\"RetailCustomers\" (\"TenantId\", \"OutletId\", \"Name\", \"Phone\", \"CreditLimit\", \"IsActive\", \"CreatedAt\") " +
                "VALUES (1, 1, 'Suresh', '9825012345', 100, true, now())"));
            // A khata line can't point at a customer who doesn't exist.
            await Assert.ThrowsAsync<PostgresException>(() => Scalar(conn,
                "INSERT INTO retail.\"RetailKhataEntries\" (\"TenantId\", \"OutletId\", \"RetailCustomerId\", \"Kind\", \"Amount\", \"CreatedAt\") " +
                "VALUES (1, 1, 999999, 'payment', 1, now())"));
        }
    }
}
