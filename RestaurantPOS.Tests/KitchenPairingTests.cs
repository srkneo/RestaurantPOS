using System;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Staff;
using Xunit;

namespace RestaurantPOS.Tests
{
    // KDS1a: kitchen screen pairing codes (start, poll, owner claims, sign out). Real cookie sign-in, InMemory database.
    public class KitchenPairingTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string PlatformEmail = "owner@pos.local";
        private const string PlatformPassword = "Platform#2026x";
        private const string OwnerPassword = "Owner#2026xy";
        private const string StaffPassword = "Staff#2026xy";
        private readonly WebApplicationFactory<Program> _factory;

        public KitchenPairingTests(WebApplicationFactory<Program> factory)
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
                builder.UseSetting("RateLimits:LoginPerMinute", "1000");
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

        private static async Task<int> CreateBusiness(HttpClient platform, string email, string outletType = "restaurant")
        {
            var res = await platform.PostAsync("/api/platform/tenants", Json(new
            {
                restaurantName = "Pair Biz " + Guid.NewGuid().ToString("N")[..6],
                outletName = "Main",
                ownerName = "Owner",
                ownerEmail = email,
                ownerPassword = OwnerPassword,
                outletType
            }));
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            return (await Read(res)).GetProperty("id").GetInt32();
        }

        private static async Task<string> CreateStaff(HttpClient admin, string email, string role = "cashier", bool isDevice = false)
        {
            var res = await admin.PostAsync("/api/staff", Json(new
            {
                email,
                displayName = isDevice ? "Old screen" : "Asha",
                role,
                password = StaffPassword,
                isDevice
            }));
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            return (await Read(res)).GetProperty("id").GetString()!;
        }

        private static string Unique(string prefix) => $"{prefix}-{Guid.NewGuid():N}@pair.local";

        // An owner of a new business with the kitchen screen (restaurant type).
        private static async Task<HttpClient> NewOwner(WebApplicationFactory<Program> f, string outletType = "restaurant")
        {
            var platform = await SignedIn(f, PlatformEmail, PlatformPassword);
            var email = Unique("owner");
            await CreateBusiness(platform, email, outletType);
            return await SignedIn(f, email, OwnerPassword);
        }

        private static async Task<(string Code, string PairId, HttpClient Screen)> StartScreen(WebApplicationFactory<Program> f)
        {
            var screen = f.CreateClient();
            var res = await screen.PostAsync("/api/kitchen-pair/start", Json(new { }));
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await Read(res);
            return (body.GetProperty("code").GetString()!, body.GetProperty("pairId").GetString()!, screen);
        }

        private static string Wrong(string code) => ((int.Parse(code) + 1) % 1_000_000).ToString("D6");

        [Fact]
        public async Task Start_GivesSixDigitsAndTenMinutes_PollWaits()
        {
            using var f = Build();
            var screen = f.CreateClient();
            var res = await screen.PostAsync("/api/kitchen-pair/start", Json(new { }));
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = await Read(res);
            var code = body.GetProperty("code").GetString()!;
            Assert.Equal(6, code.Length);
            Assert.True(code.All(char.IsDigit));
            var expires = body.GetProperty("expiresAt").GetDateTimeOffset();
            var now = body.GetProperty("now").GetDateTimeOffset();
            Assert.InRange((expires - now).TotalMinutes, 9.9, 10.1);
            Assert.False(string.IsNullOrEmpty(body.GetProperty("pairId").GetString()));

            var poll = await screen.GetAsync("/api/kitchen-pair/" + body.GetProperty("pairId").GetString());
            Assert.Equal(HttpStatusCode.OK, poll.StatusCode);
            Assert.Equal("waiting", (await Read(poll)).GetProperty("status").GetString());
        }

