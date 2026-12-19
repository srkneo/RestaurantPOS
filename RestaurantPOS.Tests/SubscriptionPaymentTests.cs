using System;
using System.Collections.Generic;
using System.Threading;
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
    // SUB1b: the business pays by UPI QR and taps "I have paid" (claim); the date moves at once and the platform owner
    // gets a Telegram; the platform owner confirms or rejects; claims count as confirmed after 7 days.
    public class SubscriptionPaymentTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string PlatformEmail = "owner@pos.local";
        private const string PlatformPassword = "Platform#2026x";
        private const string OwnerPassword = "Owner#2026xy";
        private readonly WebApplicationFactory<Program> _factory;

        public SubscriptionPaymentTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private sealed class FakeSender : IOtpSender
        {
            public bool Ready { get; set; } = false;
            public bool Throw { get; set; }
            public List<string> Sent { get; } = new();
            public Task<bool> SendAsync(string text, CancellationToken ct = default)
            {
                if (Throw) throw new InvalidOperationException("Telegram is down");
                Sent.Add(text);
                return Task.FromResult(true);
            }
        }

        private WebApplicationFactory<Program> Build(FakeSender? sender = null)
        {
            var dbName = Guid.NewGuid().ToString();
            var fake = sender ?? new FakeSender();
            return _factory.WithWebHostBuilder(builder =>
            {
                builder.UseSetting("Platform:Email", PlatformEmail);
                builder.UseSetting("Platform:Password", PlatformPassword);
                builder.UseSetting("LaunchOffer:Places", "0"); // LCH1a: these tests check normal prices; LaunchOfferTests checks the offer
                builder.UseSetting("RateLimits:LoginPerMinute", "200");
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                    services.RemoveAll(typeof(IOtpSender));
                    services.AddSingleton<IOtpSender>(fake);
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

        private static HttpContent NewOrder() => Json(new { orderType = "Takeaway", items = Array.Empty<object>() });

        // A new business by self-signup (30-day trial), signed in as its owner. Names are unique per call.
        private static async Task<(HttpClient Owner, int Id, string Name)> BusinessAsync(WebApplicationFactory<Program> f, HttpClient platform)
        {
            var key = Guid.NewGuid().ToString("N")[..8];
            var name = "Sub1b Cafe " + key;
            var email = $"owner-{key}@sub1b.local";
            var anon = f.CreateClient();
            var signup = await anon.PostAsync("/api/signup", Json(new { restaurantName = name, ownerName = "Kiran Patel", ownerEmail = email, ownerPhone = "9" + Random.Shared.Next(100000000, 999999999).ToString(System.Globalization.CultureInfo.InvariantCulture), ownerPassword = OwnerPassword }));
            Assert.Equal(HttpStatusCode.OK, signup.StatusCode);
            var owner = await SignedIn(f, email, OwnerPassword);
            var id = (await Read(await platform.GetAsync("/api/platform/tenants"))).EnumerateArray()
                .Single(t => t.GetProperty("name").GetString() == name).GetProperty("id").GetInt32();
            return (owner, id, name);
        }

        private static async Task SetUpiAsync(HttpClient platform) =>
            Assert.Equal(HttpStatusCode.OK, (await platform.PutAsync("/api/platform/payment-settings",
                Json(new { upiId = "vyom@okaxis", upiName = "Vyom Solutions", defaultGraceDays = 10 }))).StatusCode);

        private static async Task SetPaidUntilAsync(HttpClient platform, int id, int days) =>
            Assert.Equal(HttpStatusCode.OK, (await platform.PutAsync($"/api/platform/tenants/{id}/subscription",
                Json(new { plan = "monthly", paidUntil = Subscription.Today().AddDays(days).ToString("yyyy-MM-dd") }))).StatusCode);

        private static async Task<JsonElement> PaymentsAsync(HttpClient platform, int id) =>
            await Read(await platform.GetAsync($"/api/platform/tenants/{id}/payments"));

        private static string Day(DateOnly d) => d.ToString("yyyy-MM-dd");

        [Fact]
        public async Task Claim_moves_the_date_at_once_by_the_tier_price()
        {
            using var f = Build();
            var platform = await SignedIn(f, PlatformEmail, PlatformPassword);
            await SetUpiAsync(platform);
            var today = Subscription.Today();

            // Active business: from the day after the paid-up date, one month; the amount in the body is ignored.
            var (active, activeId, _) = await BusinessAsync(f, platform);
            await SetPaidUntilAsync(platform, activeId, 5);
            var claim = await active.PostAsync("/api/subscription/claim", Json(new { plan = "monthly", amount = 1 }));
            Assert.Equal(HttpStatusCode.OK, claim.StatusCode);
            var body = await Read(claim);
            Assert.Equal(500m, body.GetProperty("amount").GetDecimal());
            Assert.Equal(Day(today.AddDays(6).AddMonths(1).AddDays(-1)), body.GetProperty("paidUntil").GetString());
            var payment = (await PaymentsAsync(platform, activeId))[0];
            Assert.Equal("claimed", payment.GetProperty("status").GetString());
            Assert.Equal(500m, payment.GetProperty("amount").GetDecimal());
            Assert.Equal($"AIO{activeId} monthly", payment.GetProperty("reference").GetString());
            Assert.NotEqual(JsonValueKind.Null, payment.GetProperty("claimedAt").ValueKind);
            var sub = await Read(await active.GetAsync("/api/subscription"));
            Assert.True(sub.GetProperty("upiReady").GetBoolean());
            Assert.Equal("Vyom Solutions", sub.GetProperty("upiName").GetString());
            Assert.Equal(500m, sub.GetProperty("pendingClaim").GetProperty("amount").GetDecimal());
            Assert.Equal("monthly", sub.GetProperty("pendingClaim").GetProperty("plan").GetString());

            // Suspended business (paid until 20 days ago): from today.
            var (late, lateId, _) = await BusinessAsync(f, platform);
            await SetPaidUntilAsync(platform, lateId, -20);
            var lateClaim = await Read(await late.PostAsync("/api/subscription/claim", Json(new { plan = "monthly" })));
            Assert.Equal(Day(today.AddMonths(1).AddDays(-1)), lateClaim.GetProperty("paidUntil").GetString());

            // Yearly adds a year.
            var (yearly, yearlyId, _) = await BusinessAsync(f, platform);
            await SetPaidUntilAsync(platform, yearlyId, 0);
            var yearClaim = await Read(await yearly.PostAsync("/api/subscription/claim", Json(new { plan = "yearly" })));
            Assert.Equal(5000m, yearClaim.GetProperty("amount").GetDecimal());
            Assert.Equal(Day(today.AddDays(1).AddYears(1).AddDays(-1)), yearClaim.GetProperty("paidUntil").GetString());
        }

        [Fact]
        public async Task Claim_refuses_wrong_plans_missing_upi_a_pending_claim_staff_and_free_use()
        {
            using var f = Build();
            var platform = await SignedIn(f, PlatformEmail, PlatformPassword);
            var (owner, id, _) = await BusinessAsync(f, platform);

            var notSetUp = await owner.PostAsync("/api/subscription/claim", Json(new { plan = "monthly" }));
            Assert.Equal(HttpStatusCode.Conflict, notSetUp.StatusCode);
            Assert.Contains("payments-not-set-up", await notSetUp.Content.ReadAsStringAsync());
            Assert.Equal(HttpStatusCode.Conflict, (await owner.GetAsync("/api/subscription/pay-link?plan=monthly")).StatusCode);
            Assert.False((await Read(await owner.GetAsync("/api/subscription"))).GetProperty("upiReady").GetBoolean());

            await SetUpiAsync(platform);
            var trial = await owner.PostAsync("/api/subscription/claim", Json(new { plan = "trial" }));
            Assert.Equal(HttpStatusCode.BadRequest, trial.StatusCode);
            Assert.Contains("Choose monthly or yearly.", await trial.Content.ReadAsStringAsync());
            Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsync("/api/subscription/claim", Json(new { plan = "weekly" }))).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await owner.GetAsync("/api/subscription/pay-link?plan=trial")).StatusCode);

            Assert.Equal(HttpStatusCode.OK, (await owner.PostAsync("/api/subscription/claim", Json(new { plan = "monthly" }))).StatusCode);
            var again = await owner.PostAsync("/api/subscription/claim", Json(new { plan = "monthly" }));
            Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);
            Assert.Contains("Your last payment is still being checked.", await again.Content.ReadAsStringAsync());
            Assert.Single((await PaymentsAsync(platform, id)).EnumerateArray());

            // Staff below manager: refused.
            var staff = await owner.PostAsync("/api/staff", Json(new { email = $"cashier-{id}@sub1b.local", displayName = "Ravi", role = "cashier", password = "Staff#2026x", isDevice = false }));
            Assert.Equal(HttpStatusCode.Created, staff.StatusCode);
            var cashier = f.CreateClient();
            Assert.Equal(HttpStatusCode.OK, (await cashier.PostAsync("/api/auth/login", Json(new { email = $"cashier-{id}@sub1b.local", password = "Staff#2026x" }))).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await cashier.PostAsync("/api/subscription/claim", Json(new { plan = "monthly" }))).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await cashier.GetAsync("/api/subscription/pay-qr.svg?plan=monthly")).StatusCode);

            // A business with no subscription (free use) has nothing to pay.
            var (free, freeId, _) = await BusinessAsync(f, platform);
            Assert.Equal(HttpStatusCode.OK, (await platform.PutAsync($"/api/platform/tenants/{freeId}/subscription", Json(new { plan = (string?)null, paidUntil = (string?)null }))).StatusCode);
            var none = await free.PostAsync("/api/subscription/claim", Json(new { plan = "monthly" }));
            Assert.Equal(HttpStatusCode.BadRequest, none.StatusCode);
            Assert.Contains("no-subscription", await none.Content.ReadAsStringAsync());
            Assert.Empty((await PaymentsAsync(platform, freeId)).EnumerateArray());
        }

        [Fact]
        public async Task Telegram_tells_the_platform_owner_and_a_failing_bot_never_fails_the_claim()
        {
            var sender = new FakeSender();
            using var f = Build(sender);
            var platform = await SignedIn(f, PlatformEmail, PlatformPassword);
            await SetUpiAsync(platform);
            var (owner, id, name) = await BusinessAsync(f, platform);
            Assert.Equal(HttpStatusCode.OK, (await owner.PostAsync("/api/subscription/claim", Json(new { plan = "monthly" }))).StatusCode);
            // The signup message is sent in the background, so look only at the payment message.
            var text = Assert.Single(sender.Sent.ToList(), m => m.Contains("says it paid"));
            Assert.Contains(name, text);
            Assert.Contains($"(#{id})", text);
            Assert.Contains("₹500", text);
            Assert.Contains("Monthly", text);
            Assert.Contains($"AIO{id}", text);

            sender.Throw = true;
            var (second, secondId, _) = await BusinessAsync(f, platform);
            var before = Subscription.Today().AddDays(30);
            var claim = await second.PostAsync("/api/subscription/claim", Json(new { plan = "monthly" }));
            Assert.Equal(HttpStatusCode.OK, claim.StatusCode);
            Assert.Equal(Day(before.AddDays(1).AddMonths(1).AddDays(-1)), (await Read(await second.GetAsync("/api/subscription"))).GetProperty("paidUntil").GetString());
            Assert.Single((await PaymentsAsync(platform, secondId)).EnumerateArray());
        }

        [Fact]
        public async Task A_suspended_business_can_pay_and_take_orders_again()
        {
            using var f = Build();
            var platform = await SignedIn(f, PlatformEmail, PlatformPassword);
            await SetUpiAsync(platform);
            var (owner, id, _) = await BusinessAsync(f, platform);
            await SetPaidUntilAsync(platform, id, -20);
            Assert.Equal((HttpStatusCode)402, (await owner.PostAsync("/api/orders", NewOrder())).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await owner.PostAsync("/api/subscription/claim", Json(new { plan = "monthly" }))).StatusCode);
            Assert.NotEqual((HttpStatusCode)402, (await owner.PostAsync("/api/orders", NewOrder())).StatusCode);
            Assert.Equal("active", (await Read(await owner.GetAsync("/api/subscription"))).GetProperty("state").GetString());
        }

        [Fact]
        public async Task Platform_confirms_or_rejects_only_claimed_payments_newest_first()
        {
            using var f = Build();
            var platform = await SignedIn(f, PlatformEmail, PlatformPassword);
            await SetUpiAsync(platform);
            var (owner, id, _) = await BusinessAsync(f, platform);
            await SetPaidUntilAsync(platform, id, -20);
            var oldDate = Day(Subscription.Today().AddDays(-20));

            Assert.Equal(HttpStatusCode.OK, (await owner.PostAsync("/api/subscription/claim", Json(new { plan = "monthly" }))).StatusCode);
            var claimId = (await PaymentsAsync(platform, id))[0].GetProperty("id").GetInt32();
            Assert.Equal(HttpStatusCode.Forbidden, (await owner.PostAsync($"/api/platform/tenants/{id}/payments/{claimId}/reject", Json(new { }))).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await platform.PostAsync($"/api/platform/tenants/1/payments/{claimId}/reject", Json(new { }))).StatusCode);

            var reject = await platform.PostAsync($"/api/platform/tenants/{id}/payments/{claimId}/reject", Json(new { }));
            Assert.Equal(HttpStatusCode.OK, reject.StatusCode);
            Assert.Equal(oldDate, (await Read(reject)).GetProperty("paidUntil").GetString());
            var sub = await Read(await owner.GetAsync("/api/subscription"));
            Assert.Equal(oldDate, sub.GetProperty("paidUntil").GetString());
            Assert.Equal("suspended", sub.GetProperty("state").GetString());
            Assert.Equal(JsonValueKind.Null, sub.GetProperty("pendingClaim").ValueKind);
            Assert.Equal("rejected", (await PaymentsAsync(platform, id))[0].GetProperty("status").GetString());
            Assert.Equal((HttpStatusCode)402, (await owner.PostAsync("/api/orders", NewOrder())).StatusCode);
            var confirmRejected = await platform.PostAsync($"/api/platform/tenants/{id}/payments/{claimId}/confirm", Json(new { }));
            Assert.Equal(HttpStatusCode.Conflict, confirmRejected.StatusCode);
            Assert.Contains("Only a claimed payment can be confirmed.", await confirmRejected.Content.ReadAsStringAsync());

            // A payment recorded by hand is confirmed and cannot be rejected.
            Assert.Equal(HttpStatusCode.OK, (await platform.PostAsync($"/api/platform/tenants/{id}/payments", Json(new { plan = "monthly", reference = "UPI 1" }))).StatusCode);
            var recordedId = (await PaymentsAsync(platform, id))[0].GetProperty("id").GetInt32();
            Assert.Equal("confirmed", (await PaymentsAsync(platform, id))[0].GetProperty("status").GetString());
            Assert.Equal(HttpStatusCode.Conflict, (await platform.PostAsync($"/api/platform/tenants/{id}/payments/{recordedId}/reject", Json(new { }))).StatusCode);

            // An older claim cannot be rejected while a newer payment exists.
            var (second, secondId, _) = await BusinessAsync(f, platform);
            Assert.Equal(HttpStatusCode.OK, (await second.PostAsync("/api/subscription/claim", Json(new { plan = "monthly" }))).StatusCode);
            var olderClaim = (await PaymentsAsync(platform, secondId))[0].GetProperty("id").GetInt32();
            Assert.Equal(HttpStatusCode.OK, (await platform.PostAsync($"/api/platform/tenants/{secondId}/payments", Json(new { plan = "monthly" }))).StatusCode);
            var older = await platform.PostAsync($"/api/platform/tenants/{secondId}/payments/{olderClaim}/reject", Json(new { }));
            Assert.Equal(HttpStatusCode.Conflict, older.StatusCode);
            Assert.Contains("Reject the newer payment first.", await older.Content.ReadAsStringAsync());

            // Confirm a claimed payment.
            var confirm = await platform.PostAsync($"/api/platform/tenants/{secondId}/payments/{olderClaim}/confirm", Json(new { }));
            Assert.Equal(HttpStatusCode.OK, confirm.StatusCode);
            var row = (await PaymentsAsync(platform, secondId)).EnumerateArray().Single(p => p.GetProperty("id").GetInt32() == olderClaim);
            Assert.Equal("confirmed", row.GetProperty("status").GetString());
            Assert.NotEqual(JsonValueKind.Null, row.GetProperty("decidedAt").ValueKind);
        }

        [Fact]
        public async Task Claims_older_than_seven_days_count_as_confirmed()
        {
            using var f = Build();
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var now = DateTime.UtcNow;
            var today = Subscription.Today();
            db.TenantPayments.Add(new TenantPayment { TenantId = 1, Plan = "monthly", Amount = 500, Reference = "old", PeriodFrom = today, PeriodTo = today, Status = "claimed", ClaimedAt = now.AddDays(-8) });
            db.TenantPayments.Add(new TenantPayment { TenantId = 1, Plan = "monthly", Amount = 500, Reference = "new", PeriodFrom = today, PeriodTo = today, Status = "claimed", ClaimedAt = now.AddDays(-2) });
            db.TenantPayments.Add(new TenantPayment { TenantId = 1, Plan = "monthly", Amount = 500, Reference = "gone", PeriodFrom = today, PeriodTo = today, Status = "rejected", ClaimedAt = now.AddDays(-9) });
            await db.SaveChangesAsync();

            Assert.Equal(1, await SubscriptionPayments.AutoConfirmAsync(db, now));
            var rows = await db.TenantPayments.AsNoTracking().ToListAsync();
            Assert.Equal("confirmed", rows.Single(p => p.Reference == "old").Status);
            Assert.NotNull(rows.Single(p => p.Reference == "old").DecidedAt);
            Assert.Equal("claimed", rows.Single(p => p.Reference == "new").Status);
            Assert.Equal("rejected", rows.Single(p => p.Reference == "gone").Status);
        }

        [Fact]
        public async Task Pay_link_and_qr_hold_the_exact_amount_and_the_platform_checks_its_settings()
        {
            using var f = Build();
            var platform = await SignedIn(f, PlatformEmail, PlatformPassword);
            var (owner, id, _) = await BusinessAsync(f, platform);

            var badUpi = await platform.PutAsync("/api/platform/payment-settings", Json(new { upiId = "abc", upiName = "Vyom", defaultGraceDays = 10 }));
            Assert.Equal(HttpStatusCode.BadRequest, badUpi.StatusCode);
            Assert.Contains("Enter a UPI ID like name@bank.", await badUpi.Content.ReadAsStringAsync());
            var badGrace = await platform.PutAsync("/api/platform/payment-settings", Json(new { upiId = "vyom@okaxis", upiName = "Vyom", defaultGraceDays = 61 }));
            Assert.Equal(HttpStatusCode.BadRequest, badGrace.StatusCode);
            Assert.Contains("Grace days must be from 0 to 60.", await badGrace.Content.ReadAsStringAsync());
            Assert.Equal(HttpStatusCode.BadRequest, (await platform.PutAsync("/api/platform/payment-settings", Json(new { upiId = "vyom@okaxis", upiName = new string('x', 61), defaultGraceDays = 10 }))).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await owner.PutAsync("/api/platform/payment-settings", Json(new { upiId = "owner@okaxis", upiName = "Me", defaultGraceDays = 60 }))).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await owner.GetAsync("/api/platform/payment-settings")).StatusCode);

            await SetUpiAsync(platform);
            var saved = await Read(await platform.GetAsync("/api/platform/payment-settings"));
            Assert.Equal("vyom@okaxis", saved.GetProperty("upiId").GetString());
            Assert.Equal(10, saved.GetProperty("defaultGraceDays").GetInt32());

            var link = await Read(await owner.GetAsync("/api/subscription/pay-link?plan=monthly"));
            Assert.Equal($"AIO{id} monthly", link.GetProperty("note").GetString());
            Assert.Equal(500.00m, link.GetProperty("amount").GetDecimal());
            var url = link.GetProperty("link").GetString()!;
            Assert.StartsWith("upi://pay?pa=vyom@okaxis", url);
            Assert.Contains("&am=500.00", url);
            Assert.Contains("&tn=" + Uri.EscapeDataString($"AIO{id} monthly"), url);
            Assert.Contains("&am=5000.00", (await Read(await owner.GetAsync("/api/subscription/pay-link?plan=yearly"))).GetProperty("link").GetString());

            var qr = await owner.GetAsync("/api/subscription/pay-qr.svg?plan=monthly");
            Assert.Equal(HttpStatusCode.OK, qr.StatusCode);
            Assert.Equal("image/svg+xml", qr.Content.Headers.ContentType?.MediaType);
            Assert.Contains("<svg", await qr.Content.ReadAsStringAsync());

            // A bakery gets the shop price in its link.
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                (await db.Tenants.IgnoreQueryFilters().SingleAsync(t => t.Id == id)).OutletType = "bakery";
                await db.SaveChangesAsync();
            }
            // PRICE1 (on purpose): the shop QR asks Rs 300 a month (was 200) and Rs 3,000 a year.
            var shopMonthly = await Read(await owner.GetAsync("/api/subscription/pay-link?plan=monthly"));
            Assert.Equal(300.00m, shopMonthly.GetProperty("amount").GetDecimal());
            Assert.Contains("&am=300.00", shopMonthly.GetProperty("link").GetString());
            Assert.DoesNotContain("&am=200.00", shopMonthly.GetProperty("link").GetString());
            var shopYearly = await Read(await owner.GetAsync("/api/subscription/pay-link?plan=yearly"));
            Assert.Equal(3000.00m, shopYearly.GetProperty("amount").GetDecimal());
            Assert.Contains("&am=3000.00", shopYearly.GetProperty("link").GetString());
        }
    }
}
