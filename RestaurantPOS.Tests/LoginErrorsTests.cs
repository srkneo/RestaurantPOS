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
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    public class LoginErrorsTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string PlatformEmail = "owner@pos.local";
        private const string PlatformPassword = "Platform#2026x";
        private const string OwnerPassword = "Owner#2026xy";
        private const string StaffPassword = "Staff#2026xy";
        private readonly WebApplicationFactory<Program> _factory;

        public LoginErrorsTests(WebApplicationFactory<Program> factory)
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
                builder.UseSetting("RateLimits:LoginPerMinute", "100");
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
            var text = await response.Content.ReadAsStringAsync();
            return JsonDocument.Parse(text).RootElement.Clone();
        }

        private static async Task<HttpClient> SignedIn(WebApplicationFactory<Program> factory, string email, string password)
        {
            var client = factory.CreateClient();
            var login = await client.PostAsync("/api/auth/login", Json(new { email, password }));
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);
            return client;
        }

        private static async Task<int> CreateBusiness(HttpClient platform, string email, string name = "Dairy Shop")
        {
            var res = await platform.PostAsync("/api/platform/tenants", Json(new
            {
                restaurantName = name,
                outletName = "Main",
                ownerName = "Owner",
                ownerEmail = email,
                ownerPassword = OwnerPassword
            }));
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            return (await Read(res)).GetProperty("id").GetInt32();
        }

        private static async Task<string> CreateStaff(HttpClient admin, string email, string role = "cashier")
        {
            var res = await admin.PostAsync("/api/staff", Json(new
            {
                email,
                displayName = "Asha",
                role,
                password = StaffPassword,
                isDevice = false
            }));
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            return (await Read(res)).GetProperty("id").GetString()!;
        }

        [Fact]
        public async Task UnknownEmail_AndWrongPassword_Return401Invalid()
        {
            using var f = Build();
            var anon = f.CreateClient();

            var unknown = await anon.PostAsync("/api/auth/login", Json(new { email = "nobody@pos.local", password = "Wrong#12345" }));
            Assert.Equal(HttpStatusCode.Unauthorized, unknown.StatusCode);
            var unknownBody = await Read(unknown);
            Assert.Equal("invalid", unknownBody.GetProperty("code").GetString());
            Assert.Equal("Invalid email or password.", unknownBody.GetProperty("message").GetString());

            var blank = await anon.PostAsync("/api/auth/login", Json(new { email = "", password = "" }));
            Assert.Equal(HttpStatusCode.Unauthorized, blank.StatusCode);
            Assert.Equal("invalid", (await Read(blank)).GetProperty("code").GetString());
        }

        [Fact]
        public async Task FiveWrongTries_LocksStaffAndOwner_With423AndWhoDetails()
        {
            using var f = Build();
            var platform = await SignedIn(f, PlatformEmail, PlatformPassword);
            await platform.PutAsync("/api/platform/support", Json(new
            {
                companyName = "Vyom Solutions",
                productName = "AllInOne POS",
                phone = "+91 98765 43210"
            }));

            var tenantId = await CreateBusiness(platform, "dairy.owner@test.local");
            var admin = await SignedIn(f, "dairy.owner@test.local", OwnerPassword);
            await CreateStaff(admin, "dairy.cashier@test.local");

            var client = f.CreateClient();
            for (var i = 0; i < 4; i++)
            {
                var res = await client.PostAsync("/api/auth/login", Json(new { email = "dairy.cashier@test.local", password = "Wrong#pass1" }));
                Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
                Assert.Equal("invalid", (await Read(res)).GetProperty("code").GetString());
            }

            var staffFifth = await client.PostAsync("/api/auth/login", Json(new { email = "dairy.cashier@test.local", password = "Wrong#pass1" }));
            Assert.Equal((HttpStatusCode)423, staffFifth.StatusCode);

            var staffRightWhileLocked = await client.PostAsync("/api/auth/login", Json(new { email = "dairy.cashier@test.local", password = StaffPassword }));
            Assert.Equal((HttpStatusCode)423, staffRightWhileLocked.StatusCode);
            var staffBody = await Read(staffRightWhileLocked);
            Assert.Equal("locked-out", staffBody.GetProperty("code").GetString());
            Assert.Contains("Too many wrong tries. Try again after", staffBody.GetProperty("message").GetString());
            Assert.Contains("ask the owner to reset the password.", staffBody.GetProperty("message").GetString());
            var staffUntil = staffBody.GetProperty("until").GetDateTimeOffset();
            var staffNow = staffBody.GetProperty("now").GetDateTimeOffset();
            Assert.InRange((staffUntil - staffNow).TotalMinutes, 14.0, 16.0);

            for (var i = 0; i < 5; i++)
                await client.PostAsync("/api/auth/login", Json(new { email = "dairy.owner@test.local", password = "Wrong#pass1" }));

            var ownerLocked = await client.PostAsync("/api/auth/login", Json(new { email = "dairy.owner@test.local", password = OwnerPassword }));
            Assert.Equal((HttpStatusCode)423, ownerLocked.StatusCode);
            var ownerBody = await Read(ownerLocked);
            Assert.Equal("locked-out", ownerBody.GetProperty("code").GetString());
            Assert.Contains("support (+91 98765 43210)", ownerBody.GetProperty("message").GetString());
        }

        [Fact]
        public async Task DisabledAccount_AndDisabledBusiness_DoNotLeakOnWrongPassword_Return403OnRightPassword()
        {
            using var f = Build();
            var platform = await SignedIn(f, PlatformEmail, PlatformPassword);
            await platform.PutAsync("/api/platform/support", Json(new
            {
                companyName = "Vyom Solutions",
                productName = "AllInOne POS",
                phone = "+91 94295 49007"
            }));

            var tenantId = await CreateBusiness(platform, "kiran.owner@test.local");
            var admin = await SignedIn(f, "kiran.owner@test.local", OwnerPassword);
            var staffId = await CreateStaff(admin, "kiran.cashier@test.local");

            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync($"/api/staff/{staffId}", Json(new { displayName = "Asha", role = "cashier", isActive = false }))).StatusCode);

            var client = f.CreateClient();
            var wrongForDisabledUser = await client.PostAsync("/api/auth/login", Json(new { email = "kiran.cashier@test.local", password = "Wrong#pass1" }));
            Assert.Equal(HttpStatusCode.Unauthorized, wrongForDisabledUser.StatusCode);
            Assert.Equal("invalid", (await Read(wrongForDisabledUser)).GetProperty("code").GetString());

            var rightForDisabledUser = await client.PostAsync("/api/auth/login", Json(new { email = "kiran.cashier@test.local", password = StaffPassword }));
            Assert.Equal(HttpStatusCode.Forbidden, rightForDisabledUser.StatusCode);
            var disabledUserBody = await Read(rightForDisabledUser);
            Assert.Equal("account-disabled", disabledUserBody.GetProperty("code").GetString());
            Assert.Equal("This account is switched off. Ask the owner.", disabledUserBody.GetProperty("message").GetString());

            Assert.Equal(HttpStatusCode.OK, (await platform.PostAsync($"/api/platform/tenants/{tenantId}/disable", null)).StatusCode);

            var wrongForDisabledBiz = await client.PostAsync("/api/auth/login", Json(new { email = "kiran.owner@test.local", password = "Wrong#pass1" }));
            Assert.Equal(HttpStatusCode.Unauthorized, wrongForDisabledBiz.StatusCode);

            var rightForDisabledBiz = await client.PostAsync("/api/auth/login", Json(new { email = "kiran.owner@test.local", password = OwnerPassword }));
            Assert.Equal(HttpStatusCode.Forbidden, rightForDisabledBiz.StatusCode);
            var disabledBizBody = await Read(rightForDisabledBiz);
            Assert.Equal("business-disabled", disabledBizBody.GetProperty("code").GetString());
            Assert.Equal("This business is switched off. Call support (+91 94295 49007).", disabledBizBody.GetProperty("message").GetString());
        }

        [Fact]
        public async Task SuspendedSubscription_NeverBlocksSignIn_WhileBlockingNewOrders()
        {
            using var f = Build();
            var platform = await SignedIn(f, PlatformEmail, PlatformPassword);
            var tenantId = await CreateBusiness(platform, "sub.owner@test.local");

            var past = Subscription.Today().AddDays(-20).ToString("yyyy-MM-dd");
            var subRes = await platform.PutAsync($"/api/platform/tenants/{tenantId}/subscription", Json(new
            {
                plan = "monthly",
                paidUntil = past,
                graceDays = 5,
                autoSuspend = true
            }));
            Assert.Equal(HttpStatusCode.OK, subRes.StatusCode);
            Assert.Equal("suspended", (await Read(subRes)).GetProperty("state").GetString());

            var browser = f.CreateClient();
            var login = await browser.PostAsync("/api/auth/login", Json(new { email = "sub.owner@test.local", password = OwnerPassword }));
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await browser.GetAsync("/api/subscription")).StatusCode);

            var orderRes = await browser.PostAsync("/api/orders", Json(new
            {
                orderType = "Takeaway",
                customerName = "Walk-in",
                clientOrderId = Guid.NewGuid().ToString(),
                items = new object[0]
            }));
            Assert.Equal(HttpStatusCode.PaymentRequired, orderRes.StatusCode);
        }

        [Fact]
        public async Task OwnerAndPlatformUnlock_ClearLockout_WriteAudit_AndAllowSignIn()
        {
            using var f = Build();
            var platform = await SignedIn(f, PlatformEmail, PlatformPassword);
            var tenantId = await CreateBusiness(platform, "unlock.owner@test.local", "Unlock Dairy");
            await CreateBusiness(platform, "other.owner@test.local", "Other Shop");

            var admin = await SignedIn(f, "unlock.owner@test.local", OwnerPassword);
            var otherAdmin = await SignedIn(f, "other.owner@test.local", OwnerPassword);
            var staffId = await CreateStaff(admin, "unlock.staff@test.local");

            var client = f.CreateClient();
            for (var i = 0; i < 5; i++)
                await client.PostAsync("/api/auth/login", Json(new { email = "unlock.staff@test.local", password = "Wrong#pass1" }));
            Assert.Equal((HttpStatusCode)423, (await client.PostAsync("/api/auth/login", Json(new { email = "unlock.staff@test.local", password = StaffPassword }))).StatusCode);

            var staffList = await Read(await admin.GetAsync("/api/staff"));
            var staffRow = staffList.EnumerateArray().First(x => x.GetProperty("id").GetString() == staffId);
            Assert.NotEqual(JsonValueKind.Null, staffRow.GetProperty("lockedUntil").ValueKind);

            Assert.Equal(HttpStatusCode.NotFound, (await otherAdmin.PostAsync($"/api/staff/{staffId}/unlock", null)).StatusCode);

            var staffUnlock = await admin.PostAsync($"/api/staff/{staffId}/unlock", null);
            Assert.Equal(HttpStatusCode.OK, staffUnlock.StatusCode);
            Assert.Equal(JsonValueKind.Null, (await Read(staffUnlock)).GetProperty("lockedUntil").ValueKind);
            Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/auth/login", Json(new { email = "unlock.staff@test.local", password = StaffPassword }))).StatusCode);

            for (var i = 0; i < 5; i++)
                await client.PostAsync("/api/auth/login", Json(new { email = "unlock.owner@test.local", password = "Wrong#pass1" }));
            Assert.Equal((HttpStatusCode)423, (await client.PostAsync("/api/auth/login", Json(new { email = "unlock.owner@test.local", password = OwnerPassword }))).StatusCode);

            var tenants = await Read(await platform.GetAsync("/api/platform/tenants"));
            var tenantRow = tenants.EnumerateArray().First(t => t.GetProperty("id").GetInt32() == tenantId);
            Assert.NotEqual(JsonValueKind.Null, tenantRow.GetProperty("ownerLockedUntil").ValueKind);

            Assert.Equal(HttpStatusCode.Forbidden, (await admin.PostAsync($"/api/platform/tenants/{tenantId}/owner/unlock", null)).StatusCode);

            var ownerUnlock = await platform.PostAsync($"/api/platform/tenants/{tenantId}/owner/unlock", null);
            Assert.Equal(HttpStatusCode.OK, ownerUnlock.StatusCode);
            Assert.Equal(JsonValueKind.Null, (await Read(ownerUnlock)).GetProperty("ownerLockedUntil").ValueKind);
            Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/auth/login", Json(new { email = "unlock.owner@test.local", password = OwnerPassword }))).StatusCode);

            var audit = await (await platform.GetAsync($"/api/platform/tenants/{tenantId}/audit")).Content.ReadAsStringAsync();
            Assert.Contains("Sign-in unlocked", audit);
        }
    }
}