        [Fact]
        public async Task OwnerPairsNewScreen_PollSignsInAsKitchenOnly_SecondPoll404()
        {
            using var f = Build();
            var owner = await NewOwner(f);
            var (code, pairId, screen) = await StartScreen(f);

            var claim = await owner.PostAsync("/api/staff/kitchen-pair", Json(new { code, name = "Main kitchen TV" }));
            Assert.Equal(HttpStatusCode.OK, claim.StatusCode);
            var claimed = await Read(claim);
            var deviceId = claimed.GetProperty("deviceUserId").GetString()!;
            Assert.Equal("Main kitchen TV", claimed.GetProperty("name").GetString());

            using (var scope = f.Services.CreateScope())
            {
                var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
                var device = await users.FindByIdAsync(deviceId);
                Assert.NotNull(device);
                Assert.True(device!.IsDevice);
                Assert.Equal(new[] { "kitchen" }, (await users.GetRolesAsync(device)).ToArray());
                Assert.EndsWith("@device.allinone-pos.local", device.Email);
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.True(await db.AuditLogs.IgnoreQueryFilters().AnyAsync(a => a.Action == "Kitchen paired" && a.EntityId == deviceId));
                // KDS1bc: AuditLog.Action is varchar(20) on PostgreSQL; the in-memory database does not check the length.
                var maxAction = db.AuditLogs.EntityType.FindProperty("Action")!.GetMaxLength()!.Value;
                Assert.True("Kitchen paired".Length <= maxAction && "Kitchen signed out".Length <= maxAction);
            }

            var poll = await screen.GetAsync("/api/kitchen-pair/" + pairId);
            Assert.Equal(HttpStatusCode.OK, poll.StatusCode);
            Assert.Equal("paired", (await Read(poll)).GetProperty("status").GetString());

            var me = await screen.GetAsync("/api/auth/me");
            Assert.Equal(HttpStatusCode.OK, me.StatusCode);
            var meBody = await Read(me);
            Assert.Equal(new[] { "kitchen" }, meBody.GetProperty("roles").EnumerateArray().Select(r => r.GetString()).ToArray());
            Assert.True(meBody.GetProperty("isDevice").GetBoolean());

            var again = await f.CreateClient().GetAsync("/api/kitchen-pair/" + pairId);
            Assert.Equal(HttpStatusCode.NotFound, again.StatusCode);
            Assert.Equal("pair-unknown", (await Read(again)).GetProperty("code").GetString());
        }

        [Fact]
        public async Task ClaimWithExistingDevice_ReusesIt_CodeWithSpaceWorks()
        {
            using var f = Build();
            var owner = await NewOwner(f);
            var existing = await CreateStaff(owner, Unique("tv"), "kitchen", isDevice: true);
            var (code, pairId, screen) = await StartScreen(f);

            var spaced = code[..3] + " " + code[3..];
            var claim = await owner.PostAsync("/api/staff/kitchen-pair", Json(new { code = spaced, deviceUserId = existing }));
            Assert.Equal(HttpStatusCode.OK, claim.StatusCode);
            Assert.Equal(existing, (await Read(claim)).GetProperty("deviceUserId").GetString());

            var poll = await screen.GetAsync("/api/kitchen-pair/" + pairId);
            Assert.Equal("paired", (await Read(poll)).GetProperty("status").GetString());
        }

        [Fact]
        public async Task ClaimWithCashierOrOtherBusinessDevice_404DeviceNotFound()
        {
            using var f = Build();
            var owner = await NewOwner(f);
            var otherOwner = await NewOwner(f);
            var cashier = await CreateStaff(owner, Unique("cashier"));
            var otherDevice = await CreateStaff(otherOwner, Unique("tv"), "kitchen", isDevice: true);
            var (code, _, _) = await StartScreen(f);

            foreach (var id in new[] { cashier, otherDevice })
            {
                var res = await owner.PostAsync("/api/staff/kitchen-pair", Json(new { code, deviceUserId = id }));
                Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
                var body = await Read(res);
                Assert.Equal("device-not-found", body.GetProperty("code").GetString());
                Assert.Equal("Kitchen screen not found.", body.GetProperty("message").GetString());
            }
        }

        [Fact]
        public async Task WrongCode404_SixWrongCodes429()
        {
            using var f = Build();
            var owner = await NewOwner(f);
            var (code, _, _) = await StartScreen(f);
            var wrong = Wrong(code);

            for (var i = 0; i < KitchenPairing.MaxWrong; i++)
            {
                var res = await owner.PostAsync("/api/staff/kitchen-pair", Json(new { code = wrong }));
                Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
                var body = await Read(res);
                Assert.Equal("pair-code-invalid", body.GetProperty("code").GetString());
                Assert.Equal("This code is wrong or expired. Look at the screen for the current code.", body.GetProperty("message").GetString());
            }

            var blocked = await owner.PostAsync("/api/staff/kitchen-pair", Json(new { code }));
            Assert.Equal(HttpStatusCode.TooManyRequests, blocked.StatusCode);
            var blockedBody = await Read(blocked);
            Assert.Equal("pair-too-many", blockedBody.GetProperty("code").GetString());
            Assert.Equal("Too many wrong codes. Wait 10 minutes.", blockedBody.GetProperty("message").GetString());
        }

