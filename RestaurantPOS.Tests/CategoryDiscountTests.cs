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
using Xunit;

namespace RestaurantPOS.Tests
{
    // CATD1a (Mahesh, 13 Dec 2026): a discount on one category only (10% off drinks), with a reason, before tax.
    public class CategoryDiscountTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public CategoryDiscountTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private record Setup(WebApplicationFactory<Program> F, int TableId, int PaneerId, int ColaId, int MainsId, int DrinksId, int DessertsId);

        // Mains: Paneer Tikka 220 (5% GST). Drinks: Cola 60 (18% GST). Desserts: nothing ordered.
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
            settings.TaxMode = TaxMode.Regular;
            settings.PricesIncludeTax = false;
            outlet.Settings = settings.ToJson();
            outlet.Gstin = "24ABCDE1234F1Z5";
            var mains = new MenuCategory { Name = "Mains", SortOrder = 1 };
            var drinks = new MenuCategory { Name = "Drinks", SortOrder = 2 };
            var desserts = new MenuCategory { Name = "Desserts", SortOrder = 3 };
            db.MenuCategories.AddRange(mains, drinks, desserts);
            var table = new RestaurantTable { TableNumber = "8", QRCodeString = "t1-8", SortOrder = 8 };
            db.RestaurantTables.Add(table);
            db.SaveChanges();
            var paneer = new MenuItem { Name = "Paneer Tikka", Price = 220m, Category = "Mains", CategoryId = mains.Id, TaxRate = 5m };
            var cola = new MenuItem { Name = "Cola", Price = 60m, Category = "Drinks", CategoryId = drinks.Id, TaxRate = 18m };
            db.MenuItems.AddRange(paneer, cola);
            db.SaveChanges();
            return new Setup(f, table.Id, paneer.Id, cola.Id, mains.Id, drinks.Id, desserts.Id);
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

        // 2 x Paneer Tikka (440) + Cola (60) = 500 before tax; takeaway, so each call gets its own order.
        private static async Task<int> Order(Setup s)
        {
            var response = await As(s.F, "cashier").PostAsync("/api/orders", Json(new
            {
                orderType = "Takeaway",
                customerName = "Ravi",
                items = new object[] { new { menuItemId = s.PaneerId, quantity = 2 }, new { menuItemId = s.ColaId, quantity = 1 } },
                clientOrderId = Guid.NewGuid()
            }));
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            return (await Read(response)).GetProperty("orderId").GetInt32();
        }

        private static JsonElement Line(JsonElement bill, string name) =>
            bill.GetProperty("lines").EnumerateArray().Single(l => l.GetProperty("itemName").GetString() == name);

        [Fact]
        public void Calculator_SharesTheDiscountOnlyOverMarkedLines()
        {
            var lines = new[] { new BillLineInput("Paneer", 2, 220m, 5m), new BillLineInput("Cola", 1, 60m, 18m) };
            var t = BillCalculator.Calculate(lines, TaxMode.Regular, false, 6m, null, new[] { false, true });
            Assert.Equal(0m, t.Lines[0].Discount);
            Assert.Equal(6m, t.Lines[1].Discount);
            Assert.Equal(54m, t.Lines[1].TaxableValue);
            Assert.Throws<ArgumentException>(() => BillCalculator.Calculate(lines, TaxMode.Regular, false, 61m, null, new[] { false, true }));
            Assert.Throws<ArgumentException>(() => BillCalculator.Calculate(lines, TaxMode.Regular, false, 1m, null, new[] { true }));
        }

        [Fact]
        public async Task TenPercentOffDrinks_OnlyTheColaLine_TaxAfterTheDiscount()
        {
            var s = Build();
            using var f = s.F;
            var response = await As(f, "cashier").PostAsync($"/api/orders/{await Order(s)}/bill",
                Json(new { discountPercent = 10m, discountCategoryId = s.DrinksId, discountReason = "Happy hour" }));
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            var bill = await Read(response);
            Assert.Equal(6m, bill.GetProperty("discount").GetDecimal());
            Assert.Equal(0m, Line(bill, "Paneer Tikka").GetProperty("discount").GetDecimal());
            var cola = Line(bill, "Cola");
            Assert.Equal(6m, cola.GetProperty("discount").GetDecimal());
            Assert.Equal(54m, cola.GetProperty("taxableValue").GetDecimal());
            Assert.Equal(4.86m, cola.GetProperty("cgst").GetDecimal());
            Assert.Equal("Drinks", bill.GetProperty("discountCategoryName").GetString());
            Assert.Equal(10m, bill.GetProperty("discountCategoryPercent").GetDecimal());
            Assert.Equal("Happy hour", bill.GetProperty("discountReason").GetString());
        }

        [Fact]
        public async Task WholeBillDiscount_IsUnchanged()
        {
            var s = Build();
            using var f = s.F;
            var bill = await Read(await As(f, "cashier").PostAsync($"/api/orders/{await Order(s)}/bill", Json(new { discountPercent = 10m })));
            Assert.Equal(50m, bill.GetProperty("discount").GetDecimal());
            Assert.Equal(44m, Line(bill, "Paneer Tikka").GetProperty("discount").GetDecimal());
            Assert.Equal(6m, Line(bill, "Cola").GetProperty("discount").GetDecimal());
            Assert.Equal(JsonValueKind.Null, bill.GetProperty("discountCategoryName").ValueKind);
        }

