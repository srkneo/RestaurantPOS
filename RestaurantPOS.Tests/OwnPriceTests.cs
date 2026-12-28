using System;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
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
    // OWNPRICE1 (owner, 26 Dec 2026): the platform owner gives one business its own price for a month, 3 months or a year,
    // lower or higher than the normal one. Nobody else is touched, and an empty field means the normal price again.
    public class OwnPriceTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string PlatformEmail = "owner@pos.local";
        private const string PlatformPassword = "Platform#2026x";
        private const string OwnerPassword = "Owner#2026xy";
        private readonly WebApplicationFactory<Program> _factory;

        public OwnPriceTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private WebApplicationFactory<Program> Build(string launchPlaces)
        {
            var name = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(b =>
            {
                b.UseSetting("Platform:Email", PlatformEmail);
                b.UseSetting("Platform:Password", PlatformPassword);
                b.UseSetting("LaunchOffer:Places", launchPlaces);
                b.ConfigureServices(s =>
                {
                    s.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    s.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    s.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(name));
                });
            });
        }

        private static async Task<JsonElement> Ok(HttpResponseMessage answer)
        {
            var text = await answer.Content.ReadAsStringAsync();
            Assert.True(answer.IsSuccessStatusCode, $"{(int)answer.StatusCode} {text}");
            return JsonDocument.Parse(text.Length == 0 ? "null" : text).RootElement.Clone();
        }

        private static async Task<HttpClient> SignedIn(WebApplicationFactory<Program> f, string email, string password)
        {
            var client = f.CreateClient();
            await Ok(await client.PostAsJsonAsync("/api/auth/login", new { email, password }));
            return client;
        }

        private static async Task<(HttpClient Owner, int Id)> Shop(WebApplicationFactory<Program> f, HttpClient platform, string name, string phone)
        {
            var email = $"{name.ToLowerInvariant()}@shop.test";
            await Ok(await f.CreateClient().PostAsJsonAsync("/api/signup", new { restaurantName = name, ownerName = "Kiran", ownerEmail = email, ownerPhone = phone, ownerPassword = OwnerPassword }));
            var id = (await Ok(await platform.GetAsync("/api/platform/tenants"))).EnumerateArray().Single(t => t.GetProperty("name").GetString() == name).GetProperty("id").GetInt32();
            return (await SignedIn(f, email, OwnerPassword), id);
        }

        private static async Task<HttpClient> Platform(WebApplicationFactory<Program> f)
        {
            var platform = await SignedIn(f, PlatformEmail, PlatformPassword);
            await Ok(await platform.PutAsJsonAsync("/api/platform/payment-settings", new { upiId = "vyom@okaxis", upiName = "Vyom Solutions", defaultGraceDays = 10 }));
            return platform;
        }

        private static Task<HttpResponseMessage> SetPrices(HttpClient platform, int id, decimal? monthly, decimal? quarterly, decimal? yearly) =>
            platform.PutAsJsonAsync($"/api/platform/tenants/{id}/subscription", new
            {
                plan = "trial", paidUntil = Subscription.Today().AddDays(5), autoSuspend = true, priceMonthly = monthly, priceQuarterly = quarterly, priceYearly = yearly
            });

        private static (decimal Monthly, decimal? Quarterly, decimal Yearly, bool Own) Prices(JsonElement sub) =>
            (sub.GetProperty("monthly").GetDecimal(), sub.GetProperty("quarterly").ValueKind == JsonValueKind.Null ? null : sub.GetProperty("quarterly").GetDecimal(),
                sub.GetProperty("yearly").GetDecimal(), sub.GetProperty("ownPrice").GetBoolean());

        [Theory]
        [InlineData("0")] // normal prices
        [InlineData("10")] // with the launch offer of Rs 300: the agreed price goes first, also a higher one
        public async Task One_business_pays_its_own_price_and_the_others_the_normal_one(string launchPlaces)
        {
            using var f = Build(launchPlaces);
            var platform = await Platform(f);
            var (first, id) = await Shop(f, platform, "Kesar", "98250 12345");
            var (second, _) = await Shop(f, platform, "Amrut", "98250 12346");
            var normal = Prices(await Ok(await second.GetAsync("/api/subscription")));
            Assert.Equal((null, false), (normal.Quarterly, normal.Own));

            var saved = await Ok(await SetPrices(platform, id, 650, 1100, 4200));
            Assert.Equal(1100m, saved.GetProperty("priceQuarterly").GetDecimal());
            Assert.Equal((650m, 1100m, 4200m, true), Prices(await Ok(await first.GetAsync("/api/subscription"))));
            Assert.Equal(normal, Prices(await Ok(await second.GetAsync("/api/subscription"))));
            var row = (await Ok(await platform.GetAsync("/api/platform/tenants"))).EnumerateArray().Single(t => t.GetProperty("id").GetInt32() == id);
            Assert.Equal(650m, row.GetProperty("priceMonthly").GetDecimal());

            // The QR code and the link ask for exactly this money.
            foreach (var (plan, price) in new[] { ("monthly", 650m), ("quarterly", 1100m), ("yearly", 4200m) })
            {
                var link = await Ok(await first.GetAsync($"/api/subscription/pay-link?plan={plan}"));
                Assert.Equal((price, $"AIO{id} {plan}"), (link.GetProperty("amount").GetDecimal(), link.GetProperty("note").GetString()));
                Assert.Contains($"am={price:0}.00", link.GetProperty("link").GetString());
                Assert.Equal(HttpStatusCode.OK, (await first.GetAsync($"/api/subscription/pay-qr.svg?plan={plan}")).StatusCode);
            }

            // Only one price of its own: the rest is normal again, and 3 months are gone.
            await Ok(await SetPrices(platform, id, null, null, 4000));
            Assert.Equal((normal.Monthly, null, 4000m, true), Prices(await Ok(await first.GetAsync("/api/subscription"))));
            await Ok(await SetPrices(platform, id, null, null, null));
            Assert.Equal(normal, Prices(await Ok(await first.GetAsync("/api/subscription"))));
        }

        [Fact]
        public async Task Three_months_are_paid_and_taken_back()
        {
            using var f = Build("0");
            var platform = await Platform(f);
            var (owner, id) = await Shop(f, platform, "Kesar", "98250 12345");
            var until = Subscription.Today().AddDays(5);
            await Ok(await SetPrices(platform, id, null, 1200, null));

            var claim = await Ok(await owner.PostAsJsonAsync("/api/subscription/claim", new { plan = "quarterly" }));
            Assert.Equal((1200m, until.AddDays(1).AddMonths(3).AddDays(-1).ToString("yyyy-MM-dd")), (claim.GetProperty("amount").GetDecimal(), claim.GetProperty("paidUntil").GetString()));
            var payment = (await Ok(await platform.GetAsync($"/api/platform/tenants/{id}/payments"))).EnumerateArray().Single();
            Assert.Equal(("quarterly", "claimed"), (payment.GetProperty("plan").GetString(), payment.GetProperty("status").GetString()));

            // The price of a payment that was made does not change with a new price.
            await Ok(await SetPrices(platform, id, null, 1500, null));
            Assert.Equal(1200m, (await Ok(await platform.GetAsync($"/api/platform/tenants/{id}/payments"))).EnumerateArray().Single().GetProperty("amount").GetDecimal());
            var back = await Ok(await platform.PostAsync($"/api/platform/tenants/{id}/payments/{payment.GetProperty("id").GetInt32()}/reject", null));
            Assert.Equal(until.ToString("yyyy-MM-dd"), back.GetProperty("paidUntil").GetString());

            // Recorded by hand: the own price when no amount is typed.
            var recorded = await Ok(await platform.PostAsJsonAsync($"/api/platform/tenants/{id}/payments", new { plan = "quarterly" }));
            Assert.Equal("quarterly", recorded.GetProperty("plan").GetString());
            Assert.Equal(1500m, (await Ok(await platform.GetAsync($"/api/platform/tenants/{id}/payments"))).EnumerateArray().First().GetProperty("amount").GetDecimal());
        }

        // TRIALEXT1: the platform owner gives one business a longer trial, also after it has ended; its year of the launch offer starts later.
        [Fact]
        public async Task A_trial_can_be_made_longer_for_one_business()
        {
            using var f = Build("10");
            var platform = await Platform(f);
            var (owner, id) = await Shop(f, platform, "Kesar", "98250 12345");
            var (other, _) = await Shop(f, platform, "Amrut", "98250 12346");
            Task<HttpResponseMessage> Set(string plan, DateOnly until) => platform.PutAsJsonAsync($"/api/platform/tenants/{id}/subscription", new { plan, paidUntil = until, autoSuspend = true });
            async Task<(string State, string Until, string Offer, decimal Yearly)> Seen(HttpClient who)
            {
                var s = await Ok(await who.GetAsync("/api/subscription"));
                return (s.GetProperty("state").GetString()!, s.GetProperty("paidUntil").GetString()!, s.GetProperty("launchOfferUntil").GetString()!, s.GetProperty("yearly").GetDecimal());
            }
            static string Day(DateOnly d) => d.ToString("yyyy-MM-dd");
            var today = Subscription.Today();
            var before = await Seen(other);

            await Ok(await Set("trial", today.AddDays(-20)));
            Assert.Equal("suspended", (await Seen(owner)).State);
            var end = today.AddDays(15);
            await Ok(await Set("trial", end));
            Assert.Equal(("trial", Day(end), Day(end.AddYears(1)), 3600m), await Seen(owner));
            Assert.Equal(before, await Seen(other));

            // A date typed for a business that pays does not touch its offer.
            await Ok(await Set("monthly", end.AddMonths(1)));
            Assert.Equal(Day(end.AddYears(1)), (await Seen(owner)).Offer);
            Assert.Equal(HttpStatusCode.Forbidden, (await owner.PutAsJsonAsync($"/api/platform/tenants/{id}/subscription", new { plan = "trial", paidUntil = end.AddYears(5) })).StatusCode);
        }

        [Fact]
        public async Task Wrong_prices_and_wrong_people_are_refused()
        {
            using var f = Build("0");
            var platform = await Platform(f);
            var (owner, id) = await Shop(f, platform, "Kesar", "98250 12345");

            // 3 months without a price for it.
            Assert.Equal(HttpStatusCode.BadRequest, (await owner.GetAsync("/api/subscription/pay-link?plan=quarterly")).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsJsonAsync("/api/subscription/claim", new { plan = "quarterly" })).StatusCode);

            foreach (var wrong in new[] { 0m, -5m, 299.5m, 1_000_001m })
            {
                var answer = await SetPrices(platform, id, wrong, null, null);
                Assert.Equal(HttpStatusCode.BadRequest, answer.StatusCode);
                Assert.Contains("priceMonthly", await answer.Content.ReadAsStringAsync());
            }
            Assert.Equal((500m, null, 5000m, false), Prices(await Ok(await owner.GetAsync("/api/subscription"))));

            Assert.Equal(HttpStatusCode.Forbidden, (await SetPrices(owner, id, 1, 1, 1)).StatusCode);
            Assert.Equal(HttpStatusCode.Unauthorized, (await SetPrices(f.CreateClient(), id, 1, 1, 1)).StatusCode);
        }
    }
}