        [Fact]
        public async Task ExpiredCode_ClaimIs404_PollIs410()
        {
            using var f = Build();
            var owner = await NewOwner(f);
            var (code, pairId, screen) = await StartScreen(f);
            var pairing = f.Services.GetRequiredService<KitchenPairing>();
            pairing.Now = () => DateTimeOffset.UtcNow.AddMinutes(KitchenPairing.Minutes + 1);
            try
            {
                var claim = await owner.PostAsync("/api/staff/kitchen-pair", Json(new { code }));
                Assert.Equal(HttpStatusCode.NotFound, claim.StatusCode);
                Assert.Equal("pair-code-invalid", (await Read(claim)).GetProperty("code").GetString());

                var poll = await screen.GetAsync("/api/kitchen-pair/" + pairId);
                Assert.Equal(HttpStatusCode.Gone, poll.StatusCode);
                var body = await Read(poll);
                Assert.Equal("pair-expired", body.GetProperty("code").GetString());
                Assert.Equal("This code has expired. A new code is shown.", body.GetProperty("message").GetString());
            }
            finally
            {
                pairing.Now = () => DateTimeOffset.UtcNow;
            }
        }

        [Fact]
        public async Task UnknownPairId_404()
        {
            using var f = Build();
            var res = await f.CreateClient().GetAsync("/api/kitchen-pair/not-a-real-pair-id");
            Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
            Assert.Equal("pair-unknown", (await Read(res)).GetProperty("code").GetString());
        }

        [Theory]
        [InlineData("cashier")]
        [InlineData("manager")]
        public async Task CashierAndManager_CannotPair_403(string role)
        {
            using var f = Build();
            var owner = await NewOwner(f);
            var email = Unique(role);
            await CreateStaff(owner, email, role);
            var staff = await SignedIn(f, email, StaffPassword);
            var (code, _, _) = await StartScreen(f);

            var res = await staff.PostAsync("/api/staff/kitchen-pair", Json(new { code }));
            Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
        }

        [Fact]
        public async Task BusinessWithoutKitchenScreen_403WithCapability()
        {
            using var f = Build();
            var owner = await NewOwner(f, "dairy");
            var (code, _, _) = await StartScreen(f);

            var res = await owner.PostAsync("/api/staff/kitchen-pair", Json(new { code }));
            Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
            Assert.Equal("kitchen-screen", (await Read(res)).GetProperty("capability").GetString());
        }

        [Fact]
        public async Task SignOutDevice_ChangesSecurityStamp_NotForPeopleOrOtherBusiness()
        {
            using var f = Build();
            var owner = await NewOwner(f);
            var otherOwner = await NewOwner(f);
            var device = await CreateStaff(owner, Unique("tv"), "kitchen", isDevice: true);
            var cashier = await CreateStaff(owner, Unique("cashier"));

            string? before;
            using (var scope = f.Services.CreateScope())
                before = (await scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>().FindByIdAsync(device))!.SecurityStamp;

            var res = await owner.PostAsync($"/api/staff/{device}/sign-out-device", Json(new { }));
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);

            using (var scope = f.Services.CreateScope())
            {
                var after = (await scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>().FindByIdAsync(device))!.SecurityStamp;
                Assert.NotEqual(before, after);
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.True(await db.AuditLogs.IgnoreQueryFilters().AnyAsync(a => a.Action == "Kitchen signed out" && a.EntityId == device));
            }

            Assert.Equal(HttpStatusCode.NotFound, (await owner.PostAsync($"/api/staff/{cashier}/sign-out-device", Json(new { }))).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await otherOwner.PostAsync($"/api/staff/{device}/sign-out-device", Json(new { }))).StatusCode);
        }

        [Fact]
        public async Task SwitchedOffDevice_PollIs410()
        {
            using var f = Build();
            var owner = await NewOwner(f);
            var device = await CreateStaff(owner, Unique("tv"), "kitchen", isDevice: true);
            var (code, pairId, screen) = await StartScreen(f);

            var claim = await owner.PostAsync("/api/staff/kitchen-pair", Json(new { code, deviceUserId = device }));
            Assert.Equal(HttpStatusCode.OK, claim.StatusCode);
            var off = await owner.PutAsync($"/api/staff/{device}", Json(new { displayName = "Old screen", role = "kitchen", isActive = false }));
            Assert.Equal(HttpStatusCode.OK, off.StatusCode);

            var poll = await screen.GetAsync("/api/kitchen-pair/" + pairId);
            Assert.Equal(HttpStatusCode.Gone, poll.StatusCode);
            Assert.Equal("pair-expired", (await Read(poll)).GetProperty("code").GetString());
            Assert.Equal(HttpStatusCode.Unauthorized, (await screen.GetAsync("/api/auth/me")).StatusCode);
        }
    }
}
