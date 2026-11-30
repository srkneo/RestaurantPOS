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
    // ST5a on real PostgreSQL: the new StockLinks table, its unique index and numeric(12,3) stock amounts.
    [Collection("Postgres")]
    public class StockLinkPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public StockLinkPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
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
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "st5_" + Guid.NewGuid().ToString("N") }.ConnectionString;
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

        // Signs in as the seeded admin and returns the client.
        private static async Task<System.Net.Http.HttpClient> SignIn(WebApplicationFactory<Program> factory)
        {
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);
            return client;
        }

        // Adds category, a stock item "St5 Pg Paneer" (kg, 2) and a menu item "St5 Pg Paneer" sold by kg, NOT linked; returns (menuItemId, stockId).
        private static async Task<(int MenuItemId, int StockId)> AddPaneer(WebApplicationFactory<Program> factory)
        {
            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = await db.Tenants.IgnoreQueryFilters().SingleAsync(t => t.Id == 1);
            tenant.Capabilities = null;
            var category = new MenuCategory { Name = "St5 Pg Dairy", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var stock = new StockItem { Name = "St5 Pg Paneer", Unit = "kg", Quantity = 2m };
            db.StockItems.Add(stock);
            await db.SaveChangesAsync();
            var item = new MenuItem { Name = "St5 Pg Paneer", Price = 400m, Category = "St5 Pg Dairy", CategoryId = category.Id, SellUnit = "kg" };
            db.MenuItems.Add(item);
            await db.SaveChangesAsync();
            return (item.Id, stock.Id);
        }

        [Fact]
        public async Task LinkSale100g_Takes0point1Kg_InRealColumns()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = await SignIn(factory);
            var (menuItemId, stockId) = await AddPaneer(factory);
            var res = await client.PutAsJsonAsync($"/api/menu/{menuItemId}/stock-link", new { stockItemId = stockId });
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);

            var order = await client.PostAsJsonAsync("/api/orders", new { orderType = "Takeaway", customerName = "St5 Pg", clientOrderId = Guid.NewGuid(), items = new[] { new { menuItemId, quantity = 1, measure = 0.1m } } });
            Assert.Equal(HttpStatusCode.OK, order.StatusCode);
            var orderId = JsonDocument.Parse(await order.Content.ReadAsStringAsync()).RootElement.GetProperty("orderId").GetInt32();

            Assert.Equal(HttpStatusCode.OK, (await client.PutAsJsonAsync($"/api/orders/{orderId}/status", new { status = "Completed" })).StatusCode);

            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var stock = db.StockItems.IgnoreQueryFilters().AsNoTracking().Single(x => x.Id == stockId);
            Assert.Equal(1.9m, stock.Quantity);

            var usedChanges = db.StockMoves.IgnoreQueryFilters().AsNoTracking()
                .Where(m => m.StockItemId == stockId && m.Kind == StockMoveKind.Used).Select(m => m.Change).ToList();
            Assert.Equal(new List<decimal> { -0.1m }, usedChanges);
        }

        [Fact]
        public async Task PutLinkTwice_KeepsOneRow()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = await SignIn(factory);
            var (menuItemId, stockId) = await AddPaneer(factory);

            int freshPaneerId;
            using (var addScope = factory.Services.CreateScope())
            {
                var addDb = addScope.ServiceProvider.GetRequiredService<AppDbContext>();
                var freshPaneer = new StockItem { Name = "St5 Pg Paneer fresh", Unit = "kg", Quantity = 1m };
                addDb.StockItems.Add(freshPaneer);
                await addDb.SaveChangesAsync();
                freshPaneerId = freshPaneer.Id;
            }

            var res1 = await client.PutAsJsonAsync($"/api/menu/{menuItemId}/stock-link", new { stockItemId = stockId });
            Assert.Equal(HttpStatusCode.OK, res1.StatusCode);

            var res2 = await client.PutAsJsonAsync($"/api/menu/{menuItemId}/stock-link", new { stockItemId = freshPaneerId });
            Assert.Equal(HttpStatusCode.OK, res2.StatusCode);

            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var links = db.StockLinks.IgnoreQueryFilters().AsNoTracking()
                .Where(l => l.MenuItemId == menuItemId).Select(l => l.StockItemId).ToList();
            Assert.Equal(new List<int> { freshPaneerId }, links);
        }
    }
}
