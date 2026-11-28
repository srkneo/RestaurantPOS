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
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Inventory;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // C7c2: a completed order takes its recipe from stock only when its own business has recipes (and so stock) by the C6 rule:
    // own list AND plan (AND the shop PC lease). Without it nothing is taken and no Used move is written; sales are never blocked.
    public class StockOnSalesCapabilityTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string WithRecipes = "[\"tables\",\"stock\",\"recipes\"]";
        private const string StockOnly = "[\"tables\",\"stock\"]";
        private const string RecipesWithoutStock = "[\"tables\",\"recipes\"]";
        private const string NoStock = "[\"tables\"]";
        private readonly WebApplicationFactory<Program> _factory;

        public StockOnSalesCapabilityTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private record Setup(WebApplicationFactory<Program> Factory, int TableId, int ChaiId, int MilkId);

        // Masala Chai uses 0.15 l milk per portion; 10 l milk in stock. Recipe and stock are stored directly, so they exist even when the
        // recipe and stock endpoints are refused.
        private Setup Build(Dictionary<string, string?>? config = null)
        {
            var dbName = Guid.NewGuid().ToString();
            var f = _factory.WithWebHostBuilder(builder =>
            {
                if (config != null) builder.ConfigureAppConfiguration((_, c) => c.AddInMemoryCollection(config));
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
            var category = new MenuCategory { Name = "Tea", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var table = new RestaurantTable { TableNumber = "3", QRCodeString = "t1-3", SortOrder = 3 };
            db.RestaurantTables.Add(table);
            var milk = new StockItem { Name = "Milk", Unit = "l", Quantity = 10m };
            db.StockItems.Add(milk);
            db.SaveChanges();
            var chai = new MenuItem { Name = "Masala Chai", Price = 20m, Category = "Tea", CategoryId = category.Id };
            db.MenuItems.Add(chai);
            db.SaveChanges();
            db.RecipeLines.Add(new RecipeLine { MenuItemId = chai.Id, StockItemId = milk.Id, Quantity = 0.15m });
            db.SaveChanges();
            return new Setup(f, table.Id, chai.Id, milk.Id);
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

        // Places an order of two chai and completes it (Ready, then Completed); every step must succeed.
        private static async Task SellTwoChai(Setup s)
        {
            var placed = await As(s.Factory, "cashier").PostAsync("/api/orders", Json(new
            {
                table = s.TableId, clientOrderId = Guid.NewGuid(), items = new[] { new { menuItemId = s.ChaiId, quantity = 2 } }
            }));
            Assert.Equal(HttpStatusCode.OK, placed.StatusCode);
            var orderId = (await Read(placed)).GetProperty("orderId").GetInt32();
            var admin = As(s.Factory, "admin");
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync($"/api/orders/{orderId}/status", Json(new { status = "Ready" }))).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync($"/api/orders/{orderId}/status", Json(new { status = "Completed" }))).StatusCode);
        }

        private static decimal Milk(Setup s)
        {
            using var scope = s.Factory.Services.CreateScope();
            return scope.ServiceProvider.GetRequiredService<AppDbContext>().StockItems.IgnoreQueryFilters().AsNoTracking().Single(x => x.Id == s.MilkId).Quantity;
        }

        private static int UsedMoves(Setup s)
        {
            using var scope = s.Factory.Services.CreateScope();
            return scope.ServiceProvider.GetRequiredService<AppDbContext>().StockMoves.IgnoreQueryFilters().AsNoTracking()
                .Count(m => m.StockItemId == s.MilkId && m.Kind == StockMoveKind.Used);
        }

        [Fact]
        public async Task WithRecipes_CompletedOrderTakesItsRecipeFromStock()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, WithRecipes);
            await SellTwoChai(s);
            Assert.Equal(9.7m, Milk(s));
            Assert.Equal(1, UsedMoves(s));
        }

        [Fact]
        public async Task NoList_KeepsTakingStock_AsBefore()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, null);
            await SellTwoChai(s);
            Assert.Equal(9.7m, Milk(s));
            Assert.Equal(1, UsedMoves(s));
        }

        [Fact]
        public async Task StockWithoutRecipes_SaleWorks_ButTakesNothing()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, StockOnly);
            await SellTwoChai(s);
            Assert.Equal(10m, Milk(s));
            Assert.Equal(0, UsedMoves(s));
            // Stock itself is still there for a dairy.
            Assert.Equal(HttpStatusCode.OK, (await As(f, "manager").GetAsync("/api/stock")).StatusCode);
        }

        [Fact]
        public async Task NoStock_TakesNothing()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, NoStock);
            await SellTwoChai(s);
            Assert.Equal(10m, Milk(s));
            Assert.Equal(0, UsedMoves(s));
        }

        [Fact]
        public async Task RecipesWithoutStock_DependencyMissing_TakesNothing()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, RecipesWithoutStock);
            await SellTwoChai(s);
            Assert.Equal(10m, Milk(s));
            Assert.Equal(0, UsedMoves(s));
        }

        [Fact]
        public async Task PlanWithoutRecipes_TakesNothing_EvenWhenTheOwnListHasRecipes()
        {
            var s = Build(new Dictionary<string, string?> { ["Plans:monthly:Capabilities"] = "tables,stock" });
            using var f = s.Factory;
            SetTenant(f, 1, WithRecipes, "monthly");
            await SellTwoChai(s);
            Assert.Equal(10m, Milk(s));
            Assert.Equal(0, UsedMoves(s));
        }

        [Fact]
        public async Task PlanWithRecipes_TakesStock()
        {
            var s = Build(new Dictionary<string, string?> { ["Plans:monthly:Capabilities"] = "tables,stock,recipes" });
            using var f = s.Factory;
            SetTenant(f, 1, WithRecipes, "monthly");
            await SellTwoChai(s);
            Assert.Equal(9.7m, Milk(s));
        }

        [Fact]
        public async Task AnotherBusinessWithoutRecipes_DoesNotChangeThisBusiness()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, WithRecipes);
            AddTenant(f, "Other Dairy", NoStock);
            await SellTwoChai(s);
            Assert.Equal(9.7m, Milk(s));
        }

        [Fact]
        public async Task AnotherBusinessWithRecipes_DoesNotSwitchItOnForThisBusiness()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, StockOnly);
            AddTenant(f, "Other Cafe", WithRecipes);
            await SellTwoChai(s);
            Assert.Equal(10m, Milk(s));
            Assert.Equal(0, UsedMoves(s));
        }

        [Fact]
        public async Task SwitchedBackOn_OnlyNewSalesTakeStock()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, StockOnly);
            await SellTwoChai(s);
            Assert.Equal(10m, Milk(s));
            SetTenant(f, 1, WithRecipes);
            await SellTwoChai(s);
            Assert.Equal(9.7m, Milk(s));
            Assert.Equal(1, UsedMoves(s));
        }
    }
}
