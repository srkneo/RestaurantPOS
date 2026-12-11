using System;
using System.Linq;
using System.Net;
using System.Net.Http;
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
    // SC1a: the short code column, its unique index and the endpoints' queries on real PostgreSQL.
    [Collection("Postgres")]
    public class ShortCodePostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public ShortCodePostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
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
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "sc1a_" + Guid.NewGuid().ToString("N") }.ConnectionString;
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

        [Fact]
        public async Task ShortCodes_UniqueIndexAndEndpoints_WorkOnPostgreSql()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);

            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.False(db.Database.HasPendingModelChanges());
            }

            var cat = await client.PostAsJsonAsync("/api/admin/menu/categories", new { name = "Sc1 Pg", sortOrder = 1, isActive = true });
            Assert.Equal(HttpStatusCode.Created, cat.StatusCode);
            var categoryId = JsonDocument.Parse(await cat.Content.ReadAsStringAsync()).RootElement.GetProperty("id").GetInt32();
            object Item(string name, string? shortCode) => new
            {
                name, price = 90m, categoryId, description = (string?)null, isVeg = true, isAvailable = true, taxRate = 5m, sortOrder = 1, stationId = (int?)null, shortCode
            };

            Assert.Equal(HttpStatusCode.Created, (await client.PostAsJsonAsync("/api/admin/menu/items", Item("Pg Cheese Paneer Dosa", "cpd"))).StatusCode);
            var dup = await client.PostAsJsonAsync("/api/admin/menu/items", Item("Pg Chilli Paneer", "CPD"));
            Assert.Equal(HttpStatusCode.BadRequest, dup.StatusCode);
            Assert.Contains("Short code CPD is already used by Pg Cheese Paneer Dosa.", await dup.Content.ReadAsStringAsync());
            Assert.Equal(HttpStatusCode.Created, (await client.PostAsJsonAsync("/api/admin/menu/items", Item("Pg Plain Dosa", null))).StatusCode);
            Assert.Equal(HttpStatusCode.Created, (await client.PostAsJsonAsync("/api/admin/menu/items", Item("Pg Rava Dosa", null))).StatusCode);

            // The app's start-up menu may already hold dishes without a code in this outlet: numbering gives them numbers too.
            int missingBefore;
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var outletId = await db.MenuItems.IgnoreQueryFilters().Where(m => m.CategoryId == categoryId).Select(m => m.OutletId).FirstAsync();
                missingBefore = await db.MenuItems.IgnoreQueryFilters().CountAsync(m => m.OutletId == outletId && !m.IsDeleted && m.ShortCode == null);
            }
            Assert.True(missingBefore >= 2);

            var number = await client.PostAsJsonAsync("/api/admin/menu/items/short-codes/number", new { });
            Assert.Equal(HttpStatusCode.OK, number.StatusCode);
            Assert.Equal(missingBefore, JsonDocument.Parse(await number.Content.ReadAsStringAsync()).RootElement.GetProperty("numbered").GetInt32());

            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var codes = await db.MenuItems.IgnoreQueryFilters().Where(m => m.CategoryId == categoryId).OrderBy(m => m.Id).Select(m => m.ShortCode).ToListAsync();
                Assert.Equal(3, codes.Count);
                Assert.Equal("CPD", codes[0]);
                Assert.True(int.TryParse(codes[1], out _) && int.TryParse(codes[2], out _), "the two dishes without a code get numbers");
                Assert.NotEqual(codes[1], codes[2]);
            }

            // The database itself refuses one code on two dishes of the same outlet; dishes without a code are fine.
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.MenuItems.Add(new MenuItem { Name = "Pg No Code A", Price = 1m, Category = "Sc1 Pg", CategoryId = categoryId });
                db.MenuItems.Add(new MenuItem { Name = "Pg No Code B", Price = 1m, Category = "Sc1 Pg", CategoryId = categoryId });
                await db.SaveChangesAsync();
            }
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.MenuItems.Add(new MenuItem { Name = "Pg Twin A", Price = 1m, Category = "Sc1 Pg", CategoryId = categoryId, ShortCode = "TWIN" });
                db.MenuItems.Add(new MenuItem { Name = "Pg Twin B", Price = 1m, Category = "Sc1 Pg", CategoryId = categoryId, ShortCode = "TWIN" });
                await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
            }
        }
    }
}
