using System;
using System.Collections.Generic;
using System.Globalization;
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
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Inventory;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // C7c: every /api/stock endpoint answers 403 with the C6 message when the caller's business does not have stock,
    // and the recipe endpoints when it does not have recipes (own list C3 or plan C4). Businesses that have them work as before.
    public class StockCapabilityTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string StockOff = "Stock is not in your plan. Ask your provider to switch it on.";
        private const string RecipesOff = "Recipes is not in your plan. Ask your provider to switch it on.";
        private static readonly string[] StockRoles = { "cashier", "kitchen", "manager", "admin" };
        private readonly WebApplicationFactory<Program> _factory;

        public StockCapabilityTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private WebApplicationFactory<Program> Build(Dictionary<string, string?>? settings = null)
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder =>
            {
                if (settings != null) builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(settings));
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                    services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                    services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
                });
            });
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

        private static int MenuItemId(WebApplicationFactory<Program> f)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            // The test database has no menu: add one item for business 1 the first time (C7cb).
            var existing = db.MenuItems.IgnoreQueryFilters().Where(m => m.TenantId == 1 && !m.IsDeleted).OrderBy(m => m.Id).FirstOrDefault();
            if (existing != null) return existing.Id;
            var category = new MenuCategory { Name = "Tea", SortOrder = 1, TenantId = 1 };
            db.MenuCategories.Add(category);
            db.SaveChanges();
            var chai = new MenuItem { Name = "Masala Chai", Price = 20m, Category = "Tea", CategoryId = category.Id, TenantId = 1 };
            db.MenuItems.Add(chai);
            db.SaveChanges();
            return chai.Id;
        }

        private static (List<StockItem> Items, int Moves, int RecipeLines) Stored(WebApplicationFactory<Program> f)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return (db.StockItems.IgnoreQueryFilters().AsNoTracking().ToList(),
                db.StockMoves.IgnoreQueryFilters().Count(),
                db.RecipeLines.IgnoreQueryFilters().Count());
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task AssertOff(HttpResponseMessage response, string message, string capability)
        {
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            Assert.Equal(message, doc.RootElement.GetProperty("message").GetString());
            Assert.Equal(capability, doc.RootElement.GetProperty("capability").GetString());
        }

        private static Task AssertStockOff(HttpResponseMessage r) => AssertOff(r, StockOff, "stock");
        private static Task AssertRecipesOff(HttpResponseMessage r) => AssertOff(r, RecipesOff, "recipes");

        private static async Task<int> AddMilk(HttpClient client, string name = "Milk")
        {
            var created = await client.PostAsync("/api/stock", Json(new { name, unit = "l", lowLevel = 2, quantity = 10 }));
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            using var doc = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
            return doc.RootElement.GetProperty("id").GetInt32();
        }

        private static object Recipe(int stockId) => new { lines = new[] { new { stockItemId = stockId, quantity = 0.15m } } };

        [Fact]
        public async Task FeatureOn_StockAndRecipesWork()
        {
            using var f = Build();
            SetTenant(f, 1, TenantCapabilities.ForType(OutletTypes.Restaurant));
            var milk = await AddMilk(As(f, "admin"));
            foreach (var role in StockRoles)
            {
                Assert.Equal(HttpStatusCode.OK, (await As(f, role).GetAsync("/api/stock")).StatusCode);
                Assert.Equal(HttpStatusCode.OK, (await As(f, role).GetAsync($"/api/stock/{milk}/moves")).StatusCode);
            }
            Assert.Equal(HttpStatusCode.OK, (await As(f, "cashier").PostAsync($"/api/stock/{milk}/moves", Json(new { kind = "purchase", quantity = 5, cost = 250 }))).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await As(f, "manager").GetAsync("/api/stock/report")).StatusCode);
            var menu = MenuItemId(f);
            Assert.Equal(HttpStatusCode.OK, (await As(f, "manager").PutAsync($"/api/menu/{menu}/recipe", Json(Recipe(milk)))).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").GetAsync($"/api/menu/{menu}/recipe")).StatusCode);
            Assert.Equal(1, Stored(f).RecipeLines);
        }

        [Fact]
        public async Task OldBusinessWithoutAList_KeepsStockAndRecipes()
        {
            using var f = Build();
            SetTenant(f, 1, null);
            var milk = await AddMilk(As(f, "manager"));
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").GetAsync("/api/stock")).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").PutAsync($"/api/menu/{MenuItemId(f)}/recipe", Json(Recipe(milk)))).StatusCode);
        }

        [Fact]
        public async Task StockOff_EveryStockEndpoint_Gets403WithTheMessage_AndNothingChanges()
        {
            using var f = Build();
            var milk = await AddMilk(As(f, "admin"));
            var before = Stored(f);
            SetTenant(f, 1, "[]");
            foreach (var role in StockRoles)
            {
                var client = As(f, role);
                await AssertStockOff(await client.GetAsync("/api/stock"));
                await AssertStockOff(await client.GetAsync($"/api/stock/{milk}/moves"));
                await AssertStockOff(await client.PostAsync($"/api/stock/{milk}/moves", Json(new { kind = "waste", quantity = 1 })));
            }
            var admin = As(f, "admin");
            await AssertStockOff(await admin.PostAsync("/api/stock", Json(new { name = "Paneer", unit = "kg", lowLevel = 1, quantity = 3 })));
            await AssertStockOff(await admin.PutAsync($"/api/stock/{milk}", Json(new { name = "Changed", unit = "l", lowLevel = 1 })));
            await AssertStockOff(await admin.DeleteAsync($"/api/stock/{milk}"));
            await AssertStockOff(await As(f, "manager").GetAsync("/api/stock/report"));
            var after = Stored(f);
            var item = Assert.Single(after.Items);
            Assert.Equal("Milk", item.Name);
            Assert.False(item.IsDeleted);
            Assert.Equal(10m, item.Quantity);
            Assert.Equal(before.Moves, after.Moves);
        }

        [Fact]
        public async Task NoStockAndNoRecipes_RecipeEndpoints_Get403WithTheRecipesMessage()
        {
            using var f = Build();
            var milk = await AddMilk(As(f, "admin"));
            var menu = MenuItemId(f);
            SetTenant(f, 1, "[]");
            foreach (var role in new[] { "manager", "admin" })
            {
                await AssertRecipesOff(await As(f, role).GetAsync($"/api/menu/{menu}/recipe"));
                await AssertRecipesOff(await As(f, role).PutAsync($"/api/menu/{menu}/recipe", Json(Recipe(milk))));
            }
            Assert.Equal(0, Stored(f).RecipeLines);
        }

        [Fact]
        public async Task Dairy_HasStock_ButNoRecipes()
        {
            using var f = Build();
            SetTenant(f, 1, TenantCapabilities.ForType(OutletTypes.Dairy));
            var milk = await AddMilk(As(f, "manager"));
            Assert.Equal(HttpStatusCode.OK, (await As(f, "cashier").GetAsync("/api/stock")).StatusCode);
            var menu = MenuItemId(f);
            await AssertRecipesOff(await As(f, "manager").GetAsync($"/api/menu/{menu}/recipe"));
            await AssertRecipesOff(await As(f, "admin").PutAsync($"/api/menu/{menu}/recipe", Json(Recipe(milk))));
            Assert.Equal(0, Stored(f).RecipeLines);
        }

        [Fact]
        public async Task FeatureOff_WrongInput_StillGets403_Not400Or404()
        {
            using var f = Build();
            SetTenant(f, 1, "[]");
            var admin = As(f, "admin");
            await AssertStockOff(await admin.PostAsync("/api/stock", Json(new { })));
            await AssertStockOff(await admin.PostAsync("/api/stock", Json(new { name = "", unit = "bucket", lowLevel = -1, quantity = -5 })));
            await AssertStockOff(await admin.PostAsync("/api/stock/999999/moves", Json(new { kind = "nonsense", quantity = 0 })));
            await AssertStockOff(await admin.PutAsync("/api/stock/999999", Json(new { name = new string('x', 500) })));
            await AssertStockOff(await admin.GetAsync("/api/stock/report?from=yesterday&to=31-12-2026"));
            await AssertStockOff(await admin.GetAsync("/api/stock/999999/moves?take=-5"));
            var tooMany = new { lines = Enumerable.Range(1, 40).Select(i => new { stockItemId = i, quantity = -1m }).ToArray() };
            await AssertRecipesOff(await admin.PutAsync("/api/menu/999999/recipe", Json(tooMany)));
            await AssertRecipesOff(await admin.GetAsync("/api/menu/999999/recipe"));
            var stored = Stored(f);
            Assert.Empty(stored.Items);
            Assert.Equal(0, stored.RecipeLines);
        }

        [Fact]
        public async Task WrongRole_StillGetsThePlainRole403_WhetherOnOrOff()
        {
            using var f = Build();
            var milk = await AddMilk(As(f, "admin"));
            var menu = MenuItemId(f);
            foreach (var capabilities in new[] { TenantCapabilities.ForType(OutletTypes.Restaurant), "[]" })
            {
                SetTenant(f, 1, capabilities);
                var waiter = await As(f, "waiter").GetAsync("/api/stock");
                Assert.Equal(HttpStatusCode.Forbidden, waiter.StatusCode);
                Assert.DoesNotContain("not in your plan", await waiter.Content.ReadAsStringAsync());
                var cashierAdd = await As(f, "cashier").PostAsync("/api/stock", Json(new { name = "Paneer", unit = "kg", lowLevel = 1, quantity = 3 }));
                Assert.Equal(HttpStatusCode.Forbidden, cashierAdd.StatusCode);
                Assert.DoesNotContain("not in your plan", await cashierAdd.Content.ReadAsStringAsync());
                var kitchenRecipe = await As(f, "kitchen").PutAsync($"/api/menu/{menu}/recipe", Json(Recipe(milk)));
                Assert.Equal(HttpStatusCode.Forbidden, kitchenRecipe.StatusCode);
                Assert.DoesNotContain("not in your plan", await kitchenRecipe.Content.ReadAsStringAsync());
            }
            var stored = Stored(f);
            Assert.Single(stored.Items);
            Assert.Equal(0, stored.RecipeLines);
        }

        [Fact]
        public async Task AnotherBusinessSwitchedOff_DoesNotChangeThisOne()
        {
            using var f = Build();
            var other = AddTenant(f, "Night Kitchen", "[]").ToString(CultureInfo.InvariantCulture);
            await AssertStockOff(await As(f, "admin", other).GetAsync("/api/stock"));
            await AssertStockOff(await As(f, "admin", other).PostAsync("/api/stock", Json(new { name = "Oil", unit = "l", lowLevel = 1, quantity = 3 })));
            await AssertRecipesOff(await As(f, "admin", other).GetAsync($"/api/menu/{MenuItemId(f)}/recipe"));
            Assert.Empty(Stored(f).Items);
            await AddMilk(As(f, "admin"));
            Assert.Equal(HttpStatusCode.OK, (await As(f, "cashier").GetAsync("/api/stock")).StatusCode);
            Assert.Single(Stored(f).Items);
        }

        [Fact]
        public async Task PlanWithStockButNoRecipes_AndAPlanWithoutStock()
        {
            using var f = Build(new Dictionary<string, string?>
            {
                ["Plans:monthly:Capabilities"] = "tables,stock",
                ["Plans:yearly:Capabilities"] = "tables,reservations"
            });
            SetTenant(f, 1, null, "monthly");
            var milk = await AddMilk(As(f, "admin"));
            Assert.Equal(HttpStatusCode.OK, (await As(f, "cashier").GetAsync("/api/stock")).StatusCode);
            await AssertRecipesOff(await As(f, "admin").PutAsync($"/api/menu/{MenuItemId(f)}/recipe", Json(Recipe(milk))));
            SetTenant(f, 1, null, "yearly");
            await AssertStockOff(await As(f, "cashier").GetAsync("/api/stock"));
            await AssertStockOff(await As(f, "admin").PostAsync($"/api/stock/{milk}/moves", Json(new { kind = "purchase", quantity = 2 })));
            Assert.Equal(0, Stored(f).RecipeLines);
        }

        [Fact]
        public async Task SwitchedBackOn_TheOldStockAndRecipeAreStillThere()
        {
            using var f = Build();
            var milk = await AddMilk(As(f, "admin"));
            var menu = MenuItemId(f);
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").PutAsync($"/api/menu/{menu}/recipe", Json(Recipe(milk)))).StatusCode);
            SetTenant(f, 1, "[]");
            await AssertStockOff(await As(f, "admin").GetAsync("/api/stock"));
            SetTenant(f, 1, TenantCapabilities.ForType(OutletTypes.Restaurant));
            var list = await As(f, "admin").GetAsync("/api/stock");
            Assert.Equal(HttpStatusCode.OK, list.StatusCode);
            using var doc = JsonDocument.Parse(await list.Content.ReadAsStringAsync());
            Assert.Equal("Milk", Assert.Single(doc.RootElement.EnumerateArray()).GetProperty("name").GetString());
            var recipe = await As(f, "manager").GetAsync($"/api/menu/{menu}/recipe");
            using var r = JsonDocument.Parse(await recipe.Content.ReadAsStringAsync());
            Assert.Equal(milk, Assert.Single(r.RootElement.EnumerateArray()).GetProperty("stockItemId").GetInt32());
        }
    }
}
