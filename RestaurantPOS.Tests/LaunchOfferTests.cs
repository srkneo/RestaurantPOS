using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // LCH1a: the first N self-signups that start paying (SIGN1b) get Rs 300 a month for one year after the trial; the price shows on the
    // subscription page, the UPI link and the claim; it never goes above the normal price; Mahesh sees who has it.
    public class LaunchOfferTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string PlatformEmail = "owner@pos.local";
        private const string PlatformPassword = "Platform#2026x";
        private const string OwnerPassword = "Owner#2026xy";
        private readonly WebApplicationFactory<Program> _factory;

        public LaunchOfferTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private sealed class QuietSender : IOtpSender
        {
            public bool Ready { get; set; } = false;
            public List<string> Sent { get; } = new();
            public Task<bool> SendAsync(string text, CancellationToken ct = default)
            {
                lock (Sent) Sent.Add(text);
                return Task.FromResult(true);
            }
        }

        private WebApplicationFactory<Program> Build(params (string Key, string Value)[] settings)
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder =>
            {
                builder.UseSetting("Platform:Email", PlatformEmail);
                builder.UseSetting("Platform:Password", PlatformPassword);
                builder.UseSetting("RateLimits:LoginPerMinute", "200");
                foreach (var (key, value) in settings) builder.UseSetting(key, value);
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                    services.RemoveAll(typeof(IOtpSender));
                    services.AddSingleton<IOtpSender>(new QuietSender());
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

        // Self-signup; returns the signup answer and the new owner signed in.
        private static async Task<(JsonElement Answer, HttpClient Owner, string Name)> SignupAsync(WebApplicationFactory<Program> f)
        {
            var key = Guid.NewGuid().ToString("N")[..8];
            var name = "Lch Cafe " + key;
            var email = $"owner-{key}@lch1a.local";
            var signup = await f.CreateClient().PostAsync("/api/signup", Json(new { restaurantName = name, ownerName = "Kiran Patel", ownerEmail = email, ownerPhone = "9" + Random.Shared.Next(100000000, 999999999).ToString(System.Globalization.CultureInfo.InvariantCulture), ownerPassword = OwnerPassword }));
            Assert.Equal(HttpStatusCode.OK, signup.StatusCode);
            return (await Read(signup), await SignedIn(f, email, OwnerPassword), name);
        }

        private static async Task<int> IdOfAsync(HttpClient platform, string name) =>
            (await Read(await platform.GetAsync("/api/platform/tenants"))).EnumerateArray()
                .Single(t => t.GetProperty("name").GetString() == name).GetProperty("id").GetInt32();

        private static async Task SetUpiAsync(HttpClient platform) =>
            Assert.Equal(HttpStatusCode.OK, (await platform.PutAsync("/api/platform/payment-settings",
                Json(new { upiId = "vyom@okaxis", upiName = "Vyom Solutions", defaultGraceDays = 10 }))).StatusCode);

        private static async Task SetPaidUntilAsync(HttpClient platform, int id, DateOnly day) =>
            Assert.Equal(HttpStatusCode.OK, (await platform.PutAsync($"/api/platform/tenants/{id}/subscription",
                Json(new { plan = "monthly", paidUntil = day.ToString("yyyy-MM-dd") }))).StatusCode);

        private static DateOnly DayOf(JsonElement e, string property) => DateOnly.Parse(e.GetProperty(property).GetString()!);

        private static async Task<JsonElement> LaunchOfAsync(WebApplicationFactory<Program> f) =>
            (await Read(await f.CreateClient().GetAsync("/api/signup/plans"))).GetProperty("launch");

        private static async Task ClaimAsync(HttpClient owner) =>
            Assert.Equal(HttpStatusCode.OK, (await owner.PostAsync("/api/subscription/claim", Json(new { plan = "monthly" }))).StatusCode);

        // SIGN1b: signups take no place; only a payment does.
        [Fact]
        public async Task Signups_that_never_pay_take_no_place_and_all_see_the_offer()
        {
            using var f = Build(("LaunchOffer:Places", "2"));
            var launch = await LaunchOfAsync(f);
            Assert.Equal(300m, launch.GetProperty("monthly").GetDecimal());
            Assert.Equal(3600m, launch.GetProperty("yearly").GetDecimal());
            for (var i = 0; i < 3; i++)
            {
                var (answer, owner, _) = await SignupAsync(f);
                Assert.Equal(DayOf(answer, "trialUntil").AddYears(1), DayOf(answer, "launchOfferUntil"));
                var sub = await Read(await owner.GetAsync("/api/subscription"));
                Assert.Equal(300m, sub.GetProperty("monthly").GetDecimal());
                Assert.False(sub.GetProperty("launchOfferKept").GetBoolean());
                Assert.Equal(2, (await LaunchOfAsync(f)).GetProperty("left").GetInt32());
            }

            var platform = await SignedIn(f, PlatformEmail, PlatformPassword);
            var status = await Read(await platform.GetAsync("/api/platform/launch-offer"));
            Assert.Equal(0, status.GetProperty("taken").GetInt32());
            Assert.Equal(2, status.GetProperty("left").GetInt32());
            Assert.Equal(3, status.GetProperty("businesses").GetArrayLength());
            Assert.All(status.GetProperty("businesses").EnumerateArray(), b => Assert.False(b.GetProperty("paid").GetBoolean()));
        }

        [Fact]
        public async Task The_last_place_paid_closes_the_offer_for_those_who_have_not_paid()
        {
            using var f = Build(("LaunchOffer:Places", "2"));
            var platform = await SignedIn(f, PlatformEmail, PlatformPassword);
            await SetUpiAsync(platform);
            var (_, first, firstName) = await SignupAsync(f);
            var (_, second, secondName) = await SignupAsync(f);
            var (_, third, _) = await SignupAsync(f);

            // One pays by UPI claim: one place left, nobody loses anything.
            await ClaimAsync(first);
            Assert.Equal(1, (await LaunchOfAsync(f)).GetProperty("left").GetInt32());
            Assert.Equal(300m, (await Read(await third.GetAsync("/api/subscription"))).GetProperty("monthly").GetDecimal());

            // The platform owner records the second payment by hand: every place is taken.
            var secondId = await IdOfAsync(platform, secondName);
            Assert.Equal(HttpStatusCode.OK, (await platform.PostAsync($"/api/platform/tenants/{secondId}/payments", Json(new { plan = "monthly" }))).StatusCode);
            Assert.Equal(JsonValueKind.Null, (await LaunchOfAsync(f)).ValueKind);
            foreach (var owner in new[] { first, second })
            {
                var kept = await Read(await owner.GetAsync("/api/subscription"));
                Assert.Equal(300m, kept.GetProperty("monthly").GetDecimal());
                Assert.True(kept.GetProperty("launchOfferKept").GetBoolean());
            }

            // The third had the offer but did not pay: the normal price now. So does a new signup.
            var lost = await Read(await third.GetAsync("/api/subscription"));
            Assert.Equal(500m, lost.GetProperty("monthly").GetDecimal());
            Assert.Equal(5000m, lost.GetProperty("yearly").GetDecimal());
            Assert.Equal(JsonValueKind.Null, lost.GetProperty("launchOfferUntil").ValueKind);
            var (late, lateOwner, _) = await SignupAsync(f);
            Assert.Equal(JsonValueKind.Null, late.GetProperty("launchOfferUntil").ValueKind);

            // Mahesh sees who has it; a business owner may not.
            var status = await Read(await platform.GetAsync("/api/platform/launch-offer"));
            Assert.Equal(2, status.GetProperty("taken").GetInt32());
            Assert.Equal(0, status.GetProperty("left").GetInt32());
            Assert.Equal(new[] { firstName, secondName }, status.GetProperty("businesses").EnumerateArray().Select(b => b.GetProperty("name").GetString()!).ToArray());
            Assert.All(status.GetProperty("businesses").EnumerateArray(), b => Assert.True(b.GetProperty("paid").GetBoolean() && b.GetProperty("running").GetBoolean()));
            Assert.Equal(HttpStatusCode.Forbidden, (await lateOwner.GetAsync("/api/platform/launch-offer")).StatusCode);
            Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().GetAsync("/api/platform/launch-offer")).StatusCode);
        }

        [Fact]
        public async Task A_rejected_payment_frees_its_place()
        {
            using var f = Build(("LaunchOffer:Places", "1"));
            var platform = await SignedIn(f, PlatformEmail, PlatformPassword);
            await SetUpiAsync(platform);
            var (_, owner, name) = await SignupAsync(f);
            await ClaimAsync(owner);
            Assert.Equal(JsonValueKind.Null, (await LaunchOfAsync(f)).ValueKind);

            var id = await IdOfAsync(platform, name);
            var payment = (await Read(await platform.GetAsync($"/api/platform/tenants/{id}/payments"))).EnumerateArray().First().GetProperty("id").GetInt32();
            Assert.Equal(HttpStatusCode.OK, (await platform.PostAsync($"/api/platform/tenants/{id}/payments/{payment}/reject", null)).StatusCode);
            Assert.Equal(1, (await LaunchOfAsync(f)).GetProperty("left").GetInt32());
            Assert.False((await Read(await owner.GetAsync("/api/subscription"))).GetProperty("launchOfferKept").GetBoolean());
            var (next, _, _) = await SignupAsync(f);
            Assert.NotEqual(JsonValueKind.Null, next.GetProperty("launchOfferUntil").ValueKind);
        }

        [Fact]
        public async Task Offer_price_is_on_the_subscription_the_upi_link_and_the_claim()
        {
            using var f = Build();
            var platform = await SignedIn(f, PlatformEmail, PlatformPassword);
            await SetUpiAsync(platform);
            var (answer, owner, name) = await SignupAsync(f);
            var until = DayOf(answer, "launchOfferUntil");

            var sub = await Read(await owner.GetAsync("/api/subscription"));
            Assert.Equal(300m, sub.GetProperty("monthly").GetDecimal());
            Assert.Equal(3600m, sub.GetProperty("yearly").GetDecimal());
            Assert.Equal(500m, sub.GetProperty("regularMonthly").GetDecimal());
            Assert.Equal(5000m, sub.GetProperty("regularYearly").GetDecimal());
            Assert.Equal(until, DayOf(sub, "launchOfferUntil"));

            var link = await Read(await owner.GetAsync("/api/subscription/pay-link?plan=monthly"));
            Assert.Equal(300m, link.GetProperty("amount").GetDecimal());
            Assert.Contains("am=300", link.GetProperty("link").GetString());
            Assert.Equal(3600m, (await Read(await owner.GetAsync("/api/subscription/pay-link?plan=yearly"))).GetProperty("amount").GetDecimal());

            // The amount in the body is ignored; the offer price is used.
            var claim = await Read(await owner.PostAsync("/api/subscription/claim", Json(new { plan = "monthly", amount = 1 })));
            Assert.Equal(300m, claim.GetProperty("amount").GetDecimal());

            // A month later in the offer: monthly still 300, but a year would run past the offer, so yearly is the normal price.
            var id = await IdOfAsync(platform, name);
            await SetPaidUntilAsync(platform, id, until.AddMonths(-6));
            sub = await Read(await owner.GetAsync("/api/subscription"));
            Assert.Equal(300m, sub.GetProperty("monthly").GetDecimal());
            Assert.Equal(5000m, sub.GetProperty("yearly").GetDecimal());

            // Paid up to the offer's last day: the next month is the normal price.
            await SetPaidUntilAsync(platform, id, until);
            sub = await Read(await owner.GetAsync("/api/subscription"));
            Assert.Equal(500m, sub.GetProperty("monthly").GetDecimal());
            Assert.Equal(500m, (await Read(await owner.GetAsync("/api/subscription/pay-link?plan=monthly"))).GetProperty("amount").GetDecimal());
        }

        [Fact]
        public async Task Offer_never_raises_a_price_and_can_be_closed()
        {
            using (var high = Build(("Pricing:Launch:Monthly", "600")))
            {
                var (_, owner, _) = await SignupAsync(high);
                var sub = await Read(await owner.GetAsync("/api/subscription"));
                Assert.Equal(500m, sub.GetProperty("monthly").GetDecimal());
                Assert.Equal(5000m, sub.GetProperty("yearly").GetDecimal());
            }

            using var closed = Build(("LaunchOffer:Places", "0"));
            Assert.Equal(JsonValueKind.Null, (await Read(await closed.CreateClient().GetAsync("/api/signup/plans"))).GetProperty("launch").ValueKind);
            var (answer, closedOwner, _) = await SignupAsync(closed);
            Assert.Equal(JsonValueKind.Null, answer.GetProperty("launchOfferUntil").ValueKind);
            Assert.Equal(500m, (await Read(await closedOwner.GetAsync("/api/subscription"))).GetProperty("monthly").GetDecimal());
        }

        [Fact]
        public async Task Businesses_made_by_the_platform_owner_do_not_get_the_offer()
        {
            using var f = Build();
            var platform = await SignedIn(f, PlatformEmail, PlatformPassword);
            var key = Guid.NewGuid().ToString("N")[..8];
            var created = await platform.PostAsync("/api/platform/tenants", Json(new { restaurantName = "Lch Made " + key, outletName = "Main", ownerName = "Asha", ownerEmail = $"made-{key}@lch1a.local", ownerPassword = OwnerPassword }));
            Assert.True(created.IsSuccessStatusCode, await created.Content.ReadAsStringAsync());
            var status = await Read(await platform.GetAsync("/api/platform/launch-offer"));
            Assert.Equal(0, status.GetProperty("taken").GetInt32());
            Assert.Equal(10, status.GetProperty("left").GetInt32());
            Assert.Empty(status.GetProperty("businesses").EnumerateArray());
        }
    }
}
