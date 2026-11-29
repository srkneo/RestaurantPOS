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
    // OT1: five food counter outlet types (sweet and farsan shop, ice-cream parlour, juice bar, tea and coffee stall, pan shop).
    // Written by Aider in OT1; OT1b (Claude) fixed the helpers (Platform/Body did not exist), the created outlet id and the tenant count.
    public class OutletTypesQuickWinTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public OutletTypesQuickWinTests(WebApplicationFactory<Program> factory) => _factory = factory;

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
            restaurantName = $"OT1 {type}", outletName = "Main", ownerName = "OT1 Owner", ownerEmail = $"ot1.{type}.{Guid.NewGuid():N}@test.local", ownerPassword = "Owner#2026x", outletType = type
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

        [Fact]
        public void All_ListsElevenTypes_OldSixFirst()
        {
            Assert.Equal(new[] { "restaurant", "cafe", "takeaway-counter", "cloud-kitchen", "bakery", "dairy", "sweet-shop", "ice-cream-parlour", "juice-bar", "tea-stall", "pan-shop" }, OutletTypes.Keys.ToArray());
        }

        [Fact]
        public void OldSixTypes_KeepTheirExactFeatures()
        {
            var restaurant = new[] { "tables", "kitchen-screen", "tokens", "reservations", "qr-ordering", "feedback", "loyalty", "stock", "recipes", "combos", "shifts", "credit-notes", "tips", "expenses" };
            var cafe = new[] { "tables", "kitchen-screen", "tokens", "qr-ordering", "feedback", "loyalty", "stock", "recipes", "combos", "shifts", "credit-notes", "tips", "expenses" };
            var takeawayCounter = new[] { "kitchen-screen", "tokens", "feedback", "loyalty", "stock", "recipes", "combos", "shifts", "credit-notes", "expenses" };
            var cloudKitchen = new[] { "kitchen-screen", "tokens", "stock", "recipes", "combos", "shifts", "credit-notes", "expenses" };
            var bakery = new[] { "kitchen-screen", "tokens", "feedback", "loyalty", "stock", "recipes", "combos", "sell-by-weight", "simple-counter", "shifts", "credit-notes", "expenses" };
            var dairy = new[] { "kitchen-screen", "tokens", "loyalty", "stock", "sell-by-weight", "simple-counter", "shifts", "credit-notes", "expenses" };

            Assert.Equal(restaurant, OutletTypes.Find("restaurant")!.Capabilities.ToArray());
            Assert.Equal(cafe, OutletTypes.Find("cafe")!.Capabilities.ToArray());
            Assert.Equal(takeawayCounter, OutletTypes.Find("takeaway-counter")!.Capabilities.ToArray());
            Assert.Equal(cloudKitchen, OutletTypes.Find("cloud-kitchen")!.Capabilities.ToArray());
            Assert.Equal(bakery, OutletTypes.Find("bakery")!.Capabilities.ToArray());
            Assert.Equal(dairy, OutletTypes.Find("dairy")!.Capabilities.ToArray());
        }

        [Fact]
        public void NewTypes_HaveExactFeatures()
        {
            var sweetShop = new[] { "kitchen-screen", "tokens", "feedback", "loyalty", "stock", "combos", "sell-by-weight", "simple-counter", "shifts", "credit-notes", "expenses" };
            var iceCreamParlour = new[] { "kitchen-screen", "tokens", "feedback", "loyalty", "stock", "combos", "simple-counter", "shifts", "credit-notes", "expenses" };
            var juiceBar = new[] { "kitchen-screen", "tokens", "feedback", "loyalty", "stock", "recipes", "combos", "shifts", "credit-notes", "expenses" };
            var teaStall = new[] { "kitchen-screen", "tokens", "stock", "simple-counter", "shifts", "expenses" };
            var panShop = new[] { "kitchen-screen", "tokens", "stock", "simple-counter", "shifts", "expenses" };

            Assert.Equal(sweetShop, OutletTypes.Find("sweet-shop")!.Capabilities.ToArray());
            Assert.Equal(iceCreamParlour, OutletTypes.Find("ice-cream-parlour")!.Capabilities.ToArray());
            Assert.Equal(juiceBar, OutletTypes.Find("juice-bar")!.Capabilities.ToArray());
            Assert.Equal(teaStall, OutletTypes.Find("tea-stall")!.Capabilities.ToArray());
            Assert.Equal(panShop, OutletTypes.Find("pan-shop")!.Capabilities.ToArray());

            foreach (var type in new[] { "sweet-shop", "ice-cream-parlour", "juice-bar", "tea-stall", "pan-shop" })
            {
                var capabilities = OutletTypes.Find(type)!.Capabilities.ToArray();
                Assert.Null(Capabilities.Validate(capabilities));
                Assert.DoesNotContain("tables", capabilities);
                Assert.DoesNotContain("reservations", capabilities);
                Assert.DoesNotContain("qr-ordering", capabilities);
            }
        }

        [Fact]
        public void NewTypes_HaveNamesAndDescriptions()
        {
            Assert.Equal("Sweet and farsan shop", OutletTypes.Find("sweet-shop")!.Name);
            Assert.Equal("Ice-cream parlour", OutletTypes.Find("ice-cream-parlour")!.Name);
            Assert.Equal("Juice bar", OutletTypes.Find("juice-bar")!.Name);
            Assert.Equal("Tea and coffee stall", OutletTypes.Find("tea-stall")!.Name);
            Assert.Equal("Pan shop", OutletTypes.Find("pan-shop")!.Name);

            foreach (var type in new[] { "sweet-shop", "ice-cream-parlour", "juice-bar", "tea-stall", "pan-shop" })
                Assert.False(string.IsNullOrWhiteSpace(OutletTypes.Find(type)!.Description));
        }

        [Theory]
        [InlineData("sweet-shop", false, false, true)]
        [InlineData("ice-cream-parlour", false, false, true)]
        [InlineData("juice-bar", false, false, false)]
        [InlineData("tea-stall", false, false, true)]
        [InlineData("pan-shop", false, false, true)]
        public void NewTypes_Preset(string type, bool dineIn, bool needsName, bool simpleCounter)
        {
            var start = new OutletSettings { MaxItemQuantity = 12, FirstToken = 5, DineInEnabled = true, SimpleCounter = !simpleCounter };
            var result = OutletTypes.ApplyPreset(type, start);
            Assert.Equal(dineIn, result.DineInEnabled);
            Assert.True(result.TakeawayEnabled);
            Assert.Equal(OrderType.Takeaway, result.DefaultOrderType);
            Assert.Equal(needsName, result.TakeawayNeedsName);
            Assert.True(result.KitchenScreenEnabled);
            Assert.Equal(simpleCounter, result.SimpleCounter);
            Assert.Equal(12, result.MaxItemQuantity);
            Assert.Equal(5, result.FirstToken);
        }

        [Theory]
        [InlineData("Sweet-shop")]
        [InlineData("sweet shop")]
        [InlineData("ice-cream")]
        [InlineData("tea")]
        [InlineData("pan")]
        [InlineData("juice-bar ")]
        public void BadKeys_AreUnknown(string key)
        {
            Assert.Null(OutletTypes.Find(key));
            Assert.False(OutletTypes.IsKnown(key));
        }

        [Fact]
        public void BadKeys_AreUnknown_Throws()
        {
            var unknown = Assert.Throws<ArgumentException>(() => OutletTypes.ApplyPreset("ice-cream", new OutletSettings()));
            Assert.Equal("Unknown outlet type: ice-cream", unknown.Message);
        }

        [Fact]
        public void DemoMenus_NewTypes_ExactItems()
        {
            Assert.Equal(new[] { "Kaju Katli", "Mohanthal", "Motichoor Ladoo", "Khaman", "Fafda", "Sev", "Samosa" }, DemoMenus.For("sweet-shop").Select(i => i.Name).ToArray());
            Assert.Equal(new[] { "Vanilla Cup", "Kesar Pista Cup", "Chocolate Cone", "Butterscotch Cone", "Hot Chocolate Fudge", "Rajbhog Family Pack" }, DemoMenus.For("ice-cream-parlour").Select(i => i.Name).ToArray());
            Assert.Equal(new[] { "Orange Juice", "Watermelon Juice", "Mosambi Juice", "Mango Shake", "Banana Shake", "Lemon Soda" }, DemoMenus.For("juice-bar").Select(i => i.Name).ToArray());
            Assert.Equal(new[] { "Cutting Chai", "Masala Chai", "Filter Coffee", "Cold Coffee", "Bun Maska", "Khari Biscuit" }, DemoMenus.For("tea-stall").Select(i => i.Name).ToArray());
            Assert.Equal(new[] { "Meetha Pan", "Chocolate Pan", "Fire Pan", "Mukhwas Pack", "Cold Drink", "Soda" }, DemoMenus.For("pan-shop").Select(i => i.Name).ToArray());

            foreach (var type in new[] { "sweet-shop", "ice-cream-parlour", "juice-bar", "tea-stall", "pan-shop" })
            {
                var items = DemoMenus.For(type);
                Assert.True(items.Count >= 5, type);
                Assert.All(items, i => Assert.True(i.Price > 0, i.Name));
                Assert.All(items, i => Assert.NotEqual("Gujarati Thali", i.Name));
                Assert.Equal(items.Count, items.Select(i => i.Name).Distinct().Count());
            }

            foreach (var item in DemoMenus.For("sweet-shop"))
                Assert.Equal(item.Name == "Samosa" ? "piece" : "kg", item.SellUnit);

            foreach (var type in new[] { "ice-cream-parlour", "juice-bar", "tea-stall", "pan-shop" })
                Assert.All(DemoMenus.For(type), i => Assert.Equal("piece", i.SellUnit));
        }

        [Fact]
        public async Task Platform_ListsTheNewTypes()
        {
            using var f = Build();
            var response = await As(f, "platform", "0").GetAsync("/api/platform/outlet-types");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            var types = (await Read(response)).GetProperty("types").EnumerateArray().ToList();
            Assert.Equal(OutletTypes.Keys.ToArray(), types.Select(t => t.GetProperty("key").GetString()!).ToArray());
            Assert.Equal("Pan shop", types.Single(t => t.GetProperty("key").GetString() == "pan-shop").GetProperty("name").GetString());

            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "admin", "1").GetAsync("/api/platform/outlet-types")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "manager", "1").GetAsync("/api/platform/outlet-types")).StatusCode);
        }

        [Fact]
        public async Task Create_SweetShop_GetsSimpleCounterAndItsName()
        {
            using var f = Build();
            var (tenantId, outletId) = await Create(f, "sweet-shop");
            var owner = As(f, "admin", tenantId.ToString(), outletId.ToString());

            var typeResponse = await owner.GetAsync("/api/admin/settings/outlet-type");
            Assert.Equal(HttpStatusCode.OK, typeResponse.StatusCode);
            var type = await Read(typeResponse);
            Assert.Equal("sweet-shop", type.GetProperty("outletType").GetString());
            Assert.Equal("Sweet and farsan shop", type.GetProperty("name").GetString());

            var settingsResponse = await owner.GetAsync("/api/admin/settings");
            Assert.Equal(HttpStatusCode.OK, settingsResponse.StatusCode);
            var settings = await Read(settingsResponse);
            Assert.True(settings.GetProperty("simpleCounter").GetBoolean());
            Assert.False(settings.GetProperty("dineInEnabled").GetBoolean());
        }

        [Fact]
        public async Task Create_JuiceBar_HasKitchenScreenAndNoSimpleCounter()
        {
            using var f = Build();
            var (tenantId, outletId) = await Create(f, "juice-bar");
            var owner = As(f, "admin", tenantId.ToString(), outletId.ToString());

            var settingsResponse = await owner.GetAsync("/api/admin/settings");
            Assert.Equal(HttpStatusCode.OK, settingsResponse.StatusCode);
            var settings = await Read(settingsResponse);
            Assert.False(settings.GetProperty("simpleCounter").GetBoolean());
            Assert.True(settings.GetProperty("kitchenScreenEnabled").GetBoolean());

            var capabilitiesResponse = await owner.GetAsync("/api/me/capabilities");
            Assert.Equal(HttpStatusCode.OK, capabilitiesResponse.StatusCode);
            var body = await capabilitiesResponse.Content.ReadAsStringAsync();
            Assert.Contains("\"kitchen-screen\"", body);
            Assert.DoesNotContain("\"tables\"", body);
        }

        [Fact]
        public async Task Create_UnknownType_Is400()
        {
            using var f = Build();
            var before = TenantCount(f);
            var response = await As(f, "platform", "0").PostAsync("/api/platform/tenants", NewBusiness("juice-shop"));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Equal("Choose a known outlet type.", (await Read(response)).GetProperty("errors").GetProperty("outlettype")[0].GetString());
            Assert.Equal(before, TenantCount(f));
        }

        [Fact]
        public async Task Create_ByOwner_Is403()
        {
            using var f = Build();
            var before = TenantCount(f);
            var response = await As(f, "admin", "1").PostAsync("/api/platform/tenants", NewBusiness("tea-stall"));
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            Assert.Equal(before, TenantCount(f));
        }

        [Fact]
        public async Task DemoData_SweetShop_OnlyOnce()
        {
            using var f = Build();
            var (tenantId, outletId) = await Create(f, "sweet-shop");
            var platform = As(f, "platform", "0");
            var filled = await platform.PostAsync($"/api/platform/tenants/{tenantId}/demo", Json(new { }));
            Assert.True(filled.IsSuccessStatusCode, await filled.Content.ReadAsStringAsync());
            Assert.Equal(DemoMenus.For("sweet-shop").Count, (await Read(filled)).GetProperty("items").GetInt32());

            var menuResponse = await As(f, "manager", tenantId.ToString(), outletId.ToString()).GetAsync("/api/menuitems");
            Assert.Equal(HttpStatusCode.OK, menuResponse.StatusCode);
            var menu = await menuResponse.Content.ReadAsStringAsync();
            Assert.Contains("Kaju Katli", menu);
            Assert.Contains("\"sellUnit\":\"kg\"", menu);
            Assert.DoesNotContain("Gujarati Thali", menu);

            var second = await platform.PostAsync($"/api/platform/tenants/{tenantId}/demo", Json(new { }));
            Assert.Equal(HttpStatusCode.Conflict, second.StatusCode);
        }
    }
}
