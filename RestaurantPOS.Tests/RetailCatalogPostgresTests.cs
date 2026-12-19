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
    // RTL05b: the shared catalog lives in the catalog schema on real PostgreSQL; a barcode is in it once for every shop.
    [Collection("Postgres")]
    public class RetailCatalogPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public RetailCatalogPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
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
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "rtl05b_" + Guid.NewGuid().ToString("N") }.ConnectionString;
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
        public async Task Catalog_tables_are_in_their_schema_and_a_barcode_is_there_once()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);

            var added = await client.PostAsJsonAsync("/api/retail/products", new
            {
                name = "Parle-G Biscuits 100 g", hsn = "1905", gstRate = 18m, mrp = 10m, sellingPrice = 10m, unit = "pack", barcodes = new[] { "8901725200107" },
            });
            Assert.True(added.StatusCode == HttpStatusCode.Created, await added.Content.ReadAsStringAsync());

            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(db.Database.HasPendingModelChanges());
            await using var conn = new NpgsqlConnection(db.Database.GetConnectionString());
            await conn.OpenAsync();
            Assert.Equal(1L, await Scalar(conn, "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'catalog' AND table_name = 'CatalogItems'"));
            Assert.Equal(1L, await Scalar(conn, "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'catalog' AND table_name = 'CatalogSuggestions'"));
            Assert.Equal(1L, await Scalar(conn, "SELECT COUNT(*) FROM catalog.\"CatalogSuggestions\" WHERE \"Barcode\" = '8901725200107' AND \"Status\" = 'waiting'"));
            Assert.Equal(0L, await Scalar(conn, "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'catalog' AND column_name IN ('TenantId', 'SellingPrice', 'CostPrice')"));

            db.RetailCatalogItems.Add(new RetailCatalogItem { Barcode = "8901725200107", Name = "Parle-G", MrpSeenOn = new DateOnly(2026, 12, 15), LastMrp = 10m });
            await db.SaveChangesAsync();
            Assert.Equal("2026-12-15", (await Scalar(conn, "SELECT \"MrpSeenOn\"::text FROM catalog.\"CatalogItems\" WHERE \"Barcode\" = '8901725200107'"))?.ToString());
            db.RetailCatalogItems.Add(new RetailCatalogItem { Barcode = "8901725200107", Name = "Parle-G again" });
            await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
        }
    }
}
