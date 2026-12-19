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
    // LCH1a: the first N self-signups get Rs 300 a month for one year after the trial; the price shows on the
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

        [Fact]
        public async Task Only_the_first_places_get_the_offer_and_the_signup_page_counts_down()
        {
            using var f = Build(("LaunchOffer:Places", "2"));
            var anon = f.CreateClient();
            var plans = await Read(await anon.GetAsync("/api/signup/plans"));
            Assert.Equal(2, plans.GetProperty("launch").GetProperty("left").GetInt32());
            Assert.Equal(300m, plans.GetProperty("launch").GetProperty("monthly").GetDecimal());
            Assert.Equal(3600m, plans.GetProperty("launch").GetProperty("yearly").GetDecimal());

            var (first, _, firstName) = await SignupAsync(f);
            Assert.Equal(DayOf(first, "trialUntil").AddYears(1), DayOf(first, "launchOfferUntil"));
            Assert.Equal(1, (await Read(await anon.GetAsync("/api/signup/plans"))).GetProperty("launch").GetProperty("left").GetInt32());

            var (second, _, secondName) = await SignupAsync(f);
            Assert.NotEqual(JsonValueKind.Null, second.GetProperty("launchOfferUntil").ValueKind);
            Assert.Equal(JsonValueKind.Null, (await Read(await anon.GetAsync("/api/signup/plans"))).GetProperty("launch").ValueKind);

            // Every place is taken: the third gets the normal price.
            var (third, thirdOwner, _) = await SignupAsync(f);
            Assert.Equal(JsonValueKind.Null, third.GetProperty("launchOfferUntil").ValueKind);
            var sub = await Read(await thirdOwner.GetAsync("/api/subscription"));
            Assert.Equal(500m, sub.GetProperty("monthly").GetDecimal());
            Assert.Equal(JsonValueKind.Null, sub.GetProperty("launchOfferUntil").ValueKind);

            // Mahesh sees places taken and who has the offer; a business owner may not.
            var platform = await SignedIn(f, PlatformEmail, PlatformPassword);
            var status = await Read(await platform.GetAsync("/api/platform/launch-offer"));
            Assert.Equal(2, status.GetProperty("places").GetInt32());
            Assert.Equal(2, status.GetProperty("taken").GetInt32());
            Assert.Equal(0, status.GetProperty("left").GetInt32());
            var names = status.GetProperty("businesses").EnumerateArray().Select(b => b.GetProperty("name").GetString()).ToList();
            Assert.Equal(new[] { firstName, secondName }, names);
            Assert.All(status.GetProperty("businesses").EnumerateArray(), b => Assert.True(b.GetProperty("running").GetBoolean()));
            Assert.Equal(HttpStatusCode.Forbidden, (await thirdOwner.GetAsync("/api/platform/launch-offer")).StatusCode);
            Assert.Equal(HttpStatusCode.Unauthorized, (await anon.GetAsync("/api/platform/launch-offer")).StatusCode);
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
