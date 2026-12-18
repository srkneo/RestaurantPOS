using System;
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
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    [Collection("Postgres")]
    public class MenuFavoritePostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public MenuFavoritePostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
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
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "fav1_" + Guid.NewGuid().ToString("N") }.ConnectionString;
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

        private static async Task<System.Net.Http.HttpClient> SignIn(WebApplicationFactory<Program> factory)
        {
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);
            return client;
        }

        [Fact]
        public async Task MigrationDefaultIsFalse_RoundTripsTrue_AndNoPendingModelChanges()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.False(db.Database.HasPendingModelChanges());
                await db.Database.MigrateAsync();
                var cat = new MenuCategory { Name = "Snacks", SortOrder = 1 };
                db.MenuCategories.Add(cat);
                await db.SaveChangesAsync();
                db.Database.ExecuteSqlInterpolated(
                    $"INSERT INTO menu.\"MenuItems\" (\"Name\", \"Price\", \"Category\", \"CategoryId\", \"IsVeg\", \"IsAvailable\", \"TaxRate\", \"SellUnit\", \"SortOrder\", \"IsDeleted\", \"TenantId\", \"OutletId\", \"CreatedAt\") VALUES ('DefaultRow', 20, 'Snacks', {cat.Id}, true, true, 5, 'piece', 1, false, 1, 1, now())");
            }

            using var client = await SignIn(factory);
            var list = JsonDocument.Parse(await (await client.GetAsync("/api/admin/menu/items")).Content.ReadAsStringAsync()).RootElement;
            var row = list.EnumerateArray().Single(x => x.GetProperty("name").GetString() == "DefaultRow");
            Assert.False(row.GetProperty("isFavorite").GetBoolean());

            var id = row.GetProperty("id").GetInt32();
            var put = await client.PutAsJsonAsync($"/api/admin/menu/items/{id}/favorite", new { isFavorite = true });
            Assert.Equal(HttpStatusCode.OK, put.StatusCode);

            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var saved = await db.MenuItems.SingleAsync(m => m.Id == id);
                Assert.True(saved.IsFavorite);
            }
        }
    }
}
