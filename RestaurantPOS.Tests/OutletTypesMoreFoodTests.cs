using System;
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
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // OT2: three more food outlet types (food truck, fruit and vegetable shop, meat and fish shop). Written by Claude;
    // class, fixture and helpers copied from OutletTypesQuickWinTests (OT1b).
    // Spec (Claude): add three outlet types at the END of OutletTypes.All (the eleven existing types stay exactly as they are):
    //  - food-truck, name 'Food truck': kitchen-screen, tokens, stock, recipes, combos, shifts, credit-notes, expenses; preset takeaway only, no name, no simple counter, kitchen screen on.
    //    'Works offline' = the existing Shop PC edition; no new offline code.
    //  - fruit-veg-shop, name 'Fruit and vegetable shop': stock, sell-by-weight, simple-counter, shifts, credit-notes, expenses; preset takeaway only, simple counter, kitchen screen off.
    //  - meat-fish-shop, name 'Meat and fish shop': same features and preset as the fruit and vegetable shop.
    //  Demo menus (6 items each, most by kg), names in en/gu/hi, docs. Nothing else changes.
    // Test cases: exact key order (14 types); older types unchanged; exact features, valid, no tables/reservations/qr/tips, no kitchen screen/tokens for the two shops;
    //  names and descriptions; preset per type; bad keys unknown (case, spaces, near names); unknown preset throws with its message; exact demo items, units and veg flags;
    //  platform lists them, owner and cashier 403; create food truck (tokens + kitchen screen, no tables, no sell by weight); create fruit shop (simple counter, by weight,
    //  loyalty off so /api/customers is 403); unknown type 400 and nothing added; owner/manager create 403 and nothing added; meat shop demo data by kg, only once (409),
    //  owner cannot fill (403), business 1 does not see it; Vitest names in en/gu/hi, fallback for an unknown key, Add business options in Gujarati, Settings in Hindi/English;
    //  Playwright: one QA3 flow per new type (create with demo data, switched-off menus hidden, sell and pay; by-kg items through the How much? window) and the refusals (owner 403, stranger refused).
    public class OutletTypesMoreFoodTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public OutletTypesMoreFoodTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private WebApplicationFactory<Program> Build()
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder =>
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
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant, string outlet = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            client.DefaultRequestHeaders.Add("X-Test-Outlet", outlet);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static StringContent NewBusiness(string type) => Json(new
        {
            restaurantName = $"OT2 {type}", outletName = "Main", ownerName = "OT2 Owner", ownerEmail = $"ot2.{type}.{Guid.NewGuid():N}@test.local", ownerPassword = "Owner#2026x", outletType = type
        });

        private static async Task<(int Tenant, int Outlet)> Create(WebApplicationFactory<Program> f, string type)
        {
            var created = await As(f, "platform", "0").PostAsync("/api/platform/tenants", NewBusiness(type));
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            var tenantId = (await Read(created)).GetProperty("id").GetInt32();
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return (tenantId, db.Outlets.IgnoreQueryFilters().Where(o => o.TenantId == tenantId).Select(o => o.Id).First());
        }

        private static int TenantCount(WebApplicationFactory<Program> f)
        {
            using var scope = f.Services.CreateScope();
            return scope.ServiceProvider.GetRequiredService<AppDbContext>().Tenants.IgnoreQueryFilters().Count();
        }

        private static readonly string[] NewTypes = { "food-truck", "fruit-veg-shop", "meat-fish-shop" };

        [Fact]
        public void All_ListsFourteenTypes_NewThreeLast()
        {
            Assert.Equal(new[] { "restaurant", "cafe", "takeaway-counter", "cloud-kitchen", "bakery", "dairy", "sweet-shop", "ice-cream-parlour", "juice-bar", "tea-stall", "pan-shop", "food-truck", "fruit-veg-shop", "meat-fish-shop" }, OutletTypes.Keys.ToArray());
        }

        [Fact]
        public void OlderTypes_KeepTheirExactFeatures()
        {
            Assert.Equal(new[] { "loyalty", "stock", "sell-by-weight", "simple-counter", "shifts", "credit-notes", "expenses" }, OutletTypes.Find("dairy")!.Capabilities.ToArray());
            Assert.Equal(new[] { "feedback", "loyalty", "stock", "combos", "sell-by-weight", "simple-counter", "shifts", "credit-notes", "expenses" }, OutletTypes.Find("sweet-shop")!.Capabilities.ToArray());
            Assert.Equal(new[] { "kitchen-screen", "tokens", "feedback", "loyalty", "stock", "recipes", "combos", "shifts", "credit-notes", "expenses" }, OutletTypes.Find("juice-bar")!.Capabilities.ToArray());
            Assert.Equal(new[] { "stock", "simple-counter", "shifts", "expenses" }, OutletTypes.Find("pan-shop")!.Capabilities.ToArray());
        }

        [Fact]
        public void NewTypes_HaveExactFeatures()
        {
            Assert.Equal(new[] { "kitchen-screen", "tokens", "stock", "recipes", "combos", "shifts", "credit-notes", "expenses" }, OutletTypes.Find("food-truck")!.Capabilities.ToArray());
            Assert.Equal(new[] { "stock", "sell-by-weight", "simple-counter", "shifts", "credit-notes", "expenses" }, OutletTypes.Find("fruit-veg-shop")!.Capabilities.ToArray());
            Assert.Equal(new[] { "stock", "sell-by-weight", "simple-counter", "shifts", "credit-notes", "expenses" }, OutletTypes.Find("meat-fish-shop")!.Capabilities.ToArray());

            foreach (var type in NewTypes)
            {
                var capabilities = OutletTypes.Find(type)!.Capabilities.ToArray();
                Assert.Null(Capabilities.Validate(capabilities));
                Assert.DoesNotContain("tables", capabilities);
                Assert.DoesNotContain("reservations", capabilities);
                Assert.DoesNotContain("qr-ordering", capabilities);
                Assert.DoesNotContain("tips", capabilities);
            }

            foreach (var type in new[] { "fruit-veg-shop", "meat-fish-shop" })
            {
                Assert.DoesNotContain("kitchen-screen", OutletTypes.Find(type)!.Capabilities);
                Assert.DoesNotContain("tokens", OutletTypes.Find(type)!.Capabilities);
            }
        }

        [Fact]
        public void NewTypes_HaveNamesAndDescriptions()
        {
            Assert.Equal("Food truck", OutletTypes.Find("food-truck")!.Name);
            Assert.Equal("Fruit and vegetable shop", OutletTypes.Find("fruit-veg-shop")!.Name);
            Assert.Equal("Meat and fish shop", OutletTypes.Find("meat-fish-shop")!.Name);

            foreach (var type in NewTypes)
                Assert.False(string.IsNullOrWhiteSpace(OutletTypes.Find(type)!.Description));
        }

        [Theory]
        [InlineData("food-truck", false)]
        [InlineData("fruit-veg-shop", true)]
        [InlineData("meat-fish-shop", true)]
        public void NewTypes_Preset(string type, bool simpleCounter)
        {
            var start = new OutletSettings { MaxItemQuantity = 12, FirstToken = 5, DineInEnabled = true, TakeawayNeedsName = true, SimpleCounter = !simpleCounter };
            var result = OutletTypes.ApplyPreset(type, start);
            Assert.False(result.DineInEnabled);
            Assert.True(result.TakeawayEnabled);
            Assert.Equal(OrderType.Takeaway, result.DefaultOrderType);
            Assert.False(result.TakeawayNeedsName);
            Assert.Equal(!simpleCounter, result.KitchenScreenEnabled);
            Assert.Equal(simpleCounter, result.SimpleCounter);
            Assert.Equal(12, result.MaxItemQuantity);
            Assert.Equal(5, result.FirstToken);
        }

        [Theory]
        [InlineData("Food-truck")]
        [InlineData("food truck")]
        [InlineData("food-truck ")]
        [InlineData("fruit-shop")]
        [InlineData("vegetable-shop")]
        [InlineData("meat-shop")]
        [InlineData("fish-shop")]
        public void BadKeys_AreUnknown(string key)
        {
            Assert.Null(OutletTypes.Find(key));
            Assert.False(OutletTypes.IsKnown(key));
        }

        [Fact]
        public void BadKey_Preset_Throws()
        {
            var unknown = Assert.Throws<ArgumentException>(() => OutletTypes.ApplyPreset("fruit-shop", new OutletSettings()));
            Assert.Equal("Unknown outlet type: fruit-shop", unknown.Message);
        }

        [Fact]
        public void DemoMenus_NewTypes_ExactItems()
        {
            Assert.Equal(new[] { "Veg Burger", "Paneer Tikka Burger", "Veg Frankie", "Chicken Frankie", "Masala Fries", "Lemon Iced Tea" }, DemoMenus.For("food-truck").Select(i => i.Name).ToArray());
            Assert.Equal(new[] { "Potato", "Onion", "Tomato", "Apple", "Banana Dozen", "Coconut" }, DemoMenus.For("fruit-veg-shop").Select(i => i.Name).ToArray());
            Assert.Equal(new[] { "Chicken Curry Cut", "Chicken Boneless", "Mutton Curry Cut", "Pomfret", "Surmai", "Eggs Tray of 30" }, DemoMenus.For("meat-fish-shop").Select(i => i.Name).ToArray());

            foreach (var type in NewTypes)
            {
                var items = DemoMenus.For(type);
                Assert.True(items.Count >= 5, type);
                Assert.All(items, i => Assert.True(i.Price > 0, i.Name));
                Assert.All(items, i => Assert.NotEqual("Gujarati Thali", i.Name));
                Assert.Equal(items.Count, items.Select(i => i.Name).Distinct().Count());
            }

            Assert.All(DemoMenus.For("food-truck"), i => Assert.Equal("piece", i.SellUnit));
            Assert.Equal(new[] { "kg", "kg", "kg", "kg", "piece", "piece" }, DemoMenus.For("fruit-veg-shop").Select(i => i.SellUnit).ToArray());
            Assert.Equal(new[] { "kg", "kg", "kg", "kg", "kg", "piece" }, DemoMenus.For("meat-fish-shop").Select(i => i.SellUnit).ToArray());

            Assert.All(DemoMenus.For("fruit-veg-shop"), i => Assert.True(i.Veg, i.Name));
            Assert.All(DemoMenus.For("meat-fish-shop"), i => Assert.False(i.Veg, i.Name));
            Assert.False(DemoMenus.For("food-truck").Single(i => i.Name == "Chicken Frankie").Veg);
            Assert.True(DemoMenus.For("food-truck").Single(i => i.Name == "Veg Burger").Veg);
        }

        [Fact]
        public async Task Platform_ListsTheNewTypes_OthersAreRefused()
        {
            using var f = Build();
            var response = await As(f, "platform", "0").GetAsync("/api/platform/outlet-types");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            var types = (await Read(response)).GetProperty("types").EnumerateArray().ToList();
            Assert.Equal(OutletTypes.Keys.ToArray(), types.Select(t => t.GetProperty("key").GetString()!).ToArray());
            Assert.Equal("Food truck", types.Single(t => t.GetProperty("key").GetString() == "food-truck").GetProperty("name").GetString());
            Assert.Equal("Fruit and vegetable shop", types.Single(t => t.GetProperty("key").GetString() == "fruit-veg-shop").GetProperty("name").GetString());
            Assert.Equal("Meat and fish shop", types.Single(t => t.GetProperty("key").GetString() == "meat-fish-shop").GetProperty("name").GetString());

            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "admin", "1").GetAsync("/api/platform/outlet-types")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier", "1").GetAsync("/api/platform/outlet-types")).StatusCode);
        }

        [Fact]
        public async Task Create_FoodTruck_HasTokensAndKitchenScreen_NoTables()
        {
            using var f = Build();
            var (tenantId, outletId) = await Create(f, "food-truck");
            var owner = As(f, "admin", tenantId.ToString(), outletId.ToString());

            var type = await Read(await owner.GetAsync("/api/admin/settings/outlet-type"));
            Assert.Equal("food-truck", type.GetProperty("outletType").GetString());
            Assert.Equal("Food truck", type.GetProperty("name").GetString());

            var settingsResponse = await owner.GetAsync("/api/admin/settings");
            Assert.Equal(HttpStatusCode.OK, settingsResponse.StatusCode);
            var settings = await Read(settingsResponse);
            Assert.False(settings.GetProperty("simpleCounter").GetBoolean());
            Assert.True(settings.GetProperty("kitchenScreenEnabled").GetBoolean());
            Assert.False(settings.GetProperty("dineInEnabled").GetBoolean());

            var capabilitiesResponse = await owner.GetAsync("/api/me/capabilities");
            Assert.Equal(HttpStatusCode.OK, capabilitiesResponse.StatusCode);
            var body = await capabilitiesResponse.Content.ReadAsStringAsync();
            Assert.Contains("\"tokens\"", body);
            Assert.Contains("\"kitchen-screen\"", body);
            Assert.DoesNotContain("\"tables\"", body);
            Assert.DoesNotContain("\"sell-by-weight\"", body);
        }

        [Fact]
        public async Task Create_FruitVegShop_SimpleCounterByWeight_LoyaltySwitchedOff()
        {
            using var f = Build();
            var (tenantId, outletId) = await Create(f, "fruit-veg-shop");
            var owner = As(f, "admin", tenantId.ToString(), outletId.ToString());

            var type = await Read(await owner.GetAsync("/api/admin/settings/outlet-type"));
            Assert.Equal("fruit-veg-shop", type.GetProperty("outletType").GetString());
            Assert.Equal("Fruit and vegetable shop", type.GetProperty("name").GetString());

            var settings = await Read(await owner.GetAsync("/api/admin/settings"));
            Assert.True(settings.GetProperty("simpleCounter").GetBoolean());
            Assert.False(settings.GetProperty("kitchenScreenEnabled").GetBoolean());
            Assert.False(settings.GetProperty("dineInEnabled").GetBoolean());

            var body = await (await owner.GetAsync("/api/me/capabilities")).Content.ReadAsStringAsync();
            Assert.Contains("\"sell-by-weight\"", body);
            Assert.Contains("\"simple-counter\"", body);
            Assert.DoesNotContain("\"loyalty\"", body);
            Assert.DoesNotContain("\"kitchen-screen\"", body);

            // Loyalty is not in this type, so the loyalty guests endpoint is refused.
            Assert.Equal(HttpStatusCode.Forbidden, (await owner.GetAsync("/api/customers")).StatusCode);
        }

        [Fact]
        public async Task Create_UnknownType_Is400_AndAddsNothing()
        {
            using var f = Build();
            var before = TenantCount(f);
            var response = await As(f, "platform", "0").PostAsync("/api/platform/tenants", NewBusiness("vegetable-shop"));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Equal("Choose a known outlet type.", (await Read(response)).GetProperty("errors").GetProperty("outlettype")[0].GetString());
            Assert.Equal(before, TenantCount(f));
        }

        [Theory]
        [InlineData("admin")]
        [InlineData("manager")]
        public async Task Create_ByOwnerOrManager_Is403_AndAddsNothing(string role)
        {
            using var f = Build();
            var before = TenantCount(f);
            var response = await As(f, role, "1").PostAsync("/api/platform/tenants", NewBusiness("meat-fish-shop"));
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            Assert.Equal(before, TenantCount(f));
        }

        [Fact]
        public async Task DemoData_MeatFishShop_ByKg_OnlyOnce_OnlyItsOwnBusiness()
        {
            using var f = Build();
            var (tenantId, outletId) = await Create(f, "meat-fish-shop");
            var platform = As(f, "platform", "0");
            var filled = await platform.PostAsync($"/api/platform/tenants/{tenantId}/demo", Json(new { }));
            Assert.True(filled.IsSuccessStatusCode, await filled.Content.ReadAsStringAsync());
            Assert.Equal(DemoMenus.For("meat-fish-shop").Count, (await Read(filled)).GetProperty("items").GetInt32());

            var menuResponse = await As(f, "manager", tenantId.ToString(), outletId.ToString()).GetAsync("/api/menuitems");
            Assert.Equal(HttpStatusCode.OK, menuResponse.StatusCode);
            var menu = await menuResponse.Content.ReadAsStringAsync();
            Assert.Contains("Chicken Curry Cut", menu);
            Assert.Contains("\"sellUnit\":\"kg\"", menu);
            Assert.DoesNotContain("Gujarati Thali", menu);

            // Business 1 does not see the meat shop's demo menu.
            var otherMenu = await As(f, "manager", "1", "1").GetStringAsync("/api/menuitems");
            Assert.DoesNotContain("Chicken Curry Cut", otherMenu);

            Assert.Equal(HttpStatusCode.Conflict, (await platform.PostAsync($"/api/platform/tenants/{tenantId}/demo", Json(new { }))).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "admin", tenantId.ToString(), outletId.ToString())
                .PostAsync($"/api/platform/tenants/{tenantId}/demo", Json(new { }))).StatusCode);
        }
    }
}
