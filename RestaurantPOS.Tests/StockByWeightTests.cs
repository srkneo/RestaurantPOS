using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Inventory;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    public class StockByWeightTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public StockByWeightTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private const string StockOnly = "[\"tables\",\"stock\"]";

        private record Setup(WebApplicationFactory<Program> Factory, int TableId, int PaneerId, int MilkByLitreId, int ChaiId, int PaneerStockId, int MilkStockId);

        private Setup Build()
        {
            var dbName = Guid.NewGuid().ToString();
            var f = _factory.WithWebHostBuilder(builder =>
            {
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                    services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                    services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
                });
            });
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var category = new MenuCategory { Name = "Fix5 Dairy", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var table = new RestaurantTable { TableNumber = "F5", QRCodeString = "fix5-" + Guid.NewGuid().ToString("N"), SortOrder = 50 };
            db.RestaurantTables.Add(table);
            var paneerStock = new StockItem { Name = "Paneer", Unit = "kg", Quantity = 2m };
            var milkStock = new StockItem { Name = "Milk", Unit = "l", Quantity = 10m };
            db.StockItems.AddRange(paneerStock, milkStock);
            db.SaveChanges();
            var paneer = new MenuItem { Name = "Paneer", Price = 400m, Category = "Fix5 Dairy", CategoryId = category.Id, SellUnit = "kg" };
            var milk = new MenuItem { Name = "Milk", Price = 60m, Category = "Fix5 Dairy", CategoryId = category.Id, SellUnit = "litre" };
            var chai = new MenuItem { Name = "Masala Chai", Price = 20m, Category = "Fix5 Dairy", CategoryId = category.Id };
            db.MenuItems.AddRange(paneer, milk, chai);
            db.SaveChanges();
            db.RecipeLines.AddRange(
                new RecipeLine { MenuItemId = paneer.Id, StockItemId = paneerStock.Id, Quantity = 1m },
                new RecipeLine { MenuItemId = milk.Id, StockItemId = milkStock.Id, Quantity = 1m },
                new RecipeLine { MenuItemId = chai.Id, StockItemId = milkStock.Id, Quantity = 0.15m });
            db.SaveChanges();
            return new Setup(f, table.Id, paneer.Id, milk.Id, chai.Id, paneerStock.Id, milkStock.Id);
        }

        private static async Task Sell(Setup s, params object[] items)
        {
            var placed = await Place(s, items);
            Assert.Equal(HttpStatusCode.OK, placed.StatusCode);
            var orderId = (await Read(placed)).GetProperty("orderId").GetInt32();
            var admin = As(s.Factory, "admin");
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync($"/api/orders/{orderId}/status", Json(new { status = "Ready" }))).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync($"/api/orders/{orderId}/status", Json(new { status = "Completed" }))).StatusCode);
        }

        private static Task<HttpResponseMessage> Place(Setup s, params object[] items) =>
            As(s.Factory, "cashier").PostAsync("/api/orders", Json(new { table = s.TableId, clientOrderId = Guid.NewGuid(), items }));

        private static decimal StockOf(Setup s, int stockId)
        {
            using var scope = s.Factory.Services.CreateScope();
            return scope.ServiceProvider.GetRequiredService<AppDbContext>().StockItems.IgnoreQueryFilters().AsNoTracking().Single(x => x.Id == stockId).Quantity;
        }

        private static List<decimal> UsedChanges(Setup s, int stockId)
        {
            using var scope = s.Factory.Services.CreateScope();
            return scope.ServiceProvider.GetRequiredService<AppDbContext>().StockMoves.IgnoreQueryFilters().AsNoTracking()
                .Where(m => m.StockItemId == stockId && m.Kind == StockMoveKind.Used).Select(m => m.Change).ToList();
        }

        private void SetTenant(WebApplicationFactory<Program> f, int id, string? capabilities, string? plan = null)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = db.Tenants.IgnoreQueryFilters().Single(t => t.Id == id);
            tenant.Capabilities = capabilities;
            tenant.Plan = plan;
            db.SaveChanges();
        }

        private int AddTenant(WebApplicationFactory<Program> f, string name, string? capabilities)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = new Tenant { Name = name, IsActive = true, Capabilities = capabilities };
            db.Tenants.Add(tenant);
            db.SaveChanges();
            return tenant.Id;
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role)
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", "1");
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        [Fact]
        public async Task Sale250g_TakesAQuarterKg()
        {
            var s = Build();
            using var f = s.Factory;
            await Sell(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.25m });
            Assert.Equal(1.75m, StockOf(s, s.PaneerStockId));
            Assert.Equal(new List<decimal> { -0.25m }, UsedChanges(s, s.PaneerStockId));
        }

        [Fact]
        public async Task Sale1point5Litre_Takes1point5Litre()
        {
            var s = Build();
            using var f = s.Factory;
            await Sell(s, new { menuItemId = s.MilkByLitreId, quantity = 1, measure = 1.5m });
            Assert.Equal(8.5m, StockOf(s, s.MilkStockId));
        }

        [Fact]
        public async Task PieceItem_Unchanged()
        {
            var s = Build();
            using var f = s.Factory;
            await Sell(s, new { menuItemId = s.ChaiId, quantity = 2 });
            Assert.Equal(9.7m, StockOf(s, s.MilkStockId));
        }

        [Fact]
        public async Task TwoLinesOf500g_Take1Kg()
        {
            var s = Build();
            using var f = s.Factory;
            await Sell(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.5m }, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.5m });
            Assert.Equal(1m, StockOf(s, s.PaneerStockId));
        }

        [Fact]
        public async Task TwoOf250g_TakeHalfKg()
        {
            var s = Build();
            using var f = s.Factory;
            await Sell(s, new { menuItemId = s.PaneerId, quantity = 2, measure = 0.25m });
            Assert.Equal(1.5m, StockOf(s, s.PaneerStockId));
        }

        [Fact]
        public async Task FiveGrams_KeepsThreeDecimals()
        {
            var s = Build();
            using var f = s.Factory;
            await Sell(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.005m });
            Assert.Equal(1.995m, StockOf(s, s.PaneerStockId));
        }

        [Fact]
        public async Task AnotherBusinessStock_NeverTouched()
        {
            var s = Build();
            using var f = s.Factory;
            var other = AddTenant(f, "Fix5 Other Dairy", null);
            int otherStockId;
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var stock = new StockItem { TenantId = other, Name = "Paneer", Unit = "kg", Quantity = 5m };
                db.StockItems.Add(stock);
                await db.SaveChangesAsync();
                otherStockId = stock.Id;
            }
            await Sell(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.25m });
            Assert.Equal(1.75m, StockOf(s, s.PaneerStockId));
            Assert.Equal(5m, StockOf(s, otherStockId));
        }

        [Fact]
        public async Task WithoutRecipes_SaleWorks_TakesNothing()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, StockOnly);
            await Sell(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.25m });
            Assert.Equal(2m, StockOf(s, s.PaneerStockId));
            Assert.Empty(UsedChanges(s, s.PaneerStockId));
        }

        [Fact]
        public async Task AmountForAPieceItem_Refused()
        {
            var s = Build();
            using var f = s.Factory;
            var res = await Place(s, new { menuItemId = s.ChaiId, quantity = 1, measure = 0.25m });
            Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
            Assert.Contains("Masala Chai is sold by the piece.", await res.Content.ReadAsStringAsync());
            Assert.Equal(10m, StockOf(s, s.MilkStockId));
            Assert.Empty(UsedChanges(s, s.MilkStockId));
        }

        [Fact]
        public async Task ZeroAmount_Refused()
        {
            var s = Build();
            using var f = s.Factory;
            var res = await Place(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0m });
            Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
            Assert.Contains("Enter how much Paneer (more than 0, at most 100 kg).", await res.Content.ReadAsStringAsync());
            Assert.Equal(2m, StockOf(s, s.PaneerStockId));
        }
    }
}
