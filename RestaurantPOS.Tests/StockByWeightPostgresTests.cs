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
using POSSystem.Inventory;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    [Collection("Postgres")]
    public class StockByWeightPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public StockByWeightPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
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
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "fix5_" + Guid.NewGuid().ToString("N") }.ConnectionString;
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
        public async Task Sale125g_Takes0point125Kg_InRealColumns()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);

            int menuItemId, stockId;
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var tenant = await db.Tenants.IgnoreQueryFilters().SingleAsync(t => t.Id == 1);
                tenant.Capabilities = null;
                var category = new MenuCategory { Name = "Fix5 Pg Dairy", SortOrder = 1 };
                db.MenuCategories.Add(category);
                var stock = new StockItem { Name = "Fix5 Pg Paneer", Unit = "kg", Quantity = 2m };
                db.StockItems.Add(stock);
                await db.SaveChangesAsync();
                var item = new MenuItem { Name = "Fix5 Pg Paneer", Price = 400m, Category = "Fix5 Pg Dairy", CategoryId = category.Id, SellUnit = "kg" };
                db.MenuItems.Add(item);
                await db.SaveChangesAsync();
                db.RecipeLines.Add(new RecipeLine { MenuItemId = item.Id, StockItemId = stock.Id, Quantity = 1m });
                await db.SaveChangesAsync();
                menuItemId = item.Id;
                stockId = stock.Id;
            }

            var placed = await client.PostAsJsonAsync("/api/orders", new { orderType = "Takeaway", customerName = "Fix5 Pg", clientOrderId = Guid.NewGuid(), items = new[] { new { menuItemId, quantity = 1, measure = 0.125m } } });
            Assert.Equal(HttpStatusCode.OK, placed.StatusCode);
            using var doc = JsonDocument.Parse(await placed.Content.ReadAsStringAsync());
            var orderId = doc.RootElement.GetProperty("orderId").GetInt32();
            Assert.Equal(HttpStatusCode.OK, (await client.PutAsJsonAsync($"/api/orders/{orderId}/status", new { status = "Completed" })).StatusCode);

            using var check = factory.Services.CreateScope();
            var read = check.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(1.875m, (await read.StockItems.IgnoreQueryFilters().AsNoTracking().SingleAsync(x => x.Id == stockId)).Quantity);
            var change = await read.StockMoves.IgnoreQueryFilters().AsNoTracking().Where(m => m.StockItemId == stockId && m.Kind == StockMoveKind.Used).Select(m => m.Change).SingleAsync();
            Assert.Equal(-0.125m, change);
        }
    }
}
