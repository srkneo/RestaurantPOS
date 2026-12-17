using System;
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
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using Xunit;

namespace RestaurantPOS.Tests
{
    // CPN1a1 (Mahesh, 13 Dec 2026): coupon codes and customer groups, kept per business and managed by managers and owners.
    public class OffersAdminTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public OffersAdminTests(WebApplicationFactory<Program> factory)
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

        private static object Coupon(string code, string kind = "Percent", decimal value = 10m, decimal? minBill = null, decimal? maxDiscount = null,
            string? validFrom = null, string? validTo = null, int? maxUses = null, bool active = true) =>
            new { code, kind, value, minBill, maxDiscount, validFrom, validTo, maxUses, active };

        private static async Task<string> Refused(HttpResponseMessage response)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.StatusCode == HttpStatusCode.BadRequest, $"expected 400, got {(int)response.StatusCode}: {body}");
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.GetProperty("message").GetString()!;
        }

        private static async Task<int> AddGuest(WebApplicationFactory<Program> f, string name, string phone)
        {
            var response = await As(f, "cashier").PostAsync("/api/customers", Json(new { name, phone, consent = true }));
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            return (await Read(response)).GetProperty("id").GetInt32();
        }

        private static async Task<int> AddGroup(WebApplicationFactory<Program> f, string name, decimal discountPercent, string tenant = "1")
        {
            var response = await As(f, "manager", tenant).PostAsync("/api/offers/groups", Json(new { name, discountPercent }));
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            return (await Read(response)).GetProperty("id").GetInt32();
        }

        [Fact]
        public async Task AddCoupon_KeepsTheCodeInCapitals()
        {
            using var f = Build();
            var manager = As(f, "manager");
            var response = await manager.PostAsync("/api/offers/coupons", Json(Coupon(" diwali10 ", minBill: 500m, maxDiscount: 100m, validFrom: "2026-12-01", validTo: "2026-12-31", maxUses: 50)));
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            var coupon = await Read(response);
            Assert.Equal("DIWALI10", coupon.GetProperty("code").GetString());
            Assert.Equal("Percent", coupon.GetProperty("kind").GetString());
            Assert.Equal(10m, coupon.GetProperty("value").GetDecimal());
            Assert.Equal(500m, coupon.GetProperty("minBill").GetDecimal());
            Assert.Equal(100m, coupon.GetProperty("maxDiscount").GetDecimal());
            Assert.Equal("2026-12-31", coupon.GetProperty("validTo").GetString());
            Assert.Equal(50, coupon.GetProperty("maxUses").GetInt32());
            Assert.Equal(0, coupon.GetProperty("usedCount").GetInt32());
            Assert.True(coupon.GetProperty("active").GetBoolean());

            var list = await Read(await manager.GetAsync("/api/offers/coupons"));
            Assert.Equal(1, list.GetArrayLength());
            Assert.Equal("DIWALI10", list[0].GetProperty("code").GetString());
        }

        [Fact]
        public async Task AmountCoupon_WithNoLimits_IsKept()
        {
            using var f = Build();
            var response = await As(f, "admin").PostAsync("/api/offers/coupons", Json(Coupon("FLAT50", "Amount", 50m)));
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            var coupon = await Read(response);
            Assert.Equal("Amount", coupon.GetProperty("kind").GetString());
            Assert.Equal(JsonValueKind.Null, coupon.GetProperty("maxUses").ValueKind);
            Assert.Equal(JsonValueKind.Null, coupon.GetProperty("validFrom").ValueKind);
        }

        [Theory]
        [InlineData("AB")]
        [InlineData("ABCDEFGHIJKLMNOPQRSTU")]
        [InlineData("AB-12")]
        [InlineData("AB 12")]
        [InlineData("")]
        [InlineData("   ")]
        [InlineData("दिवाली10")]
        public async Task BadCode_IsRefused(string code)
        {
            using var f = Build();
            var message = await Refused(await As(f, "manager").PostAsync("/api/offers/coupons", Json(Coupon(code))));
            Assert.Contains("3 to 20 letters and digits", message);
        }

        [Fact]
        public async Task SameCode_IgnoringCase_IsRefused()
        {
            using var f = Build();
            var manager = As(f, "manager");
            Assert.Equal(HttpStatusCode.Created, (await manager.PostAsync("/api/offers/coupons", Json(Coupon("SAVE5")))).StatusCode);
            Assert.Equal("Coupon SAVE5 already exists.", await Refused(await manager.PostAsync("/api/offers/coupons", Json(Coupon("save5")))));
        }

        [Theory]
        [InlineData("Percent", 0, "percent must be above 0")]
        [InlineData("Percent", 100.5, "percent must be above 0")]
        [InlineData("Percent", -10, "percent must be above 0")]
        [InlineData("Amount", 0, "rupees off must be above 0")]
        [InlineData("Amount", 100001, "rupees off must be above 0")]
        [InlineData("Free", 10, "Choose percent off or rupees off")]
        [InlineData("1", 10, "Choose percent off or rupees off")]
        [InlineData("", 10, "Choose percent off or rupees off")]
        public async Task BadKindOrValue_IsRefused(string kind, double value, string expected)
        {
            using var f = Build();
            var message = await Refused(await As(f, "manager").PostAsync("/api/offers/coupons", Json(Coupon("GOOD1", kind, (decimal)value))));
            Assert.Contains(expected, message);
        }

        [Fact]
        public async Task OtherBadRules_AreRefused()
        {
            using var f = Build();
            var manager = As(f, "manager");
            Assert.Contains("only for percent coupons", await Refused(await manager.PostAsync("/api/offers/coupons", Json(Coupon("RULE1", "Amount", 50m, maxDiscount: 20m)))));
            Assert.Contains("largest discount must be above 0", await Refused(await manager.PostAsync("/api/offers/coupons", Json(Coupon("RULE2", maxDiscount: 0m)))));
            Assert.Contains("smallest bill", await Refused(await manager.PostAsync("/api/offers/coupons", Json(Coupon("RULE3", minBill: -1m)))));
            Assert.Contains("last day must be on or after", await Refused(await manager.PostAsync("/api/offers/coupons", Json(Coupon("RULE4", validFrom: "2026-12-20", validTo: "2026-12-19")))));
            Assert.Contains("Uses must be at least 1", await Refused(await manager.PostAsync("/api/offers/coupons", Json(Coupon("RULE5", maxUses: 0)))));
            Assert.Equal(0, (await Read(await manager.GetAsync("/api/offers/coupons"))).GetArrayLength());
        }

        [Fact]
        public async Task ChangeCoupon_AndTurnItOff()
        {
            using var f = Build();
            var manager = As(f, "manager");
            var id = (await Read(await manager.PostAsync("/api/offers/coupons", Json(Coupon("WEEKEND"))))).GetProperty("id").GetInt32();
            var response = await manager.PutAsync($"/api/offers/coupons/{id}", Json(Coupon("WEEKEND15", value: 15m, active: false)));
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            var coupon = await Read(response);
            Assert.Equal("WEEKEND15", coupon.GetProperty("code").GetString());
            Assert.Equal(15m, coupon.GetProperty("value").GetDecimal());
            Assert.False(coupon.GetProperty("active").GetBoolean());
            Assert.Equal(HttpStatusCode.NotFound, (await manager.PutAsync("/api/offers/coupons/99999", Json(Coupon("NOSUCH")))).StatusCode);
        }

        [Fact]
        public async Task Uses_CannotGoBelowWhatWasUsed()
        {
            using var f = Build();
            var manager = As(f, "manager");
            var id = (await Read(await manager.PostAsync("/api/offers/coupons", Json(Coupon("USED3", maxUses: 10))))).GetProperty("id").GetInt32();
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.Coupons.IgnoreQueryFilters().Single(c => c.Id == id).UsedCount = 3;
                db.SaveChanges();
            }
            Assert.Contains("already used 3 times", await Refused(await manager.PutAsync($"/api/offers/coupons/{id}", Json(Coupon("USED3", maxUses: 2)))));
            Assert.Equal(HttpStatusCode.OK, (await manager.PutAsync($"/api/offers/coupons/{id}", Json(Coupon("USED3", maxUses: 3)))).StatusCode);
        }

        [Fact]
        public async Task CashierAndKitchen_CannotManageOffers()
        {
            using var f = Build();
            foreach (var role in new[] { "cashier", "kitchen", "waiter" })
            {
                var client = As(f, role);
                Assert.Equal(HttpStatusCode.Forbidden, (await client.GetAsync("/api/offers/coupons")).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsync("/api/offers/coupons", Json(Coupon("STAFF1")))).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsync("/api/offers/groups", Json(new { name = "Staff", discountPercent = 10m }))).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await client.PutAsync("/api/offers/guests/1/group", Json(new { groupId = 1 }))).StatusCode);
            }
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").GetAsync("/api/offers/coupons")).StatusCode);
        }

        [Fact]
        public async Task Coupons_StayInTheirOwnBusiness()
        {
            using var f = Build();
            var id = (await Read(await As(f, "manager").PostAsync("/api/offers/coupons", Json(Coupon("OWN1"))))).GetProperty("id").GetInt32();
            var other = As(f, "manager", "2");
            Assert.DoesNotContain((await Read(await other.GetAsync("/api/offers/coupons"))).EnumerateArray(), c => c.GetProperty("code").GetString() == "OWN1");
            Assert.Equal(HttpStatusCode.NotFound, (await other.PutAsync($"/api/offers/coupons/{id}", Json(Coupon("TAKEN1")))).StatusCode);
            // Another business may use the same code for its own coupon.
            Assert.Equal(HttpStatusCode.Created, (await other.PostAsync("/api/offers/coupons", Json(Coupon("own1")))).StatusCode);
            Assert.Equal("OWN1", (await Read(await As(f, "manager").GetAsync("/api/offers/coupons")))[0].GetProperty("code").GetString());
        }

        [Fact]
        public async Task GuestInAGroup_IsFoundByMobile()
        {
            using var f = Build();
            var groupId = await AddGroup(f, "Staff", 10m);
            var guestId = await AddGuest(f, "Asha", "9825012345");
            var manager = As(f, "manager");
            var set = await manager.PutAsync($"/api/offers/guests/{guestId}/group", Json(new { groupId }));
            Assert.Equal(HttpStatusCode.OK, set.StatusCode);
            Assert.Equal(groupId, (await Read(set)).GetProperty("groupId").GetInt32());

            var guests = await Read(await As(f, "cashier").GetAsync("/api/customers"));
            Assert.Equal(groupId, guests.EnumerateArray().Single(g => g.GetProperty("id").GetInt32() == guestId).GetProperty("groupId").GetInt32());
            var groups = await Read(await manager.GetAsync("/api/offers/groups"));
            Assert.Equal(1, groups[0].GetProperty("guests").GetInt32());

            var found = await As(f, "cashier").GetAsync("/api/offers/guest-group?phone=" + Uri.EscapeDataString("+91 98250 12345"));
            Assert.Equal(HttpStatusCode.OK, found.StatusCode);
            var group = await Read(found);
            Assert.Equal("Staff", group.GetProperty("name").GetString());
            Assert.Equal(10m, group.GetProperty("discountPercent").GetDecimal());
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "cashier").GetAsync("/api/offers/guest-group?phone=9999900000")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "cashier").GetAsync("/api/offers/guest-group?phone=abc")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "cashier").GetAsync("/api/offers/guest-group")).StatusCode);
        }

        [Fact]
        public async Task BadGroups_AreRefused()
        {
            using var f = Build();
            var manager = As(f, "manager");
            Assert.Contains("group name", await Refused(await manager.PostAsync("/api/offers/groups", Json(new { name = " ", discountPercent = 5m }))));
            Assert.Contains("group name", await Refused(await manager.PostAsync("/api/offers/groups", Json(new { name = new string('a', 41), discountPercent = 5m }))));
            Assert.Contains("between 0 and 50", await Refused(await manager.PostAsync("/api/offers/groups", Json(new { name = "Staff", discountPercent = -1m }))));
            Assert.Contains("between 0 and 50", await Refused(await manager.PostAsync("/api/offers/groups", Json(new { name = "Staff", discountPercent = 50.5m }))));
            await AddGroup(f, "Staff", 50m);
            Assert.Equal("A group named staff already exists.", await Refused(await manager.PostAsync("/api/offers/groups", Json(new { name = "staff", discountPercent = 5m }))));
            Assert.Equal(HttpStatusCode.NotFound, (await manager.PutAsync("/api/offers/groups/99999", Json(new { name = "Regulars", discountPercent = 5m }))).StatusCode);
        }

        [Fact]
        public async Task GuestGroup_MustBeOfThisBusiness_AndGuestMustExist()
        {
            using var f = Build();
            var otherGroup = await AddGroup(f, "Their staff", 20m, "2");
            var guestId = await AddGuest(f, "Bhavin", "9825099999");
            var manager = As(f, "manager");
            Assert.Equal("Choose a customer group of this business.", await Refused(await manager.PutAsync($"/api/offers/guests/{guestId}/group", Json(new { groupId = otherGroup }))));
            Assert.Equal(HttpStatusCode.NotFound, (await manager.PutAsync("/api/offers/guests/99999/group", Json(new { groupId = (int?)null }))).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "manager", "2").PutAsync($"/api/offers/guests/{guestId}/group", Json(new { groupId = otherGroup }))).StatusCode);
        }

        [Fact]
        public async Task TakingAGuestOut_AndDeletingAGroup()
        {
            using var f = Build();
            var manager = As(f, "manager");
            var groupId = await AddGroup(f, "Regulars", 5m);
            var asha = await AddGuest(f, "Asha", "9825012345");
            var ravi = await AddGuest(f, "Ravi", "9825054321");
            await manager.PutAsync($"/api/offers/guests/{asha}/group", Json(new { groupId }));
            await manager.PutAsync($"/api/offers/guests/{ravi}/group", Json(new { groupId }));

            var removed = await manager.PutAsync($"/api/offers/guests/{asha}/group", Json(new { groupId = (int?)null }));
            Assert.Equal(HttpStatusCode.OK, removed.StatusCode);
            Assert.Equal(JsonValueKind.Null, (await Read(removed)).GetProperty("groupId").ValueKind);
            Assert.Equal(1, (await Read(await manager.GetAsync("/api/offers/groups")))[0].GetProperty("guests").GetInt32());

            Assert.Equal(HttpStatusCode.NoContent, (await manager.DeleteAsync($"/api/offers/groups/{groupId}")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await manager.DeleteAsync($"/api/offers/groups/{groupId}")).StatusCode);
            var guests = await Read(await As(f, "cashier").GetAsync("/api/customers"));
            Assert.All(guests.EnumerateArray(), g => Assert.Equal(JsonValueKind.Null, g.GetProperty("groupId").ValueKind));
            Assert.Equal(2, guests.GetArrayLength());
        }
    }
}
