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
    // ST5a: a menu item sold straight from stock takes exactly the amount sold from its one linked stock item.
    public class StockLinkTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public StockLinkTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private const string StockOnly = "[\"tables\",\"stock\"]";
        private const string NoStock = "[\"tables\"]";
        private const string StockOff = "Stock is not in your plan. Ask your provider to switch it on.";
        private const string WrongStockItem = "Choose a stock item from this outlet's stock list.";

        private record Setup(WebApplicationFactory<Program> Factory, int TableId, int PaneerId, int MilkId, int CurdCupId, int ChaiId, int GheeId,
            int PaneerStockId, int MilkStockId, int CurdCupStockId, int GheeStockId);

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
            var category = new MenuCategory { Name = "St5 Dairy", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var table = new RestaurantTable { TableNumber = "S5", QRCodeString = "st5-" + Guid.NewGuid().ToString("N"), SortOrder = 50 };
            db.RestaurantTables.Add(table);
            var paneerStock = new StockItem { Name = "Paneer", Unit = "kg", Quantity = 2m };
            var milkStock = new StockItem { Name = "Milk", Unit = "l", Quantity = 10m };
            var curdCupStock = new StockItem { Name = "Curd cups", Unit = "pcs", Quantity = 20m };
            var gheeStock = new StockItem { Name = "Ghee", Unit = "kg", Quantity = 3m };
            db.StockItems.AddRange(paneerStock, milkStock, curdCupStock, gheeStock);
            db.SaveChanges();
            var paneer = new MenuItem { Name = "Paneer", Price = 400m, Category = "St5 Dairy", CategoryId = category.Id, SellUnit = "kg" };
            var milk = new MenuItem { Name = "Milk", Price = 60m, Category = "St5 Dairy", CategoryId = category.Id, SellUnit = "litre" };
            var curdCup = new MenuItem { Name = "Curd cup", Price = 30m, Category = "St5 Dairy", CategoryId = category.Id };
            var chai = new MenuItem { Name = "Masala Chai", Price = 20m, Category = "St5 Dairy", CategoryId = category.Id };
            var ghee = new MenuItem { Name = "Ghee", Price = 700m, Category = "St5 Dairy", CategoryId = category.Id, SellUnit = "kg" };
            db.MenuItems.AddRange(paneer, milk, curdCup, chai, ghee);
            db.SaveChanges();
            db.StockLinks.AddRange(
                new StockLink { MenuItemId = paneer.Id, StockItemId = paneerStock.Id },
                new StockLink { MenuItemId = milk.Id, StockItemId = milkStock.Id },
                new StockLink { MenuItemId = curdCup.Id, StockItemId = curdCupStock.Id });
            db.RecipeLines.Add(new RecipeLine { MenuItemId = chai.Id, StockItemId = milkStock.Id, Quantity = 0.15m });
            db.SaveChanges();
            return new Setup(f, table.Id, paneer.Id, milk.Id, curdCup.Id, chai.Id, ghee.Id, paneerStock.Id, milkStock.Id, curdCupStock.Id, gheeStock.Id);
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

        // The stock item ids linked to a menu item (empty list = no link).
        private static List<int> LinksOf(Setup s, int menuItemId)
        {
            using var scope = s.Factory.Services.CreateScope();
            return scope.ServiceProvider.GetRequiredService<AppDbContext>().StockLinks.IgnoreQueryFilters().AsNoTracking()
                .Where(l => l.MenuItemId == menuItemId).Select(l => l.StockItemId).ToList();
        }

        private static int RecipeLineCount(Setup s, int menuItemId)
        {
            using var scope = s.Factory.Services.CreateScope();
            return scope.ServiceProvider.GetRequiredService<AppDbContext>().RecipeLines.IgnoreQueryFilters().AsNoTracking().Count(r => r.MenuItemId == menuItemId);
        }

        private static void SetTenant(WebApplicationFactory<Program> f, int id, string? capabilities, string? plan = null)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = db.Tenants.IgnoreQueryFilters().Single(t => t.Id == id);
            tenant.Capabilities = capabilities;
            tenant.Plan = plan;
            db.SaveChanges();
        }

        private static int AddTenant(WebApplicationFactory<Program> f, string name, string? capabilities)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = new Tenant { Name = name, IsActive = true, Capabilities = capabilities };
            db.Tenants.Add(tenant);
            db.SaveChanges();
            return tenant.Id;
        }

        // Adds a stock item (or, with menu: true, a menu item) owned by another business; returns its id.
        private static int AddForTenant(WebApplicationFactory<Program> f, int tenantId, bool menu)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.CurrentTenantId = tenantId; // SaveChanges stamps TenantId from CurrentTenantId on new rows
            if (menu)
            {
                var item = new MenuItem { TenantId = tenantId, Name = "St5 Other Paneer", Price = 300m, Category = "Other", SellUnit = "kg" };
                db.MenuItems.Add(item);
                db.SaveChanges();
                return item.Id;
            }
            var stock = new StockItem { TenantId = tenantId, Name = "Paneer", Unit = "kg", Quantity = 5m };
            db.StockItems.Add(stock);
            db.SaveChanges();
            return stock.Id;
        }

        private static void DeleteStockItem(WebApplicationFactory<Program> f, int stockId)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.StockItems.IgnoreQueryFilters().Single(x => x.Id == stockId).IsDeleted = true;
            db.SaveChanges();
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
        public async Task Sale100g_Takes0point1Kg()
        {
            var s = Build(); using var f = s.Factory;
            await Sell(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.1m });
            Assert.Equal(1.9m, StockOf(s, s.PaneerStockId));
            Assert.Equal(new List<decimal> { -0.1m }, UsedChanges(s, s.PaneerStockId));
        }

        [Fact]
        public async Task Sale250g_Takes0point25Kg()
        {
            var s = Build(); using var f = s.Factory;
            await Sell(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.25m });
            Assert.Equal(1.75m, StockOf(s, s.PaneerStockId));
            Assert.Equal(new List<decimal> { -0.25m }, UsedChanges(s, s.PaneerStockId));
        }

        [Fact]
        public async Task TwoPieces_TakeTwo()
        {
            var s = Build(); using var f = s.Factory;
            await Sell(s, new { menuItemId = s.CurdCupId, quantity = 2 });
            Assert.Equal(18m, StockOf(s, s.CurdCupStockId));
            Assert.Equal(new List<decimal> { -2m }, UsedChanges(s, s.CurdCupStockId));
        }

        [Fact]
        public async Task Sale1point5Litre_Takes1point5Litre()
        {
            var s = Build(); using var f = s.Factory;
            await Sell(s, new { menuItemId = s.MilkId, quantity = 1, measure = 1.5m });
            Assert.Equal(8.5m, StockOf(s, s.MilkStockId));
            Assert.Equal(new List<decimal> { -1.5m }, UsedChanges(s, s.MilkStockId));
        }

        [Fact]
        public async Task AnotherBusinessStock_NeverTouched()
        {
            var s = Build(); using var f = s.Factory;
            var otherTenantId = AddTenant(f, "St5 Other Dairy", null);
            var otherStockId = AddForTenant(f, otherTenantId, false);
            await Sell(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.25m });
            Assert.Equal(1.75m, StockOf(s, s.PaneerStockId));
            Assert.Empty(UsedChanges(s, otherStockId));
            Assert.Equal(5m, StockOf(s, otherStockId));
        }

        [Fact]
        public async Task StockOnly_LinkedItemTaken_RecipeItemNot()
        {
            var s = Build(); using var f = s.Factory;
            SetTenant(f, 1, StockOnly);
            await Sell(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.25m }, new { menuItemId = s.ChaiId, quantity = 1 });
            Assert.Equal(1.75m, StockOf(s, s.PaneerStockId));
            Assert.Equal(new List<decimal> { -0.25m }, UsedChanges(s, s.PaneerStockId));
            Assert.Equal(10m, StockOf(s, s.MilkStockId));
            Assert.Empty(UsedChanges(s, s.MilkStockId));
        }

        [Fact]
        public async Task StockOff_SaleWorks_TakesNothing()
        {
            var s = Build(); using var f = s.Factory;
            SetTenant(f, 1, NoStock);
            await Sell(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.25m });
            Assert.Equal(2m, StockOf(s, s.PaneerStockId));
            Assert.Empty(UsedChanges(s, s.PaneerStockId));
        }

        [Fact]
        public async Task PutLink_Saves_AndGetReturnsIt()
        {
            var s = Build(); using var f = s.Factory;
            var res = await As(f, "manager").PutAsync($"/api/menu/{s.GheeId}/stock-link", Json(new { stockItemId = s.GheeStockId }));
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var json = await Read(res);
            Assert.Equal(s.GheeStockId, json.GetProperty("stockItemId").GetInt32());
            Assert.Equal("Ghee", json.GetProperty("name").GetString());
            Assert.Equal("kg", json.GetProperty("unit").GetString());
            Assert.Equal(new List<int> { s.GheeStockId }, LinksOf(s, s.GheeId));

            var getRes = await As(f, "manager").GetAsync($"/api/menu/{s.GheeId}/stock-link");
            Assert.Equal(HttpStatusCode.OK, getRes.StatusCode);
            var getJson = await Read(getRes);
            Assert.Equal(s.GheeStockId, getJson.GetProperty("stockItemId").GetInt32());
            Assert.Equal("Ghee", getJson.GetProperty("name").GetString());
            Assert.Equal("kg", getJson.GetProperty("unit").GetString());
        }

        [Fact]
        public async Task PutLinkTwice_ReplacesTheLink()
        {
            var s = Build(); using var f = s.Factory;
            int freshPaneerId;
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var freshPaneer = new StockItem { Name = "Paneer fresh", Unit = "kg", Quantity = 1m };
                db.StockItems.Add(freshPaneer);
                await db.SaveChangesAsync();
                freshPaneerId = freshPaneer.Id;
            }
            var res = await As(f, "manager").PutAsync($"/api/menu/{s.PaneerId}/stock-link", Json(new { stockItemId = freshPaneerId }));
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            Assert.Equal(new List<int> { freshPaneerId }, LinksOf(s, s.PaneerId));
        }

        [Fact]
        public async Task PutNull_RemovesLink()
        {
            var s = Build(); using var f = s.Factory;
            var res = await As(f, "admin").PutAsync($"/api/menu/{s.PaneerId}/stock-link", Json(new { stockItemId = (int?)null }));
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var json = await Read(res);
            Assert.Equal(JsonValueKind.Null, json.GetProperty("stockItemId").ValueKind);
            Assert.Empty(LinksOf(s, s.PaneerId));

            var getRes = await As(f, "admin").GetAsync($"/api/menu/{s.PaneerId}/stock-link");
            Assert.Equal(HttpStatusCode.OK, getRes.StatusCode);
            var getJson = await Read(getRes);
            Assert.Equal(JsonValueKind.Null, getJson.GetProperty("stockItemId").ValueKind);

            await Sell(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.25m });
            Assert.Equal(2m, StockOf(s, s.PaneerStockId));
            Assert.Empty(UsedChanges(s, s.PaneerStockId));
        }

        [Fact]
        public async Task UnitMismatch_Refused()
        {
            var s = Build(); using var f = s.Factory;
            var res1 = await As(f, "manager").PutAsync($"/api/menu/{s.GheeId}/stock-link", Json(new { stockItemId = s.MilkStockId }));
            Assert.Equal(HttpStatusCode.BadRequest, res1.StatusCode);
            Assert.Contains("Choose a stock item counted in kg.", await res1.Content.ReadAsStringAsync());
            Assert.Empty(LinksOf(s, s.GheeId));

            var res2 = await As(f, "manager").PutAsync($"/api/menu/{s.MilkId}/stock-link", Json(new { stockItemId = s.CurdCupStockId }));
            Assert.Equal(HttpStatusCode.BadRequest, res2.StatusCode);
            Assert.Contains("Choose a stock item counted in l.", await res2.Content.ReadAsStringAsync());
            Assert.Equal(new List<int> { s.MilkStockId }, LinksOf(s, s.MilkId));

            var res3 = await As(f, "manager").PutAsync($"/api/menu/{s.CurdCupId}/stock-link", Json(new { stockItemId = s.GheeStockId }));
            Assert.Equal(HttpStatusCode.BadRequest, res3.StatusCode);
            Assert.Contains("Choose a stock item counted in pcs.", await res3.Content.ReadAsStringAsync());
            Assert.Equal(new List<int> { s.CurdCupStockId }, LinksOf(s, s.CurdCupId));
        }

        [Fact]
        public async Task ItemWithRecipe_LinkRefused()
        {
            var s = Build(); using var f = s.Factory;
            var res = await As(f, "manager").PutAsync($"/api/menu/{s.ChaiId}/stock-link", Json(new { stockItemId = s.CurdCupStockId }));
            Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
            Assert.Contains("This item already has a recipe. Remove the recipe first.", await res.Content.ReadAsStringAsync());
            Assert.Empty(LinksOf(s, s.ChaiId));
            Assert.Equal(1, RecipeLineCount(s, s.ChaiId));
        }

        [Fact]
        public async Task LinkedItem_RecipeRefused_EmptyRecipeAllowed()
        {
            var s = Build(); using var f = s.Factory;
            var res1 = await As(f, "manager").PutAsync($"/api/menu/{s.PaneerId}/recipe", Json(new { lines = new[] { new { stockItemId = s.GheeStockId, quantity = 1m } } }));
            Assert.Equal(HttpStatusCode.BadRequest, res1.StatusCode);
            Assert.Contains("This item takes from a stock item. Remove that link first.", await res1.Content.ReadAsStringAsync());
            Assert.Equal(0, RecipeLineCount(s, s.PaneerId));
            Assert.Equal(new List<int> { s.PaneerStockId }, LinksOf(s, s.PaneerId));

            var res2 = await As(f, "manager").PutAsync($"/api/menu/{s.PaneerId}/recipe", Json(new { lines = new object[0] }));
            Assert.Equal(HttpStatusCode.OK, res2.StatusCode);
            Assert.Equal(0, RecipeLineCount(s, s.PaneerId));
            Assert.Equal(new List<int> { s.PaneerStockId }, LinksOf(s, s.PaneerId));
        }

        [Fact]
        public async Task StockSwitchedOff_Gives403()
        {
            var s = Build(); using var f = s.Factory;
            SetTenant(f, 1, NoStock);
            var resGet = await As(f, "admin").GetAsync($"/api/menu/{s.GheeId}/stock-link");
            Assert.Equal(HttpStatusCode.Forbidden, resGet.StatusCode);
            Assert.Contains(StockOff, await resGet.Content.ReadAsStringAsync());
            Assert.Empty(LinksOf(s, s.GheeId));

            var resPut = await As(f, "admin").PutAsync($"/api/menu/{s.GheeId}/stock-link", Json(new { stockItemId = s.GheeStockId }));
            Assert.Equal(HttpStatusCode.Forbidden, resPut.StatusCode);
            Assert.Contains(StockOff, await resPut.Content.ReadAsStringAsync());
            Assert.Empty(LinksOf(s, s.GheeId));
        }

        [Fact]
        public async Task CashierAndKitchen_Get403()
        {
            var s = Build(); using var f = s.Factory;
            var roles = new[] { "cashier", "kitchen" };
            foreach (var role in roles)
            {
                var resPut = await As(f, role).PutAsync($"/api/menu/{s.GheeId}/stock-link", Json(new { stockItemId = s.GheeStockId }));
                Assert.Equal(HttpStatusCode.Forbidden, resPut.StatusCode);
                Assert.Empty(LinksOf(s, s.GheeId));

                var resGet = await As(f, role).GetAsync($"/api/menu/{s.GheeId}/stock-link");
                Assert.Equal(HttpStatusCode.Forbidden, resGet.StatusCode);
                Assert.Empty(LinksOf(s, s.GheeId));
            }
        }

        [Fact]
        public async Task AnotherBusinessStockItem_Refused()
        {
            var s = Build(); using var f = s.Factory;
            var otherTenantId = AddTenant(f, "St5 Other Dairy", null);
            var otherStockId = AddForTenant(f, otherTenantId, false);
            var res = await As(f, "manager").PutAsync($"/api/menu/{s.GheeId}/stock-link", Json(new { stockItemId = otherStockId }));
            Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
            Assert.Contains(WrongStockItem, await res.Content.ReadAsStringAsync());
            Assert.Empty(LinksOf(s, s.GheeId));
        }

        [Fact]
        public async Task UnknownOrDeletedStockItem_Refused()
        {
            var s = Build(); using var f = s.Factory;
            var res1 = await As(f, "manager").PutAsync($"/api/menu/{s.GheeId}/stock-link", Json(new { stockItemId = 999999 }));
            Assert.Equal(HttpStatusCode.BadRequest, res1.StatusCode);
            Assert.Contains(WrongStockItem, await res1.Content.ReadAsStringAsync());
            Assert.Empty(LinksOf(s, s.GheeId));

            DeleteStockItem(f, s.GheeStockId);
            var res2 = await As(f, "manager").PutAsync($"/api/menu/{s.GheeId}/stock-link", Json(new { stockItemId = s.GheeStockId }));
            Assert.Equal(HttpStatusCode.BadRequest, res2.StatusCode);
            Assert.Contains(WrongStockItem, await res2.Content.ReadAsStringAsync());
            Assert.Empty(LinksOf(s, s.GheeId));
        }

        [Fact]
        public async Task AnotherBusinessOrUnknownMenuItem_404()
        {
            var s = Build(); using var f = s.Factory;
            var otherTenantId = AddTenant(f, "St5 Other Dairy", null);
            var otherMenuItemId = AddForTenant(f, otherTenantId, true);
            var resGet1 = await As(f, "manager").GetAsync($"/api/menu/{otherMenuItemId}/stock-link");
            Assert.Equal(HttpStatusCode.NotFound, resGet1.StatusCode);
            Assert.Empty(LinksOf(s, otherMenuItemId));

            var resPut1 = await As(f, "manager").PutAsync($"/api/menu/{otherMenuItemId}/stock-link", Json(new { stockItemId = s.GheeStockId }));
            Assert.Equal(HttpStatusCode.NotFound, resPut1.StatusCode);
            Assert.Empty(LinksOf(s, otherMenuItemId));

            var resGet2 = await As(f, "manager").GetAsync($"/api/menu/999999/stock-link");
            Assert.Equal(HttpStatusCode.NotFound, resGet2.StatusCode);
            Assert.Empty(LinksOf(s, 999999));

            var resPut2 = await As(f, "manager").PutAsync($"/api/menu/999999/stock-link", Json(new { stockItemId = s.GheeStockId }));
            Assert.Equal(HttpStatusCode.NotFound, resPut2.StatusCode);
            Assert.Empty(LinksOf(s, 999999));
        }
    }
}
