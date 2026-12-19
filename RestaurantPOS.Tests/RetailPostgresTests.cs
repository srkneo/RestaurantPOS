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
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // RTL01: the grocery tables live in the retail schema on real PostgreSQL; a barcode is unique in a business.
    [Collection("Postgres")]
    public class RetailPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public RetailPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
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
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "rtl01_" + Guid.NewGuid().ToString("N") }.ConnectionString;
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
        public async Task Retail_tables_are_in_their_schema_and_barcodes_are_unique()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);

            var added = await client.PostAsJsonAsync("/api/retail/products", new
            {
                name = "Tata Salt 1 kg", localName = "ટાટા મીઠું", hsn = "2501", gstRate = 0m, mrp = 28m, sellingPrice = 27m, unit = "pack", barcodes = new[] { "8901058000290" },
            });
            Assert.True(added.StatusCode == HttpStatusCode.Created, await added.Content.ReadAsStringAsync());
            var byName = await client.GetAsync("/api/retail/products?q=" + Uri.EscapeDataString("મીઠું"));
            Assert.Contains("Tata Salt 1 kg", await byName.Content.ReadAsStringAsync());

            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(db.Database.HasPendingModelChanges());
            await using var conn = new NpgsqlConnection(db.Database.GetConnectionString());
            await conn.OpenAsync();
            Assert.Equal(1L, await Scalar(conn, "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'retail' AND table_name = 'RetailProducts'"));
            Assert.Equal(1L, await Scalar(conn, "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'retail' AND table_name = 'RetailBarcodes'"));
            Assert.Equal(1L, await Scalar(conn, "SELECT COUNT(*) FROM retail.\"RetailBarcodes\" WHERE \"Code\" = '8901058000290'"));

            var productId = await db.RetailProducts.Select(p => p.Id).FirstAsync();
            db.RetailBarcodes.Add(new RetailBarcode { RetailProductId = productId, Code = "8901058000290" });
            await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
        }
    }
}
