using System;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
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
using Xunit;

namespace RestaurantPOS.Tests
{
    public class SettingsTests : IClassFixture<WebApplicationFactory<Program>>
    {
        public SettingsTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private readonly WebApplicationFactory<Program> _factory;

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

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static async Task<int> AddMenuItem(WebApplicationFactory<Program> f, string name)
        {
            var admin = As(f, "admin");
            var category = await Read(await admin.PostAsync("/api/admin/menu/categories", Json(new { name = "Snacks " + Guid.NewGuid().ToString("N")[..6], sortOrder = 1 })));
            var created = await admin.PostAsync("/api/admin/menu/items", Json(new
            {
                name, price = 15m, categoryId = category.GetProperty("id").GetInt32(), description = (string?)null,
                isVeg = true, isAvailable = true, taxRate = 5m, sortOrder = 1
            }));
            return (await Read(created)).GetProperty("id").GetInt32();
        }

        private static object Settings(bool dineIn = true, bool takeaway = true, string defaultType = "DineIn", string zone = "Asia/Kolkata", int hour = 4,
            bool needsName = true, bool kitchen = true, bool? simple = null, int firstToken = 1) => new
        {
            timeZone = zone, businessDayStartHour = hour, dineInEnabled = dineIn, takeawayEnabled = takeaway, defaultOrderType = defaultType,
            takeawayNeedsName = needsName, maxItemQuantity = 50, firstToken, kitchenScreenEnabled = kitchen, simpleCounter = simple
        };

        [Fact]
        public async Task Defaults_AndAnyStaffCanReadThem()
        {
            using var f = Build();
            var s = await Read(await As(f, "admin").GetAsync("/api/admin/settings"));
            Assert.Equal("Asia/Kolkata", s.GetProperty("timeZone").GetString());
            Assert.Equal(4, s.GetProperty("businessDayStartHour").GetInt32());
            Assert.True(s.GetProperty("dineInEnabled").GetBoolean());
            Assert.True(s.GetProperty("takeawayEnabled").GetBoolean());
            Assert.Equal("DineIn", s.GetProperty("defaultOrderType").GetString());
            Assert.Equal(99, s.GetProperty("maxItemQuantity").GetInt32());

            var pos = await As(f, "cashier").GetAsync("/api/store/settings");
            Assert.Equal(HttpStatusCode.OK, pos.StatusCode);
        }

