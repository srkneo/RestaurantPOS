using System;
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
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // G4a: the Kind column, its default and its check constraint on real PostgreSQL.
    [Collection("Postgres")]
    public class ItemKindPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public ItemKindPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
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
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "g4a_" + Guid.NewGuid().ToString("N") }.ConnectionString;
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
        public async Task KindColumn_DefaultsToMenu_AndRefusesOtherValues()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);

            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(db.Database.HasPendingModelChanges());

            await using var conn = new NpgsqlConnection(db.Database.GetConnectionString());
            await conn.OpenAsync();

            var length = await Scalar(conn, "SELECT character_maximum_length FROM information_schema.columns WHERE table_name = 'MenuItems' AND column_name = 'Kind'");
            Assert.Equal(10, Convert.ToInt32(length));
            var nullable = await Scalar(conn, "SELECT is_nullable FROM information_schema.columns WHERE table_name = 'MenuItems' AND column_name = 'Kind'");
            Assert.Equal("NO", nullable);
            var columnDefault = (string?)await Scalar(conn, "SELECT column_default FROM information_schema.columns WHERE table_name = 'MenuItems' AND column_name = 'Kind'");
            Assert.Contains("'menu'", columnDefault);

            var item = new MenuItem { Name = "G4a Tea", Price = 20m, Category = "Drinks" };
            db.MenuItems.Add(item);
            await db.SaveChangesAsync();
            Assert.Equal("menu", await Scalar(conn, $"SELECT \"Kind\" FROM menu.\"MenuItems\" WHERE \"Id\" = {item.Id}"));

            await using (var ok = new NpgsqlCommand($"UPDATE menu.\"MenuItems\" SET \"Kind\" = 'product' WHERE \"Id\" = {item.Id}", conn))
                Assert.Equal(1, await ok.ExecuteNonQueryAsync());
            await using (var ok = new NpgsqlCommand($"UPDATE menu.\"MenuItems\" SET \"Kind\" = 'service' WHERE \"Id\" = {item.Id}", conn))
                Assert.Equal(1, await ok.ExecuteNonQueryAsync());

            await using var bad = new NpgsqlCommand($"UPDATE menu.\"MenuItems\" SET \"Kind\" = 'retail' WHERE \"Id\" = {item.Id}", conn);
            var ex = await Assert.ThrowsAsync<PostgresException>(() => bad.ExecuteNonQueryAsync());
            Assert.Equal(PostgresErrorCodes.CheckViolation, ex.SqlState);
            Assert.Equal("CK_MenuItems_Kind", ex.ConstraintName);

            await using var tooLong = new NpgsqlCommand($"UPDATE menu.\"MenuItems\" SET \"Kind\" = 'menu-dish-long' WHERE \"Id\" = {item.Id}", conn);
            await Assert.ThrowsAsync<PostgresException>(() => tooLong.ExecuteNonQueryAsync());

            Assert.Equal("service", await Scalar(conn, $"SELECT \"Kind\" FROM menu.\"MenuItems\" WHERE \"Id\" = {item.Id}"));
        }

        [Fact]
        public async Task ItemsMadeThroughTheMenuScreen_AreMenuDishes()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);

            var cat = await client.PostAsJsonAsync("/api/admin/menu/categories", new { name = "G4a Pg", sortOrder = 1, isActive = true });
            Assert.Equal(HttpStatusCode.Created, cat.StatusCode);
            var categoryId = System.Text.Json.JsonDocument.Parse(await cat.Content.ReadAsStringAsync()).RootElement.GetProperty("id").GetInt32();
            var created = await client.PostAsJsonAsync("/api/admin/menu/items", new
            {
                name = "G4a Dosa", price = 90m, categoryId, description = (string?)null, isVeg = true, isAvailable = true, taxRate = 5m, sortOrder = 1, stationId = (int?)null, shortCode = (string?)null
            });
            Assert.True(created.IsSuccessStatusCode, await created.Content.ReadAsStringAsync());

            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var dosa = await db.MenuItems.IgnoreQueryFilters().SingleAsync(m => m.Name == "G4a Dosa");
            Assert.Equal("menu", dosa.Kind);
        }
    }
}