        [Fact]
        public async Task RupeesOnACategory_UpToItsValue()
        {
            var s = Build();
            using var f = s.F;
            var cashier = As(f, "cashier");
            var ok = await Read(await cashier.PostAsync($"/api/orders/{await Order(s)}/bill",
                Json(new { discountAmount = 60m, discountCategoryId = s.DrinksId, discountReason = "Spilled drink" })));
            Assert.Equal(60m, ok.GetProperty("discount").GetDecimal());
            Assert.Equal(0m, Line(ok, "Cola").GetProperty("taxableValue").GetDecimal());
            Assert.Equal(JsonValueKind.Null, ok.GetProperty("discountCategoryPercent").ValueKind);

            var tooMuch = await cashier.PostAsync($"/api/orders/{await Order(s)}/bill",
                Json(new { discountAmount = 70m, discountCategoryId = s.DrinksId, discountReason = "Spilled drink" }));
            Assert.Equal(HttpStatusCode.BadRequest, tooMuch.StatusCode);
            Assert.Contains("Drinks", (await Read(tooMuch)).GetProperty("message").GetString());
        }

        [Fact]
        public async Task BadCategoryDiscounts_Are400()
        {
            var s = Build();
            using var f = s.F;
            var cashier = As(f, "cashier");
            var orderId = await Order(s);
            async Task<HttpStatusCode> Try(object body) => (await cashier.PostAsync($"/api/orders/{orderId}/bill", Json(body))).StatusCode;

            // Not on the bill, unknown, no reason, too short or long a reason, no amount, both percent and rupees.
            Assert.Equal(HttpStatusCode.BadRequest, await Try(new { discountPercent = 10m, discountCategoryId = s.DessertsId, discountReason = "Birthday" }));
            Assert.Equal(HttpStatusCode.BadRequest, await Try(new { discountPercent = 10m, discountCategoryId = 999999, discountReason = "Birthday" }));
            Assert.Equal(HttpStatusCode.BadRequest, await Try(new { discountPercent = 10m, discountCategoryId = s.DrinksId }));
            Assert.Equal(HttpStatusCode.BadRequest, await Try(new { discountPercent = 10m, discountCategoryId = s.DrinksId, discountReason = "ab" }));
            Assert.Equal(HttpStatusCode.BadRequest, await Try(new { discountPercent = 10m, discountCategoryId = s.DrinksId, discountReason = new string('x', 101) }));
            Assert.Equal(HttpStatusCode.BadRequest, await Try(new { discountCategoryId = s.DrinksId, discountReason = "Birthday" }));
            Assert.Equal(HttpStatusCode.BadRequest, await Try(new { discountPercent = 10m, discountAmount = 5m, discountCategoryId = s.DrinksId, discountReason = "Birthday" }));
            Assert.Equal(HttpStatusCode.BadRequest, await Try(new { discountPercent = 120m, discountCategoryId = s.DrinksId, discountReason = "Birthday" }));

            // Another business's category.
            var theirs = await As(f, "admin", "2").PostAsync("/api/admin/menu/categories", Json(new { name = "Their drinks", sortOrder = 1 }));
            if (theirs.IsSuccessStatusCode)
            {
                var theirId = (await Read(theirs)).GetProperty("id").GetInt32();
                Assert.Equal(HttpStatusCode.BadRequest, await Try(new { discountPercent = 10m, discountCategoryId = theirId, discountReason = "Birthday" }));
            }

            // Nothing was billed by the refused tries.
            Assert.Equal(HttpStatusCode.Created, (await cashier.PostAsync($"/api/orders/{orderId}/bill", Json(new { }))).StatusCode);
        }

        [Fact]
        public async Task CashierLimit_IsCountedOnTheCategoryValue()
        {
            var s = Build();
            using var f = s.F;
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").PutAsync("/api/admin/discount-limit", Json(new { cashierMaxDiscountPercent = 10m }))).StatusCode);
            var cashier = As(f, "cashier");

            Assert.Equal(HttpStatusCode.Created, (await cashier.PostAsync($"/api/orders/{await Order(s)}/bill",
                Json(new { discountPercent = 10m, discountCategoryId = s.DrinksId, discountReason = "Happy hour" }))).StatusCode);

            // 30 rupees off 60 of drinks is 50%, though it is only 6% of the bill.
            var noPin = await cashier.PostAsync($"/api/orders/{await Order(s)}/bill",
                Json(new { discountAmount = 30m, discountCategoryId = s.DrinksId, discountReason = "Happy hour" }));
            Assert.Equal(HttpStatusCode.Forbidden, noPin.StatusCode);
            Assert.Equal("pin-required", (await Read(noPin)).GetProperty("code").GetString());

            Assert.Equal(HttpStatusCode.Created, (await As(f, "manager").PostAsync($"/api/orders/{await Order(s)}/bill",
                Json(new { discountPercent = 50m, discountCategoryId = s.DrinksId, discountReason = "Happy hour" }))).StatusCode);
        }
    }
}
