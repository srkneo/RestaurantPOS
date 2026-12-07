using System;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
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
    public class MenuItemPhotoPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public MenuItemPhotoPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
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
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "img1a_" + Guid.NewGuid().ToString("N") }.ConnectionString;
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
        public async Task MenuItemPhoto_RoundTripsBytesInPostgreSql_WithNoPendingModelChanges()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);

            int itemId;
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.False(db.Database.HasPendingModelChanges());
                var cat = new MenuCategory { Name = "ImgPg", SortOrder = 1 };
                db.MenuCategories.Add(cat);
                await db.SaveChangesAsync();
                var item = new MenuItem { Name = "Pg Dosa", Price = 110m, Category = cat.Name, CategoryId = cat.Id };
                db.MenuItems.Add(item);
                await db.SaveChangesAsync();
                itemId = item.Id;
            }

            var png = new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 9, 8, 7, 6 };
            using var form = new MultipartFormDataContent();
            var content = new ByteArrayContent(png);
            content.Headers.ContentType = MediaTypeHeaderValue.Parse("image/png");
            form.Add(content, "file", "dosa.png");

            var put = await client.PutAsync($"/api/admin/menu/items/{itemId}/photo", form);
            Assert.Equal(HttpStatusCode.OK, put.StatusCode);
            var version = JsonDocument.Parse(await put.Content.ReadAsStringAsync()).RootElement.GetProperty("photoVersion").GetInt64();

            var get = await client.GetAsync($"/api/menu/items/{itemId}/photo?v={version}");
            Assert.Equal(HttpStatusCode.OK, get.StatusCode);
            Assert.Equal("image/png", get.Content.Headers.ContentType?.MediaType);
            Assert.Equal(png, await get.Content.ReadAsByteArrayAsync());
        }
    }
}