        [Fact]
        public async Task Save_ChecksTheRules()
        {
            using var f = Build();
            var admin = As(f, "admin");

            var none = await admin.PutAsync("/api/admin/settings", Json(Settings(dineIn: false, takeaway: false)));
            var zone = await admin.PutAsync("/api/admin/settings", Json(Settings(zone: "Mars/Base")));
            var hour = await admin.PutAsync("/api/admin/settings", Json(Settings(hour: 24)));
            var defaultOff = await admin.PutAsync("/api/admin/settings", Json(Settings(dineIn: false, defaultType: "DineIn")));
            var ok = await admin.PutAsync("/api/admin/settings", Json(Settings()));

            Assert.Equal(HttpStatusCode.BadRequest, none.StatusCode);
            Assert.Contains("ordertypes", await none.Content.ReadAsStringAsync());
            Assert.Equal(HttpStatusCode.BadRequest, zone.StatusCode);
            Assert.Contains("timezone", await zone.Content.ReadAsStringAsync());
            Assert.Equal(HttpStatusCode.BadRequest, hour.StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, defaultOff.StatusCode);
            Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
            Assert.Equal(50, (await Read(ok)).GetProperty("maxItemQuantity").GetInt32());
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "manager").PutAsync("/api/admin/settings", Json(Settings()))).StatusCode);
        }

        // C9c: the quick setup is gone for the owner (the platform sets the outlet type); the same settings saved by hand still work.
        [Fact]
        public async Task TakeawayCounterSettings_TurnOffDineIn_AndOrdersFollowThem()
        {
            using var f = Build();
            var item = await AddMenuItem(f, "Vada Pav");

            var saved = await As(f, "admin").PutAsync("/api/admin/settings", Json(Settings(dineIn: false, defaultType: "Takeaway", needsName: false)));
            Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
            var s = await Read(saved);
            Assert.False(s.GetProperty("dineInEnabled").GetBoolean());
            Assert.Equal("Takeaway", s.GetProperty("defaultOrderType").GetString());
            Assert.False(s.GetProperty("takeawayNeedsName").GetBoolean());

            var cashier = As(f, "cashier");
            var takeaway = await cashier.PostAsync("/api/orders", Json(new { items = new[] { new { menuItemId = item, quantity = 1 } } }));
            var dineIn = await cashier.PostAsync("/api/orders", Json(new { orderType = "DineIn", table = 1, items = new[] { new { menuItemId = item, quantity = 1 } } }));
            Assert.Equal(HttpStatusCode.OK, takeaway.StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, dineIn.StatusCode);
            Assert.Contains("turned off", await dineIn.Content.ReadAsStringAsync());
        }

        [Fact]
        public async Task Preset_IsRefused_AndChangesNothing()
        {
            using var f = Build();
            var admin = As(f, "admin");
            foreach (var preset in new[] { "takeaway-counter", "dairy", "night-club" })
            {
                var res = await admin.PostAsync("/api/admin/settings/preset", Json(new { preset }));
                Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
                Assert.Equal("The outlet type is set by your provider. Ask them to change it.", (await Read(res)).GetProperty("message").GetString());
            }
            var s = await Read(await admin.GetAsync("/api/admin/settings"));
            Assert.True(s.GetProperty("dineInEnabled").GetBoolean());
            Assert.False(s.GetProperty("simpleCounter").GetBoolean());
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "manager").PostAsync("/api/admin/settings/preset", Json(new { preset = "cafe" }))).StatusCode);
        }

        [Fact]
        public async Task KitchenScreenAndSimpleCounter_AreRefused_OperationalSettingsStillSave()
        {
            using var f = Build();
            var admin = As(f, "admin");

            var kitchen = await admin.PutAsync("/api/admin/settings", Json(Settings(kitchen: false, firstToken: 101)));
            Assert.Equal(HttpStatusCode.Forbidden, kitchen.StatusCode);
            Assert.Equal("The kitchen screen is set by your provider. Ask them to change it.", (await Read(kitchen)).GetProperty("message").GetString());

            var simple = await admin.PutAsync("/api/admin/settings", Json(Settings(simple: true, firstToken: 101)));
            Assert.Equal(HttpStatusCode.Forbidden, simple.StatusCode);
            Assert.Equal("Simple counter is set by your provider. Ask them to change it.", (await Read(simple)).GetProperty("message").GetString());

            // Nothing of a refused save is kept.
            var unchanged = await Read(await admin.GetAsync("/api/admin/settings"));
            Assert.True(unchanged.GetProperty("kitchenScreenEnabled").GetBoolean());
            Assert.False(unchanged.GetProperty("simpleCounter").GetBoolean());
            Assert.Equal(1, unchanged.GetProperty("firstToken").GetInt32());

            // The stored values sent back (or no simpleCounter at all) save the operational settings.
            var ok = await admin.PutAsync("/api/admin/settings", Json(Settings(zone: "Asia/Dubai", hour: 5, simple: false, firstToken: 101)));
            Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
            var saved = await Read(ok);
            Assert.Equal("Asia/Dubai", saved.GetProperty("timeZone").GetString());
            Assert.Equal(5, saved.GetProperty("businessDayStartHour").GetInt32());
            Assert.Equal(101, saved.GetProperty("firstToken").GetInt32());
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync("/api/admin/settings", Json(Settings(firstToken: 7)))).StatusCode);

            // A wrong value is still a 400 when the controlled switches are untouched.
            Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsync("/api/admin/settings", Json(Settings(hour: 24)))).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").PutAsync("/api/admin/settings", Json(Settings(kitchen: false)))).StatusCode);
        }

        [Fact]
        public async Task OutletType_ShowsWhatThePlatformSet_ForTheOwnBusinessOnly()
        {
            using var f = Build();
            var admin = As(f, "admin");

            var none = await Read(await admin.GetAsync("/api/admin/settings/outlet-type"));
            Assert.Equal("custom", none.GetProperty("outletType").GetString());
            Assert.Equal("Custom", none.GetProperty("name").GetString());

            SetOutletType(f, 1, "bakery");
            var bakery = await Read(await admin.GetAsync("/api/admin/settings/outlet-type"));
            Assert.Equal("bakery", bakery.GetProperty("outletType").GetString());
            Assert.Equal("Bakery", bakery.GetProperty("name").GetString());

            SetOutletType(f, 1, "night-club");
            Assert.Equal("custom", (await Read(await admin.GetAsync("/api/admin/settings/outlet-type"))).GetProperty("outletType").GetString());

            SetOutletType(f, 1, "dairy");
            var other = await As(f, "admin", tenant: "2").GetAsync("/api/admin/settings/outlet-type");
            if (other.StatusCode == HttpStatusCode.OK) Assert.NotEqual("dairy", (await Read(other)).GetProperty("outletType").GetString());
            else Assert.Contains(other.StatusCode, new[] { HttpStatusCode.NotFound, HttpStatusCode.Forbidden, HttpStatusCode.Unauthorized });

            foreach (var role in new[] { "manager", "cashier", "waiter", "kitchen" })
                Assert.Equal(HttpStatusCode.Forbidden, (await As(f, role).GetAsync("/api/admin/settings/outlet-type")).StatusCode);
        }

        private static void SetOutletType(WebApplicationFactory<Program> f, int tenantId, string? type)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.Tenants.IgnoreQueryFilters().Single(t => t.Id == tenantId).OutletType = type;
            db.SaveChanges();
        }
    }
}
