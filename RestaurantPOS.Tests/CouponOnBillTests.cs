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
using POSSystem.Billing;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // CPN1a2 (Mahesh, 13 Dec 2026): a coupon code or the guest's group discount on a bill. One discount per bill; the
    // coupon's use is counted when the bill is paid and given back when it is voided.
    public class CouponOnBillTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public CouponOnBillTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private record Setup(WebApplicationFactory<Program> F, int ThaliId);

        private static readonly DateOnly Today = DateOnly.FromDateTime(DateTime.UtcNow);

        // No GST, so the totals are easy to read: 2 x Thali 250 = 500.
        private Setup Build()
        {
            var dbName = Guid.NewGuid().ToString();
            var f = _factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
            }));
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var outlet = db.Outlets.Single(o => o.Id == 1);
            var settings = outlet.GetSettings();
            settings.TaxMode = TaxMode.None;
            settings.PricesIncludeTax = false;
            outlet.Settings = settings.ToJson();
            var meals = new MenuCategory { Name = "Meals", SortOrder = 1 };
            db.MenuCategories.Add(meals);
            db.SaveChanges();
            var thali = new MenuItem { Name = "Gujarati Thali", Price = 250m, Category = "Meals", CategoryId = meals.Id, TaxRate = 0m };
            db.MenuItems.Add(thali);
            db.SaveChanges();
            return new Setup(f, thali.Id);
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

        private static async Task<string> Refused(HttpResponseMessage response)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.StatusCode == HttpStatusCode.BadRequest, $"expected 400, got {(int)response.StatusCode}: {body}");
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.GetProperty("message").GetString()!;
        }

        private static async Task<int> Order(Setup s, string? phone = null)
        {
            var response = await As(s.F, "cashier").PostAsync("/api/orders", Json(new
            {
                orderType = "Takeaway",
                customerName = "Meena",
                customerPhone = phone,
                items = new object[] { new { menuItemId = s.ThaliId, quantity = 2 } },
                clientOrderId = Guid.NewGuid()
            }));
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            return (await Read(response)).GetProperty("orderId").GetInt32();
        }

        private static Task<HttpResponseMessage> MakeBill(Setup s, int orderId, object body, string role = "cashier") =>
            As(s.F, role).PostAsync($"/api/orders/{orderId}/bill", Json(body));

        private static async Task<JsonElement> Billed(Setup s, int orderId, object body, string role = "cashier")
        {
            var response = await MakeBill(s, orderId, body, role);
            Assert.True(response.StatusCode == HttpStatusCode.Created, await response.Content.ReadAsStringAsync());
            return await Read(response);
        }

        private static int AddCoupon(Setup s, string code, CouponKind kind = CouponKind.Percent, decimal value = 10m, decimal? minBill = null,
            decimal? maxDiscount = null, DateOnly? from = null, DateOnly? to = null, int? maxUses = null, int used = 0, bool active = true, int tenant = 1)
        {
            using var scope = s.F.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            // Saving stamps the current restaurant on new rows, so set it first for another restaurant's coupon.
            db.CurrentTenantId = tenant;
            var coupon = new Coupon
            {
                TenantId = tenant, Code = code, Kind = kind, Value = value, MinBill = minBill, MaxDiscount = maxDiscount,
                ValidFrom = from, ValidTo = to, MaxUses = maxUses, UsedCount = used, Active = active
            };
            db.Coupons.Add(coupon);
            db.SaveChanges();
            return coupon.Id;
        }

        private static int UsedCount(Setup s, int couponId)
        {
            using var scope = s.F.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return db.Coupons.IgnoreQueryFilters().AsNoTracking().Single(c => c.Id == couponId).UsedCount;
        }

        private static async Task GuestInGroup(Setup s, string phone, decimal percent, string groupName = "Staff")
        {
            var manager = As(s.F, "manager");
            var group = await manager.PostAsync("/api/offers/groups", Json(new { name = groupName, discountPercent = percent }));
            Assert.Equal(HttpStatusCode.Created, group.StatusCode);
            var groupId = (await Read(group)).GetProperty("id").GetInt32();
            var guest = await As(s.F, "cashier").PostAsync("/api/customers", Json(new { name = "Asha", phone, consent = true }));
            Assert.Equal(HttpStatusCode.Created, guest.StatusCode);
            var guestId = (await Read(guest)).GetProperty("id").GetInt32();
            Assert.Equal(HttpStatusCode.OK, (await manager.PutAsync($"/api/offers/guests/{guestId}/group", Json(new { groupId }))).StatusCode);
        }

        private static async Task<HttpResponseMessage> PayAll(Setup s, JsonElement bill) =>
            await As(s.F, "cashier").PostAsync($"/api/bills/{bill.GetProperty("id").GetInt32()}/payments",
                Json(new { method = "cash", amount = bill.GetProperty("total").GetDecimal(), version = bill.GetProperty("version").GetInt32() }));

        [Fact]
        public async Task PercentCoupon_TakesItsShare_WhateverTheCase()
        {
            var s = Build();
            AddCoupon(s, "SAVE10", from: Today.AddDays(-2), to: Today.AddDays(2));
            var bill = await Billed(s, await Order(s), new { couponCode = " save10 " });
            Assert.Equal(50m, bill.GetProperty("discount").GetDecimal());
            Assert.Equal(450m, bill.GetProperty("total").GetDecimal());
            Assert.Equal("SAVE10", bill.GetProperty("couponCode").GetString());
            Assert.Equal(JsonValueKind.Null, bill.GetProperty("customerGroupName").ValueKind);
        }

        [Fact]
        public async Task AmountCoupon_AndCapOnAPercentCoupon()
        {
            var s = Build();
            AddCoupon(s, "FLAT80", CouponKind.Amount, 80m);
            AddCoupon(s, "HALF", CouponKind.Percent, 50m, maxDiscount: 100m);
            var flat = await Billed(s, await Order(s), new { couponCode = "FLAT80" });
            Assert.Equal(80m, flat.GetProperty("discount").GetDecimal());
            Assert.Equal(420m, flat.GetProperty("total").GetDecimal());
            var half = await Billed(s, await Order(s), new { couponCode = "HALF" });
            Assert.Equal(100m, half.GetProperty("discount").GetDecimal());
            Assert.Equal(400m, half.GetProperty("total").GetDecimal());
        }

        [Fact]
        public async Task BadCoupons_AreRefused_WithClearMessages()
        {
            var s = Build();
            AddCoupon(s, "THEIRS1", tenant: 2);
            AddCoupon(s, "OLD1", to: Today.AddDays(-2));
            AddCoupon(s, "SOON1", from: Today.AddDays(2));
            AddCoupon(s, "OFF1", active: false);
            AddCoupon(s, "BIG600", minBill: 600m);
            AddCoupon(s, "GONE2", maxUses: 2, used: 2);
            var orderId = await Order(s);

            Assert.Equal("Coupon NOPE1 is not valid.", await Refused(await MakeBill(s, orderId, new { couponCode = "nope1" })));
            Assert.Equal("Coupon THEIRS1 is not valid.", await Refused(await MakeBill(s, orderId, new { couponCode = "THEIRS1" })));
            Assert.StartsWith("Coupon OLD1 ended on ", await Refused(await MakeBill(s, orderId, new { couponCode = "OLD1" })));
            Assert.StartsWith("Coupon SOON1 starts on ", await Refused(await MakeBill(s, orderId, new { couponCode = "SOON1" })));
            Assert.Equal("Coupon OFF1 is turned off.", await Refused(await MakeBill(s, orderId, new { couponCode = "OFF1" })));
            Assert.Equal("Coupon BIG600 needs a bill of at least 600 rupees.", await Refused(await MakeBill(s, orderId, new { couponCode = "BIG600" })));
            Assert.Equal("Coupon GONE2 has no uses left.", await Refused(await MakeBill(s, orderId, new { couponCode = "GONE2" })));

            // Nothing was billed: the same order can still be billed without a coupon.
            Assert.Equal(HttpStatusCode.NotFound, (await As(s.F, "cashier").GetAsync($"/api/orders/{orderId}/bill")).StatusCode);
            Assert.Equal(0m, (await Billed(s, orderId, new { })).GetProperty("discount").GetDecimal());
        }

        [Fact]
        public async Task CouponThatMakesTheBillFree_IsRefused()
        {
            var s = Build();
            AddCoupon(s, "ALL100", CouponKind.Percent, 100m);
            AddCoupon(s, "FLAT900", CouponKind.Amount, 900m);
            var orderId = await Order(s);
            Assert.Contains("cannot make the whole bill free", await Refused(await MakeBill(s, orderId, new { couponCode = "ALL100" })));
            Assert.Contains("cannot make the whole bill free", await Refused(await MakeBill(s, orderId, new { couponCode = "FLAT900" })));
        }

        [Fact]
        public async Task TwoDiscountsAtOnce_AreRefused()
        {
            var s = Build();
            AddCoupon(s, "SAVE10");
            var orderId = await Order(s, "9825012345");
            var category = 0;
            using (var scope = s.F.Services.CreateScope())
                category = scope.ServiceProvider.GetRequiredService<AppDbContext>().MenuCategories.Single(c => c.Name == "Meals").Id;

            Assert.Equal(OfferDiscounts.OneDiscountMessage, await Refused(await MakeBill(s, orderId, new { couponCode = "SAVE10", discountPercent = 5m })));
            Assert.Equal(OfferDiscounts.OneDiscountMessage, await Refused(await MakeBill(s, orderId, new { couponCode = "SAVE10", discountAmount = 20m })));
            Assert.Equal(OfferDiscounts.OneDiscountMessage, await Refused(await MakeBill(s, orderId, new { couponCode = "SAVE10", useGroupDiscount = true })));
            Assert.Equal(OfferDiscounts.OneDiscountMessage, await Refused(await MakeBill(s, orderId, new { useGroupDiscount = true, discountPercent = 5m })));
            Assert.Equal(OfferDiscounts.OneDiscountMessage, await Refused(await MakeBill(s, orderId, new { couponCode = "SAVE10", discountCategoryId = category, discountPercent = 10m, discountReason = "Festival" })));
        }

        [Fact]
        public async Task GroupDiscount_ForAGroupedGuest()
        {
            var s = Build();
            await GuestInGroup(s, "9825012345", 15m);
            var bill = await Billed(s, await Order(s, "+91 98250 12345"), new { useGroupDiscount = true });
            Assert.Equal(75m, bill.GetProperty("discount").GetDecimal());
            Assert.Equal(425m, bill.GetProperty("total").GetDecimal());
            Assert.Equal("Staff", bill.GetProperty("customerGroupName").GetString());
            Assert.Equal(15m, bill.GetProperty("customerGroupPercent").GetDecimal());
            Assert.Equal(JsonValueKind.Null, bill.GetProperty("couponCode").ValueKind);

            // Removing the group chip: the same guest's next bill without the group discount.
            Assert.Equal(0m, (await Billed(s, await Order(s, "9825012345"), new { useGroupDiscount = false })).GetProperty("discount").GetDecimal());
        }

        [Fact]
        public async Task GroupDiscount_IsRefused_WithoutAGroupedGuest()
        {
            var s = Build();
            await GuestInGroup(s, "9825012345", 0m, "No discount");
            Assert.Contains("Add the guest's mobile number", await Refused(await MakeBill(s, await Order(s), new { useGroupDiscount = true })));
            Assert.Equal("This guest is not in a customer group.", await Refused(await MakeBill(s, await Order(s, "9825099999"), new { useGroupDiscount = true })));
            Assert.Equal("The group No discount has no discount.", await Refused(await MakeBill(s, await Order(s, "9825012345"), new { useGroupDiscount = true })));
        }

        [Fact]
        public async Task OwnerSetOffers_SkipTheCashierLimit()
        {
            var s = Build();
            Assert.Equal(HttpStatusCode.OK, (await As(s.F, "admin").PutAsync("/api/admin/discount-limit", Json(new { cashierMaxDiscountPercent = 5m }))).StatusCode);
            AddCoupon(s, "TWENTY", CouponKind.Percent, 20m);
            await GuestInGroup(s, "9825012345", 25m);
            // The cashier's own 20% is above the limit and needs a manager.
            Assert.Equal(HttpStatusCode.Forbidden, (await MakeBill(s, await Order(s), new { discountPercent = 20m })).StatusCode);
            Assert.Equal(100m, (await Billed(s, await Order(s), new { couponCode = "TWENTY" })).GetProperty("discount").GetDecimal());
            Assert.Equal(125m, (await Billed(s, await Order(s, "9825012345"), new { useGroupDiscount = true })).GetProperty("discount").GetDecimal());
        }

        [Fact]
        public async Task Use_IsCountedWhenPaid_AndGivenBackWhenVoided()
        {
            var s = Build();
            var couponId = AddCoupon(s, "USE5", maxUses: 5);
            var bill = await Billed(s, await Order(s), new { couponCode = "USE5" });
            Assert.Equal(0, UsedCount(s, couponId));

            var paid = await PayAll(s, bill);
            Assert.True(paid.IsSuccessStatusCode, await paid.Content.ReadAsStringAsync());
            var paidBill = await Read(paid);
            Assert.Equal("Paid", paidBill.GetProperty("status").GetString());
            Assert.Equal(1, UsedCount(s, couponId));

            var voided = await As(s.F, "manager").PostAsync($"/api/bills/{bill.GetProperty("id").GetInt32()}/void",
                Json(new { reason = "Wrong coupon", version = paidBill.GetProperty("version").GetInt32() }));
            Assert.True(voided.IsSuccessStatusCode, await voided.Content.ReadAsStringAsync());
            Assert.Equal(0, UsedCount(s, couponId));

            // An unpaid bill never took a use, so voiding it gives nothing back.
            var unpaid = await Billed(s, await Order(s), new { couponCode = "USE5" });
            Assert.True((await As(s.F, "manager").PostAsync($"/api/bills/{unpaid.GetProperty("id").GetInt32()}/void",
                Json(new { reason = "Guest left", version = unpaid.GetProperty("version").GetInt32() }))).IsSuccessStatusCode);
            Assert.Equal(0, UsedCount(s, couponId));
        }

        [Fact]
        public async Task LastUse_GoesToTheFirstBillPaid()
        {
            var s = Build();
            var couponId = AddCoupon(s, "LAST1", maxUses: 1);
            var first = await Billed(s, await Order(s), new { couponCode = "LAST1" });
            var second = await Billed(s, await Order(s), new { couponCode = "LAST1" });

            Assert.True((await PayAll(s, first)).IsSuccessStatusCode);
            Assert.Equal("Coupon LAST1 has no uses left. Void this bill and make it again without the coupon.", await Refused(await PayAll(s, second)));
            Assert.Equal(1, UsedCount(s, couponId));
            var still = await Read(await As(s.F, "cashier").GetAsync($"/api/bills/{second.GetProperty("id").GetInt32()}"));
            Assert.Equal("Unpaid", still.GetProperty("status").GetString());
            Assert.Equal(0, still.GetProperty("payments").GetArrayLength());
        }

        [Fact]
        public async Task OffersOff_CouponOnABillIsRefused()
        {
            var s = Build();
            AddCoupon(s, "SAVE10");
            using (var scope = s.F.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.Tenants.IgnoreQueryFilters().Single(t => t.Id == 1).Capabilities =
                    TenantCapabilities.ToJson(Capabilities.Keys.Where(k => k != Capabilities.Offers));
                db.SaveChanges();
            }
            Assert.Equal(CapabilityFilter.Message(Capabilities.Offers), await Refused(await MakeBill(s, await Order(s), new { couponCode = "SAVE10" })));
        }

        [Fact]
        public async Task CouponCheck_GivesTheDiscountOrTheReason()
        {
            var s = Build();
            AddCoupon(s, "SAVE10");
            AddCoupon(s, "OFF", active: false);
            var order = await Order(s);
            var till = As(s.F, "cashier");

            var ok = await till.GetAsync($"/api/offers/coupon-check?orderId={order}&code=save10");
            Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
            var body = await Read(ok);
            Assert.Equal("SAVE10", body.GetProperty("code").GetString());
            Assert.Equal(50m, body.GetProperty("discount").GetDecimal());

            Assert.Equal("Coupon NOPE1 is not valid.", await Refused(await till.GetAsync($"/api/offers/coupon-check?orderId={order}&code=NOPE1")));
            Assert.Equal("Coupon OFF is turned off.", await Refused(await till.GetAsync($"/api/offers/coupon-check?orderId={order}&code=OFF")));
            Assert.Equal("Enter a coupon code.", await Refused(await till.GetAsync($"/api/offers/coupon-check?orderId={order}&code=%20")));
            Assert.Equal(HttpStatusCode.NotFound, (await till.GetAsync("/api/offers/coupon-check?orderId=99999&code=SAVE10")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await till.GetAsync("/api/offers/coupon-check?code=SAVE10")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(s.F, "kitchen").GetAsync($"/api/offers/coupon-check?orderId={order}&code=SAVE10")).StatusCode);
            // Checking never uses up a coupon.
            var once = AddCoupon(s, "ONCE", maxUses: 1);
            Assert.True((await till.GetAsync($"/api/offers/coupon-check?orderId={order}&code=ONCE")).IsSuccessStatusCode);
            Assert.True((await till.GetAsync($"/api/offers/coupon-check?orderId={order}&code=ONCE")).IsSuccessStatusCode);
            Assert.Equal(0, UsedCount(s, once));
        }
    }
}
