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
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // RTL06 (Mahesh, 15 Dec 2026): the grocery store or supermarket outlet type. It turns on grocery billing, leaves the
    // restaurant parts off and pays the full price (Rs 500 a month or Rs 5,000 a year). No outlet type turns on pay later
    // or advance orders: the owner switches those on.
    public class RetailOutletTypeTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string OwnerPassword = "Owner#2026xy";
        private readonly WebApplicationFactory<Program> _factory;

        public RetailOutletTypeTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private WebApplicationFactory<Program> Build()
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
            }));
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant, string outlet = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            client.DefaultRequestHeaders.Add("X-Test-Outlet", outlet);
            return client;
        }

        private static async Task<JsonElement> Read(HttpResponseMessage response, HttpStatusCode expected = HttpStatusCode.OK)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.StatusCode == expected, $"expected {(int)expected}, got {(int)response.StatusCode}: {body}");
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.Clone();
        }

        [Fact]
        public void Grocery_turns_on_grocery_billing_and_leaves_the_restaurant_parts_off()
        {
            var grocery = OutletTypes.Find("grocery")!;
            Assert.Equal("Grocery store or supermarket", grocery.Name);
            Assert.Equal(new[] { "simple-counter", "shifts", "expenses", "retail" }, grocery.Capabilities.ToArray());
            Assert.Equal("grocery", OutletTypes.Keys.Last());

            var s = OutletTypes.ApplyPreset("grocery", new OutletSettings { DineInEnabled = true, KitchenScreenEnabled = true, MaxItemQuantity = 9 });
            Assert.False(s.DineInEnabled);
            Assert.True(s.TakeawayEnabled);
            Assert.True(s.SimpleCounter);
            Assert.False(s.KitchenScreenEnabled);
            Assert.False(s.TakeawayNeedsName);
            Assert.Equal(9, s.MaxItemQuantity);
        }

        [Fact]
        public void No_outlet_type_turns_on_pay_later_or_advance_orders()
        {
            foreach (var t in OutletTypes.All)
            {
                Assert.DoesNotContain(Capabilities.Due, t.Capabilities);
                Assert.DoesNotContain(Capabilities.AdvanceOrders, t.Capabilities);
                var s = OutletTypes.ApplyPreset(t.Key, new OutletSettings());
                Assert.False(s.DueEnabled, t.Key);
                Assert.False(s.AdvanceOrdersEnabled, t.Key);
            }
        }

        [Fact]
        public void Grocery_pays_the_full_price_and_small_shops_stay_on_the_shop_price()
        {
            var config = new ConfigurationBuilder().Build();
            Assert.Equal(SubscriptionPricing.Full, SubscriptionPricing.TierOf(new Tenant { OutletType = "grocery" }));
            Assert.Equal(500m, SubscriptionPricing.Price(config, SubscriptionPricing.Full, "monthly"));
            Assert.Equal(5000m, SubscriptionPricing.Price(config, SubscriptionPricing.Full, "yearly"));
            Assert.Equal(SubscriptionPricing.Shop, SubscriptionPricing.TierOf(new Tenant { OutletType = "dairy" }));
            Assert.Equal(300m, SubscriptionPricing.Price(config, SubscriptionPricing.Shop, "monthly"));
            // The platform owner can still set a grocery shop to the shop price by hand.
            Assert.Equal(SubscriptionPricing.Shop, SubscriptionPricing.TierOf(new Tenant { OutletType = "grocery", PriceTier = SubscriptionPricing.Shop }));
        }

        [Fact]
        public async Task A_grocery_business_added_by_the_platform_bills_groceries_and_sees_the_full_price()
        {
            using var f = Build();
            var body = new Dictionary<string, object>
            {
                ["restaurantName"] = "Patel Supermarket",
                ["outletName"] = "Station Road",
                ["ownerName"] = "Kiran Patel",
                ["ownerEmail"] = $"{Guid.NewGuid():N}@rtl06.local",
                ["ownerPassword"] = OwnerPassword,
                ["outletType"] = "grocery"
            };
            var created = await Read(await As(f, "platform", "0").PostAsync("/api/platform/tenants",
                new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json")), HttpStatusCode.Created);
            Assert.Equal("grocery", created.GetProperty("outletType").GetString());
            var tenantId = created.GetProperty("id").GetInt32();

            int outletId;
            OutletSettings settings;
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var outlet = db.Outlets.IgnoreQueryFilters().Single(o => o.TenantId == tenantId);
                outletId = outlet.Id;
                settings = outlet.GetSettings();
            }
            Assert.True(settings.SimpleCounter);
            Assert.False(settings.DueEnabled);
            Assert.False(settings.AdvanceOrdersEnabled);

            var owner = As(f, "admin", tenantId.ToString(), outletId.ToString());
            var caps = (await Read(await owner.GetAsync("/api/me/capabilities"))).GetProperty("capabilities").EnumerateArray().Select(c => c.GetString()).ToList();
            Assert.Contains("retail", caps);
            Assert.DoesNotContain("tables", caps);
            Assert.DoesNotContain("kitchen-screen", caps);
            Assert.DoesNotContain("due", caps);
            Assert.DoesNotContain("advance-orders", caps);

            await Read(await owner.PostAsync("/api/retail/products", new StringContent(
                JsonSerializer.Serialize(new { name = "Tata Salt 1 kg", gstRate = 0m, mrp = 28m, sellingPrice = 27m, unit = "pack" }), Encoding.UTF8, "application/json")),
                HttpStatusCode.Created);
            Assert.Single((await Read(await owner.GetAsync("/api/retail/products"))).EnumerateArray());
            Assert.Equal(HttpStatusCode.Forbidden, (await owner.GetAsync("/api/dues/settings")).StatusCode);

            var subscription = await Read(await owner.GetAsync("/api/subscription"));
            Assert.Equal("full", subscription.GetProperty("tier").GetString());
            Assert.Equal(500m, subscription.GetProperty("regularMonthly").GetDecimal());
            Assert.Equal(5000m, subscription.GetProperty("regularYearly").GetDecimal());
        }
    }
}
