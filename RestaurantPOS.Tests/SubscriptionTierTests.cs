using System;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // SUB1a: two price tiers (full restaurant / shops), grace days per business with a platform default of 10,
    // "never stop automatically", and the platform owner's subscription settings.
    public class SubscriptionTierTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string PlatformEmail = "owner@pos.local";
        private const string PlatformPassword = "Platform#2026x";
        private const string OwnerPassword = "Owner#2026xy";
        private readonly WebApplicationFactory<Program> _factory;

        public SubscriptionTierTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private WebApplicationFactory<Program> Build()
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder =>
            {
                builder.UseSetting("Platform:Email", PlatformEmail);
                builder.UseSetting("Platform:Password", PlatformPassword);
                builder.UseSetting("LaunchOffer:Places", "0"); // LCH1a: these tests check normal prices; LaunchOfferTests checks the offer
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                });
            });
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static async Task<HttpClient> SignedIn(WebApplicationFactory<Program> f, string email, string password)
        {
            var client = f.CreateClient();
            Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/auth/login", Json(new { email, password }))).StatusCode);
            return client;
        }

        private static object Signup(string email, string phone = "98250 12345") => new
        {
            restaurantName = "Patel Cafe", ownerName = "Kiran Patel", ownerEmail = email, ownerPhone = phone, ownerPassword = OwnerPassword
        };

        private static async Task<(HttpClient Owner, HttpClient Platform, int Id)> SignupAsync(WebApplicationFactory<Program> f, string email)
        {
            var anon = f.CreateClient();
            Assert.Equal(HttpStatusCode.OK, (await anon.PostAsync("/api/signup", Json(Signup(email)))).StatusCode);
            var owner = await SignedIn(f, email, OwnerPassword);
            var platform = await SignedIn(f, PlatformEmail, PlatformPassword);
            var id = (await Read(await platform.GetAsync("/api/platform/tenants"))).EnumerateArray()
                .Single(t => t.GetProperty("name").GetString() == "Patel Cafe").GetProperty("id").GetInt32();
            return (owner, platform, id);
        }

        private static async Task WithDbAsync(WebApplicationFactory<Program> f, Func<AppDbContext, Task> work)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await work(db);
            await db.SaveChangesAsync();
        }

        private static Tenant Paid(int daysAgo, int? grace = null, bool autoSuspend = true) => new()
        {
            Name = "T", Plan = "monthly", PaidUntil = Subscription.Today().AddDays(-daysAgo), GraceDays = grace, AutoSuspend = autoSuspend
        };

        [Fact]
        public void Tier_comes_from_the_outlet_type_unless_set_by_hand()
        {
            Assert.Equal("full", SubscriptionPricing.TierOf(new Tenant { OutletType = "restaurant" }));
            Assert.Equal("full", SubscriptionPricing.TierOf(new Tenant { OutletType = "cafe" }));
            Assert.Equal("full", SubscriptionPricing.TierOf(new Tenant { OutletType = "cloud-kitchen" }));
            Assert.Equal("full", SubscriptionPricing.TierOf(new Tenant { OutletType = null }));
            Assert.Equal("shop", SubscriptionPricing.TierOf(new Tenant { OutletType = "bakery" }));
            Assert.Equal("shop", SubscriptionPricing.TierOf(new Tenant { OutletType = "takeaway-counter" }));
            Assert.Equal("shop", SubscriptionPricing.TierOf(new Tenant { OutletType = "some-type-added-later" }));
            Assert.Equal("shop", SubscriptionPricing.TierOf(new Tenant { OutletType = "restaurant", PriceTier = "shop" }));
            Assert.Equal("full", SubscriptionPricing.TierOf(new Tenant { OutletType = "bakery", PriceTier = "full" }));
        }

        [Fact]
        public void Prices_have_code_defaults_and_can_be_changed_in_settings()
        {
            var empty = new ConfigurationBuilder().Build();
            Assert.Equal(500m, SubscriptionPricing.Price(empty, "full", "monthly"));
            Assert.Equal(5000m, SubscriptionPricing.Price(empty, "full", "yearly"));
            Assert.Equal(300m, SubscriptionPricing.Price(empty, "shop", "monthly"));   // PRICE1 (on purpose): was 200
            Assert.Equal(3000m, SubscriptionPricing.Price(empty, "shop", "yearly"));   // PRICE1 (on purpose): was 2000
            var set = new ConfigurationBuilder().AddInMemoryCollection(new System.Collections.Generic.Dictionary<string, string?>
            {
                ["Pricing:Shop:Monthly"] = "250", ["Pricing:Full:Yearly"] = "-1", ["Pricing:Monthly"] = "999"
            }).Build();
            Assert.Equal(250m, SubscriptionPricing.Price(set, "shop", "monthly"));
            Assert.Equal(5000m, SubscriptionPricing.Price(set, "full", "yearly"));   // a negative price is ignored
            Assert.Equal(500m, SubscriptionPricing.Price(set, "full", "monthly"));   // the old one-price setting is no longer read
        }

        [Fact]
        public void State_uses_ten_default_grace_days_business_grace_days_and_never_stop()
        {
            Assert.Equal("active", Subscription.StateOf(Paid(0), 10));
            Assert.Equal("overdue", Subscription.StateOf(Paid(10), 10));
            Assert.Equal("suspended", Subscription.StateOf(Paid(11), 10));
            Assert.Equal("overdue", Subscription.StateOf(Paid(3, grace: 3), 10));
            Assert.Equal("suspended", Subscription.StateOf(Paid(4, grace: 3), 10));
            Assert.Equal("suspended", Subscription.StateOf(Paid(1, grace: 0), 10));
            Assert.Equal("overdue", Subscription.StateOf(Paid(100, autoSuspend: false), 10));
            Assert.Equal("none", Subscription.StateOf(new Tenant { Name = "Free" }, 10));
            Assert.Equal(Subscription.Today().AddDays(-10 + 11), Subscription.StopsOn(Paid(10), 10));
            Assert.Equal(Subscription.Today().AddDays(-2 + 4), Subscription.StopsOn(Paid(2, grace: 3), 10));
            Assert.Null(Subscription.StopsOn(Paid(5, autoSuspend: false), 10));
            Assert.Null(Subscription.StopsOn(new Tenant { Name = "Free" }, 10));
        }

        [Fact]
        public async Task Plans_endpoint_lists_both_tiers()
        {
            using var f = Build();
            var plans = await Read(await f.CreateClient().GetAsync("/api/signup/plans"));
            var tiers = plans.GetProperty("tiers").EnumerateArray().ToList();
            Assert.Equal(new[] { "full", "shop" }, tiers.Select(t => t.GetProperty("key").GetString()).ToArray());
            Assert.Equal(500m, tiers[0].GetProperty("monthly").GetDecimal());
            Assert.Equal(5000m, tiers[0].GetProperty("yearly").GetDecimal());
            Assert.Equal(300m, tiers[1].GetProperty("monthly").GetDecimal());
            Assert.Equal(3000m, tiers[1].GetProperty("yearly").GetDecimal());
            Assert.Equal(30, plans.GetProperty("trialDays").GetInt32());
        }

        [Fact]
        public async Task A_bakery_sees_and_pays_the_shop_price()
        {
            using var f = Build();
            var (owner, platform, id) = await SignupAsync(f, "bakery-" + Guid.NewGuid().ToString("N")[..8] + "@shop.local");
            await WithDbAsync(f, async db => (await db.Tenants.IgnoreQueryFilters().SingleAsync(t => t.Id == id)).OutletType = "bakery");

            var sub = await Read(await owner.GetAsync("/api/subscription"));
            Assert.Equal("shop", sub.GetProperty("tier").GetString());
            Assert.Equal(300m, sub.GetProperty("monthly").GetDecimal());
            Assert.Equal(3000m, sub.GetProperty("yearly").GetDecimal());
            Assert.Equal(10, sub.GetProperty("graceDays").GetInt32());
            var trialUntil = Subscription.Today().AddDays(30);
            Assert.Equal(trialUntil.AddDays(11).ToString("yyyy-MM-dd"), sub.GetProperty("stopsOn").GetString());

            var paid = await platform.PostAsync($"/api/platform/tenants/{id}/payments", Json(new { plan = "yearly" }));
            Assert.Equal(HttpStatusCode.OK, paid.StatusCode);
            var history = await Read(await platform.GetAsync($"/api/platform/tenants/{id}/payments"));
            Assert.Equal(3000m, history[0].GetProperty("amount").GetDecimal());
        }

        [Fact]
        public async Task Platform_default_grace_days_decide_when_orders_stop()
        {
            using var f = Build();
            var (owner, platform, id) = await SignupAsync(f, "grace-" + Guid.NewGuid().ToString("N")[..8] + "@shop.local");
            var today = Subscription.Today();
            var set = Json(new { plan = "monthly", paidUntil = today.AddDays(-3).ToString("yyyy-MM-dd") });
            Assert.Equal(HttpStatusCode.OK, (await platform.PutAsync($"/api/platform/tenants/{id}/subscription", set)).StatusCode);
            Assert.NotEqual((HttpStatusCode)402, (await owner.PostAsync("/api/orders", Json(new { orderType = "Takeaway", items = Array.Empty<object>() }))).StatusCode);

            await WithDbAsync(f, async db =>
            {
                var row = await db.SupportSettings.FirstOrDefaultAsync(x => x.Id == 1);
                if (row == null) db.SupportSettings.Add(new SupportSetting { Id = 1, CompanyName = "Vyom", ProductName = "AllInOne POS", UpdatedAt = DateTime.UtcNow, DefaultGraceDays = 2 });
                else row.DefaultGraceDays = 2;
            });
            // Saving the subscription again clears the one-minute cache of the order gate.
            Assert.Equal(HttpStatusCode.OK, (await platform.PutAsync($"/api/platform/tenants/{id}/subscription",
                Json(new { plan = "monthly", paidUntil = today.AddDays(-3).ToString("yyyy-MM-dd") }))).StatusCode);
            var blocked = await owner.PostAsync("/api/orders", Json(new { orderType = "Takeaway", items = Array.Empty<object>() }));
            Assert.Equal((HttpStatusCode)402, blocked.StatusCode);
            var sub = await Read(await owner.GetAsync("/api/subscription"));
            Assert.Equal("suspended", sub.GetProperty("state").GetString());
            Assert.Equal(2, sub.GetProperty("graceDays").GetInt32());
        }

        [Fact]
        public async Task Platform_sets_grace_days_never_stop_and_price_tier()
        {
            using var f = Build();
            var (owner, platform, id) = await SignupAsync(f, "set-" + Guid.NewGuid().ToString("N")[..8] + "@shop.local");
            var paidUntil = Subscription.Today().AddDays(-5).ToString("yyyy-MM-dd");
            var url = $"/api/platform/tenants/{id}/subscription";

            var tooMany = await platform.PutAsync(url, Json(new { plan = "monthly", paidUntil, graceDays = 61 }));
            Assert.Equal(HttpStatusCode.BadRequest, tooMany.StatusCode);
            Assert.Contains("Grace days must be from 0 to 60.", await tooMany.Content.ReadAsStringAsync());
            Assert.Equal(HttpStatusCode.BadRequest, (await platform.PutAsync(url, Json(new { plan = "monthly", paidUntil, graceDays = -1 }))).StatusCode);
            var badTier = await platform.PutAsync(url, Json(new { plan = "monthly", paidUntil, priceTier = "gold" }));
            Assert.Equal(HttpStatusCode.BadRequest, badTier.StatusCode);
            Assert.Contains("Choose full, shop or leave it empty.", await badTier.Content.ReadAsStringAsync());
            Assert.Equal(HttpStatusCode.Forbidden, (await owner.PutAsync(url, Json(new { plan = "monthly", paidUntil, graceDays = 60 }))).StatusCode);

            var three = await Read(await platform.PutAsync(url, Json(new { plan = "monthly", paidUntil, graceDays = 3, autoSuspend = true, priceTier = "shop" })));
            Assert.Equal("suspended", three.GetProperty("state").GetString());
            Assert.Equal(3, three.GetProperty("graceDays").GetInt32());
            Assert.Equal("shop", three.GetProperty("tier").GetString());
            Assert.Equal(300m, (await Read(await owner.GetAsync("/api/subscription"))).GetProperty("monthly").GetDecimal());
            Assert.Equal((HttpStatusCode)402, (await owner.PostAsync("/api/orders", Json(new { orderType = "Takeaway", items = Array.Empty<object>() }))).StatusCode);

            var never = await Read(await platform.PutAsync(url, Json(new { plan = "monthly", paidUntil, graceDays = 3, autoSuspend = false, priceTier = (string?)null })));
            Assert.Equal("overdue", never.GetProperty("state").GetString());
            Assert.Equal(JsonValueKind.Null, never.GetProperty("stopsOn").ValueKind);
            Assert.Equal("full", never.GetProperty("tier").GetString());
            Assert.NotEqual((HttpStatusCode)402, (await owner.PostAsync("/api/orders", Json(new { orderType = "Takeaway", items = Array.Empty<object>() }))).StatusCode);
            var sub = await Read(await owner.GetAsync("/api/subscription"));
            Assert.Equal(JsonValueKind.Null, sub.GetProperty("stopsOn").ValueKind);
            Assert.Equal(500m, sub.GetProperty("monthly").GetDecimal());

            var row = (await Read(await platform.GetAsync("/api/platform/tenants"))).EnumerateArray()
                .Single(t => t.GetProperty("id").GetInt32() == id);
            Assert.Equal(3, row.GetProperty("graceDays").GetInt32());
            Assert.False(row.GetProperty("autoSuspend").GetBoolean());
            Assert.Equal("full", row.GetProperty("tier").GetString());
            Assert.Equal(JsonValueKind.Null, row.GetProperty("priceTier").ValueKind);

            // Another business is not touched by these settings.
            Assert.Equal("none", (await Read(await platform.GetAsync("/api/platform/tenants"))).EnumerateArray()
                .Single(t => t.GetProperty("id").GetInt32() == 1).GetProperty("state").GetString());
        }
    }
}
