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
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // PRN7b: the owner switch Print logo and pictures on bills (off by default, kept by older screens; cashier and manager
    // get 403) and the texts behind a bill's QR codes, which a plain-text print draws with the printer's own QR command.
    public class PRN7bPicturesOnBillTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public PRN7bPicturesOnBillTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private const string Origin = "https://pos.example.com";
        private const string ReviewUrl = "https://g.page/r/prn7b-review";

        private record Setup(WebApplicationFactory<Program> Factory, int PizzaId, int OtherTenantId, int OtherOutletId);

        // Restaurant 1 with Pizza 300, and another business whose outlet already has pictures and the bill QR turned on.
        private Setup Build()
        {
            var dbName = Guid.NewGuid().ToString();
            var f = _factory.WithWebHostBuilder(builder =>
            {
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                    services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                    services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
                });
            });
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var category = new MenuCategory { Name = "Mains", SortOrder = 1 };
            db.MenuCategories.Add(category);
            db.SaveChanges();
            var pizza = new MenuItem { Name = "Pizza", Price = 300m, Category = "Mains", CategoryId = category.Id, TaxRate = 5m };
            db.MenuItems.Add(pizza);
            db.SaveChanges();
            var other = new Tenant
            {
                Name = "Other PRN7b " + dbName[..8],
                IsActive = true,
                OutletType = "restaurant",
                Capabilities = TenantCapabilities.ForType("restaurant"),
            };
            db.Tenants.Add(other);
            db.SaveChanges();
            var otherOutlet = new Outlet { TenantId = other.Id, Name = "Main", Settings = new OutletSettings { BillQrOnBill = true, PicturesOnBill = true }.ToJson() };
            db.Outlets.Add(otherOutlet);
            db.SaveChanges();
            return new Setup(f, pizza.Id, other.Id, otherOutlet.Id);
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1", string outlet = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            client.DefaultRequestHeaders.Add("X-Test-Outlet", outlet);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static string? Text(JsonElement element, string property) =>
            element.GetProperty(property).ValueKind == JsonValueKind.Null ? null : element.GetProperty(property).GetString();

        private static object Settings(bool pictures) => new { taxMode = "None", pricesIncludeTax = true, billPrefix = "INV", picturesOnBill = pictures };

        private static string QrTexts(int billId, string origin = Origin) => $"/api/bills/{billId}/qr-texts?origin={Uri.EscapeDataString(origin)}";

        // An unpaid takeaway bill for one Pizza, made by a cashier of restaurant 1.
        private static async Task<int> MakeBill(Setup s)
        {
            var cashier = As(s.Factory, "cashier");
            var body = new { orderType = "Takeaway", customerName = "Ravi", items = new object[] { new { menuItemId = s.PizzaId, quantity = 1 } }, clientOrderId = Guid.NewGuid() };
            var order = await cashier.PostAsync("/api/orders", Json(body));
            Assert.Equal(HttpStatusCode.OK, order.StatusCode);
            var orderId = (await Read(order)).GetProperty("orderId").GetInt32();
            var bill = await cashier.PostAsync($"/api/orders/{orderId}/bill", Json(new { }));
            Assert.Equal(HttpStatusCode.Created, bill.StatusCode);
            return (await Read(bill)).GetProperty("id").GetInt32();
        }

        private static async Task<bool> PrintSetting(HttpClient client, string property) =>
            (await Read(await client.GetAsync("/api/print-settings"))).GetProperty(property).GetBoolean();

        [Fact]
        public async Task PicturesOnBill_IsOffByDefault_TheOwnerTurnsItOn_AndAnOlderScreenKeepsIt()
        {
            var s = Build();
            using var f = s.Factory;
            var admin = As(f, "admin");
            var cashier = As(f, "cashier");
            Assert.False(await PrintSetting(cashier, "picturesOnBill"));
            Assert.False((await Read(await admin.GetAsync("/api/admin/billing-settings"))).GetProperty("picturesOnBill").GetBoolean());

            var saved = await admin.PutAsync("/api/admin/billing-settings", Json(Settings(true)));
            Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
            Assert.True((await Read(saved)).GetProperty("picturesOnBill").GetBoolean());
            Assert.True(await PrintSetting(cashier, "picturesOnBill"));

            // An older screen that leaves the switch out keeps it.
            var older = await admin.PutAsync("/api/admin/billing-settings", Json(new { taxMode = "None", pricesIncludeTax = true, billPrefix = "INV" }));
            Assert.Equal(HttpStatusCode.OK, older.StatusCode);
            Assert.True((await Read(older)).GetProperty("picturesOnBill").GetBoolean());

            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync("/api/admin/billing-settings", Json(Settings(false)))).StatusCode);
            Assert.False(await PrintSetting(cashier, "picturesOnBill"));
        }

        [Fact]
        public async Task PicturesOnBill_CashierAndManagerGet403_AndNothingChanges()
        {
            var s = Build();
            using var f = s.Factory;

            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").PutAsync("/api/admin/billing-settings", Json(Settings(true)))).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "manager").PutAsync("/api/admin/billing-settings", Json(Settings(true)))).StatusCode);
            Assert.False(await PrintSetting(As(f, "cashier"), "picturesOnBill"));
        }

        [Fact]
        public async Task QrTexts_AreNullWhenNothingIsOn_AndGiveUpiReviewAndBillLinkWhenOn()
        {
            var s = Build();
            using var f = s.Factory;
            var billId = await MakeBill(s);
            var cashier = As(f, "cashier");

            var none = await cashier.GetAsync(QrTexts(billId));
            Assert.Equal(HttpStatusCode.OK, none.StatusCode);
            var off = await Read(none);
            Assert.Null(Text(off, "upi"));
            Assert.Null(Text(off, "feedback"));
            Assert.Null(Text(off, "review"));
            Assert.Null(Text(off, "billLink"));

            var admin = As(f, "admin");
            var billing = new { taxMode = "None", pricesIncludeTax = true, billPrefix = "INV", upiId = "anand@okaxis", billQrOnBill = true };
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync("/api/admin/billing-settings", Json(billing))).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync("/api/admin/review-link", Json(new { reviewUrl = ReviewUrl }))).StatusCode);

            var on = await cashier.GetAsync(QrTexts(billId));
            Assert.Equal(HttpStatusCode.OK, on.StatusCode);
            var texts = await Read(on);
            Assert.StartsWith("upi://pay?pa=anand@okaxis", Text(texts, "upi") ?? "");
            Assert.Equal(ReviewUrl, Text(texts, "review"));
            Assert.StartsWith($"{Origin}/bill/", Text(texts, "billLink") ?? "");
            Assert.Null(Text(texts, "feedback"));
        }

        [Fact]
        public async Task QrTexts_NeedAWebAddress_WaiterGets403_AndAnotherBusinessGets404()
        {
            var s = Build();
            using var f = s.Factory;
            var billId = await MakeBill(s);
            var cashier = As(f, "cashier");

            var bad = await cashier.GetAsync(QrTexts(billId, "javascript:alert(1)"));
            Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
            Assert.Contains("Give the address of this POS, like https://pos.example.com.", await bad.Content.ReadAsStringAsync());
            Assert.Equal(HttpStatusCode.BadRequest, (await cashier.GetAsync($"/api/bills/{billId}/qr-texts")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await cashier.GetAsync(QrTexts(billId + 999))).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "waiter").GetAsync(QrTexts(billId))).StatusCode);

            // The other business has pictures and the bill QR on (its own setting), but the bill is not theirs.
            var other = As(f, "manager", s.OtherTenantId.ToString(), s.OtherOutletId.ToString());
            Assert.True(await PrintSetting(other, "picturesOnBill"));
            Assert.False(await PrintSetting(cashier, "picturesOnBill"));
            Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync(QrTexts(billId))).StatusCode);
        }
    }
}
