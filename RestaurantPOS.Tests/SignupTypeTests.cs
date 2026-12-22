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
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // SIGN2a: the type of business chosen at self-signup sets the features and the price; the owner can change it later.
    public class SignupTypeTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string PlatformEmail = "owner@pos.local";
        private const string PlatformPassword = "Platform#2026x";
        private const string OwnerPassword = "Owner#2026xy";
        private readonly WebApplicationFactory<Program> _factory;

        public SignupTypeTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private WebApplicationFactory<Program> Build(string places = "0")
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder =>
            {
                builder.UseSetting("Platform:Email", PlatformEmail);
                builder.UseSetting("Platform:Password", PlatformPassword);
                builder.UseSetting("RateLimits:LoginPerMinute", "200");
                builder.UseSetting("LaunchOffer:Places", places);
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

        private static Task<HttpResponseMessage> PostSignupAsync(WebApplicationFactory<Program> f, string email, string? type) =>
            f.CreateClient().PostAsync("/api/signup", Json(new
            {
                restaurantName = "Shop " + email, ownerName = "Kiran Patel", ownerEmail = email, ownerPassword = OwnerPassword, outletType = type,
                ownerPhone = "9" + Random.Shared.Next(100000000, 999999999).ToString(System.Globalization.CultureInfo.InvariantCulture)
            }));

        private static async Task<HttpClient> SignupAsync(WebApplicationFactory<Program> f, string? type)
        {
            var email = $"o-{Guid.NewGuid():N}@sign2a.local";
            Assert.Equal(HttpStatusCode.OK, (await PostSignupAsync(f, email, type)).StatusCode);
            return await SignedIn(f, email, OwnerPassword);
        }

        private static async Task<string[]> FeaturesAsync(HttpClient owner) =>
            (await Read(await owner.GetAsync("/api/me/capabilities"))).GetProperty("capabilities").EnumerateArray().Select(c => c.GetString()!).ToArray();

        private static async Task<(string? Type, string Tier, decimal Monthly, decimal Yearly)> PlanAsync(HttpClient owner)
        {
            var s = await Read(await owner.GetAsync("/api/subscription"));
            return (s.GetProperty("outletType").GetString(), s.GetProperty("tier").GetString()!, s.GetProperty("monthly").GetDecimal(), s.GetProperty("yearly").GetDecimal());
        }

        [Theory]
        [InlineData("tea-stall", "shop", 300, 3000, "simple-counter", "tables")]
        [InlineData("cafe", "full", 500, 5000, "tables", "reservations")]
        [InlineData("grocery", "full", 500, 5000, "retail", "tables")]
        [InlineData(" dairy ", "shop", 300, 3000, "sell-by-weight", "kitchen-screen")]
        public async Task The_type_sets_the_features_and_the_price(string type, string tier, int monthly, int yearly, string has, string hasNot)
        {
            using var f = Build();
            var owner = await SignupAsync(f, type);
            Assert.Equal((type.Trim(), tier, (decimal)monthly, (decimal)yearly), await PlanAsync(owner));
            var features = await FeaturesAsync(owner);
            Assert.Contains(has, features);
            Assert.DoesNotContain(hasNot, features);
        }

        [Theory]
        [InlineData(null)]
        [InlineData("")]
        public async Task No_type_is_a_restaurant_as_before(string? type)
        {
            using var f = Build();
            var owner = await SignupAsync(f, type);
            Assert.Equal(("restaurant", "full", 500m, 5000m), await PlanAsync(owner));
            Assert.Contains("tables", await FeaturesAsync(owner));
        }

        [Theory]
        [InlineData("custom")]
        [InlineData("hotel")]
        [InlineData("Restaurant")]
        public async Task An_unknown_type_is_refused_and_makes_no_business(string type)
        {
            using var f = Build();
            var res = await PostSignupAsync(f, "bad@sign2a.local", type);
            Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
            Assert.Equal("Choose your type of business.", (await Read(res)).GetProperty("errors").GetProperty("outlettype")[0].GetString());
            Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().PostAsync("/api/auth/login", Json(new { email = "bad@sign2a.local", password = OwnerPassword }))).StatusCode);
        }

        [Fact]
        public async Task The_signup_page_gets_every_type_with_its_price_and_no_custom()
        {
            using var f = Build();
            var types = (await Read(await f.CreateClient().GetAsync("/api/signup/plans"))).GetProperty("types").EnumerateArray().ToList();
            Assert.Equal(OutletTypes.Keys, types.Select(t => t.GetProperty("key").GetString()!));
            Assert.DoesNotContain(types, t => t.GetProperty("key").GetString() == "custom");
            var bakery = types.Single(t => t.GetProperty("key").GetString() == "bakery");
            Assert.Equal("shop", bakery.GetProperty("tier").GetString());
            Assert.Equal(300m, bakery.GetProperty("monthly").GetDecimal());
            Assert.Equal(500m, types.Single(t => t.GetProperty("key").GetString() == "restaurant").GetProperty("monthly").GetDecimal());
        }

        [Fact]
        public async Task The_launch_offer_is_the_same_for_both_tiers()
        {
            using var f = Build("10");
            Assert.Equal(300m, (await PlanAsync(await SignupAsync(f, "tea-stall"))).Monthly);
            Assert.Equal(300m, (await PlanAsync(await SignupAsync(f, "restaurant"))).Monthly);
        }

        [Fact]
        public async Task The_owner_changes_the_type_features_now_and_price_from_the_next_payment()
        {
            using var f = Build();
            var owner = await SignupAsync(f, "bakery");
            var paidUntil = (await Read(await owner.GetAsync("/api/subscription"))).GetProperty("paidUntil").GetString();
            var res = await owner.PostAsync("/api/subscription/type", Json(new { outletType = "restaurant" }));
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            Assert.Equal(500m, (await Read(res)).GetProperty("monthly").GetDecimal());

            Assert.Equal(("restaurant", "full", 500m, 5000m), await PlanAsync(owner));
            Assert.Equal(paidUntil, (await Read(await owner.GetAsync("/api/subscription"))).GetProperty("paidUntil").GetString());
            var features = await FeaturesAsync(owner);
            Assert.Contains("tables", features);
            Assert.DoesNotContain("simple-counter", features);

            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var outlet = await db.Outlets.IgnoreQueryFilters().OrderByDescending(o => o.Id).FirstAsync();
            Assert.True(outlet.GetSettings().DineInEnabled);
            Assert.True(outlet.GetSettings().KitchenScreenEnabled);
            Assert.False(outlet.GetSettings().SimpleCounter);
            Assert.True(await db.AuditLogs.IgnoreQueryFilters().CountAsync(a => a.TenantId == outlet.TenantId && a.Action == PlatformEndpoints.OutletTypeAction) >= 2);
        }

        [Fact]
        public async Task A_wrong_or_the_same_type_changes_nothing()
        {
            using var f = Build();
            var owner = await SignupAsync(f, "bakery");
            foreach (var type in new[] { "custom", "hotel", "", "bakery" })
                Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsync("/api/subscription/type", Json(new { outletType = type }))).StatusCode);
            Assert.Equal(("bakery", "shop", 300m, 3000m), await PlanAsync(owner));
        }

        [Fact]
        public async Task Open_orders_must_be_closed_first()
        {
            using var f = Build();
            var owner = await SignupAsync(f, "restaurant");
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var outlet = await db.Outlets.IgnoreQueryFilters().OrderByDescending(o => o.Id).FirstAsync();
                db.CurrentTenantId = outlet.TenantId;
                db.KitchenOrders.Add(new KitchenOrder { TenantId = outlet.TenantId, OutletId = outlet.Id, Status = OrderStatus.Served });
                await db.SaveChangesAsync();
            }
            var refused = await owner.PostAsync("/api/subscription/type", Json(new { outletType = "tea-stall" }));
            Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
            Assert.Equal("open-orders", (await Read(refused)).GetProperty("code").GetString());
            Assert.Equal("restaurant", (await PlanAsync(owner)).Type);

            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                (await db.KitchenOrders.IgnoreQueryFilters().SingleAsync()).Status = OrderStatus.Completed;
                await db.SaveChangesAsync();
            }
            Assert.Equal(HttpStatusCode.OK, (await owner.PostAsync("/api/subscription/type", Json(new { outletType = "tea-stall" }))).StatusCode);
        }

        [Fact]
        public async Task Only_the_owner_may_change_it()
        {
            using var f = Build();
            var owner = await SignupAsync(f, "bakery");
            foreach (var role in new[] { "manager", "cashier" })
            {
                var email = $"{role}-{Guid.NewGuid():N}@sign2a.local";
                var made = await owner.PostAsync("/api/staff", Json(new { email, password = OwnerPassword, displayName = role, role, isDevice = false }));
                Assert.True(made.IsSuccessStatusCode, await made.Content.ReadAsStringAsync());
                var staff = await SignedIn(f, email, OwnerPassword);
                Assert.Equal(HttpStatusCode.Forbidden, (await staff.PostAsync("/api/subscription/type", Json(new { outletType = "cafe" }))).StatusCode);
            }
            Assert.Equal(HttpStatusCode.Unauthorized, (await f.CreateClient().PostAsync("/api/subscription/type", Json(new { outletType = "cafe" }))).StatusCode);
        }
    }
}
