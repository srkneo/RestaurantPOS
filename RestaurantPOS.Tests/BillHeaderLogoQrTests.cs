using System;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.DataProtection;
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
    // BILL1b1: the owner's bill header (at most 2 lines of 48 characters) is copied onto each bill, the logo prints only when
    // the owner turns it on and a logo exists, and the printed bill can carry a QR of its signed WhatsApp bill link.
    public class BillHeaderLogoQrTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public BillHeaderLogoQrTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private const string Origin = "https://pos.example.com";
        private const string HeaderMessage = "The bill header can have at most 2 lines of 48 characters.";
        private static readonly byte[] Png = { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52 };

        private record Setup(WebApplicationFactory<Program> Factory, int PizzaId, int OtherTenantId, int OtherOutletId);

        // Restaurant 1 with Pizza 300, and another business whose outlet already has the bill QR turned on.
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
                Name = "Other BILL1b1 " + dbName[..8],
                IsActive = true,
                OutletType = "restaurant",
                Capabilities = TenantCapabilities.ForType("restaurant"),
            };
            db.Tenants.Add(other);
            db.SaveChanges();
            var otherOutlet = new Outlet { TenantId = other.Id, Name = "Main", Settings = new OutletSettings { BillQrOnBill = true }.ToJson() };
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

        private static object Profile(string? header) => new { restaurantName = "Shree Krishna", outletName = "Main", receiptHeader = header };

        private static object Settings(bool logo, bool qr) => new { taxMode = "None", pricesIncludeTax = true, billPrefix = "INV", logoOnBill = logo, billQrOnBill = qr };

        private static MultipartFormDataContent Upload(byte[] bytes, string fileName, string contentType)
        {
            var file = new ByteArrayContent(bytes);
            file.Headers.ContentType = new MediaTypeHeaderValue(contentType);
            return new MultipartFormDataContent { { file, "file", fileName } };
        }

        private static string QrUrl(int billId, string origin = Origin) => $"/api/bills/{billId}/bill-qr.svg?origin={Uri.EscapeDataString(origin)}";

        // A paid-or-not takeaway bill for one Pizza, made by a cashier of restaurant 1.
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
        public async Task Header_IsSavedWithoutBlankLines_AndCopiedOntoTheBill()
        {
            var s = Build();
            using var f = s.Factory;
            var admin = As(f, "admin");
            var saved = await admin.PutAsync("/api/admin/store", Json(Profile("  Open 8 am - 11 pm \r\n\r\n  Instagram @shreekrishna  ")));
            Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
            Assert.Equal("Open 8 am - 11 pm\nInstagram @shreekrishna", Text(await Read(saved), "receiptHeader"));

            var billId = await MakeBill(s);
            var bill = await Read(await As(f, "cashier").GetAsync($"/api/bills/{billId}"));
            Assert.Equal("Open 8 am - 11 pm\nInstagram @shreekrishna", Text(bill.GetProperty("store"), "header"));

            // A later change does not touch a bill already made (a reprint matches the original); the next bill has the new text.
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync("/api/admin/store", Json(Profile("Now open on Sundays")))).StatusCode);
            var again = await Read(await As(f, "cashier").GetAsync($"/api/bills/{billId}"));
            Assert.Equal("Open 8 am - 11 pm\nInstagram @shreekrishna", Text(again.GetProperty("store"), "header"));
            var next = await Read(await As(f, "cashier").GetAsync($"/api/bills/{await MakeBill(s)}"));
            Assert.Equal("Now open on Sundays", Text(next.GetProperty("store"), "header"));
        }

        [Fact]
        public async Task Header_OverTwoLinesOrOver48Characters_IsRefused_AndTwoFullLinesAreAccepted()
        {
            var s = Build();
            using var f = s.Factory;
            var admin = As(f, "admin");

            var three = await admin.PutAsync("/api/admin/store", Json(Profile("Line one\nLine two\nLine three")));
            Assert.Equal(HttpStatusCode.BadRequest, three.StatusCode);
            Assert.Contains(HeaderMessage, await three.Content.ReadAsStringAsync());

            var tooLong = await admin.PutAsync("/api/admin/store", Json(Profile(new string('A', 49))));
            Assert.Equal(HttpStatusCode.BadRequest, tooLong.StatusCode);
            Assert.Contains(HeaderMessage, await tooLong.Content.ReadAsStringAsync());

            var full = new string('A', 48) + "\n" + new string('B', 48);
            var ok = await admin.PutAsync("/api/admin/store", Json(Profile(full)));
            Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
            Assert.Equal(full, Text(await Read(ok), "receiptHeader"));
        }

        [Fact]
        public async Task Header_ManagerAndCashierCannotChangeIt()
        {
            var s = Build();
            using var f = s.Factory;

            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "manager").PutAsync("/api/admin/store", Json(Profile("Manager text")))).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").PutAsync("/api/admin/store", Json(Profile("Cashier text")))).StatusCode);
            Assert.Null(Text(await Read(await As(f, "admin").GetAsync("/api/admin/store")), "receiptHeader"));
        }

        [Fact]
        public async Task OlderScreenWithoutHeader_KeepsIt_AndBlankTextClearsIt()
        {
            var s = Build();
            using var f = s.Factory;
            var admin = As(f, "admin");
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync("/api/admin/store", Json(Profile("Open 8 am - 11 pm")))).StatusCode);

            var older = await admin.PutAsync("/api/admin/store", Json(new { restaurantName = "Shree Krishna", outletName = "Main" }));
            Assert.Equal(HttpStatusCode.OK, older.StatusCode);
            Assert.Equal("Open 8 am - 11 pm", Text(await Read(older), "receiptHeader"));

            var cleared = await admin.PutAsync("/api/admin/store", Json(Profile("   ")));
            Assert.Equal(HttpStatusCode.OK, cleared.StatusCode);
            Assert.Null(Text(await Read(cleared), "receiptHeader"));
        }

        [Fact]
        public async Task LogoOnBill_IsReadyOnlyWhenTurnedOnAndALogoExists()
        {
            var s = Build();
            using var f = s.Factory;
            var admin = As(f, "admin");
            var cashier = As(f, "cashier");
            Assert.False(await PrintSetting(cashier, "logoOnBill"));

            var saved = await admin.PutAsync("/api/admin/billing-settings", Json(Settings(true, false)));
            Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
            Assert.True((await Read(saved)).GetProperty("logoOnBill").GetBoolean());
            // Turned on, but no logo uploaded yet: nothing to print.
            Assert.False(await PrintSetting(cashier, "logoOnBill"));

            Assert.Equal(HttpStatusCode.NoContent, (await admin.PostAsync("/api/admin/store/logo", Upload(Png, "logo.png", "image/png"))).StatusCode);
            Assert.True(await PrintSetting(cashier, "logoOnBill"));

            // An older screen that leaves the switches out keeps them.
            var older = await admin.PutAsync("/api/admin/billing-settings", Json(new { taxMode = "None", pricesIncludeTax = true, billPrefix = "INV" }));
            Assert.Equal(HttpStatusCode.OK, older.StatusCode);
            Assert.True((await Read(older)).GetProperty("logoOnBill").GetBoolean());
            Assert.False((await Read(older)).GetProperty("billQrOnBill").GetBoolean());
        }

        [Fact]
        public async Task Logo_SvgIsRefused_AndOnlyTheOwnerChangesTheSwitches()
        {
            var s = Build();
            using var f = s.Factory;
            var svg = Encoding.UTF8.GetBytes("<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>");

            var refused = await As(f, "admin").PostAsync("/api/admin/store/logo", Upload(svg, "logo.svg", "image/svg+xml"));
            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
            Assert.Contains("Use a PNG, JPG or WebP image.", await refused.Content.ReadAsStringAsync());
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").PostAsync("/api/admin/store/logo", Upload(Png, "logo.png", "image/png"))).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "manager").PutAsync("/api/admin/billing-settings", Json(Settings(true, true)))).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").PutAsync("/api/admin/billing-settings", Json(Settings(true, true)))).StatusCode);
            Assert.False(await PrintSetting(As(f, "cashier"), "billQrOnBill"));
        }

        [Fact]
        public async Task BillQr_IsAnSvg_OnlyWhenTurnedOn_AndNeedsAWebAddress()
        {
            var s = Build();
            using var f = s.Factory;
            var billId = await MakeBill(s);
            var cashier = As(f, "cashier");

            // Off by default.
            Assert.Equal(HttpStatusCode.NotFound, (await cashier.GetAsync(QrUrl(billId))).StatusCode);
            Assert.False(await PrintSetting(cashier, "billQrOnBill"));

            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").PutAsync("/api/admin/billing-settings", Json(Settings(false, true)))).StatusCode);
            Assert.True(await PrintSetting(cashier, "billQrOnBill"));
            var qr = await cashier.GetAsync(QrUrl(billId));
            Assert.Equal(HttpStatusCode.OK, qr.StatusCode);
            Assert.Equal("image/svg+xml", qr.Content.Headers.ContentType?.MediaType);
            Assert.Contains("<svg", await qr.Content.ReadAsStringAsync());

            var bad = await cashier.GetAsync(QrUrl(billId, "javascript:alert(1)"));
            Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
            Assert.Contains("Give the address of this POS, like https://pos.example.com.", await bad.Content.ReadAsStringAsync());
            Assert.Equal(HttpStatusCode.NotFound, (await cashier.GetAsync(QrUrl(billId + 999))).StatusCode);
        }

        [Fact]
        public async Task BillQr_WaiterGets403_AndAnotherBusinessGets404()
        {
            var s = Build();
            using var f = s.Factory;
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").PutAsync("/api/admin/billing-settings", Json(Settings(false, true)))).StatusCode);
            var billId = await MakeBill(s);

            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "waiter").GetAsync(QrUrl(billId))).StatusCode);
            // The other business has the bill QR turned on too, but the bill is not theirs.
            var other = As(f, "manager", s.OtherTenantId.ToString(), s.OtherOutletId.ToString());
            Assert.True(await PrintSetting(other, "billQrOnBill"));
            Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync(QrUrl(billId))).StatusCode);
        }

        [Fact]
        public async Task PublicBillLink_HasTheLogoOnlyWhenItPrintsOnBills()
        {
            var s = Build();
            using var f = s.Factory;
            var admin = As(f, "admin");
            var billId = await MakeBill(s);
            Assert.Equal(HttpStatusCode.NoContent, (await admin.PostAsync("/api/admin/store/logo", Upload(Png, "logo.png", "image/png"))).StatusCode);
            var token = Uri.EscapeDataString(PublicBillEndpoints.TokenFor(f.Services.GetRequiredService<IDataProtectionProvider>(), 1, billId));
            var guest = f.CreateClient();

            var off = await guest.GetAsync($"/api/public/bill/{token}");
            Assert.Equal(HttpStatusCode.OK, off.StatusCode);
            Assert.Null(Text(await Read(off), "logoUrl"));
            Assert.Equal(HttpStatusCode.NotFound, (await guest.GetAsync($"/api/public/bill/{token}/logo")).StatusCode);

            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync("/api/admin/billing-settings", Json(Settings(true, false)))).StatusCode);
            var on = await Read(await guest.GetAsync($"/api/public/bill/{token}"));
            Assert.Equal($"/api/public/bill/{token}/logo", Text(on, "logoUrl"));
            var logo = await guest.GetAsync($"/api/public/bill/{token}/logo");
            Assert.Equal(HttpStatusCode.OK, logo.StatusCode);
            Assert.Equal("image/png", logo.Content.Headers.ContentType?.MediaType);
            Assert.Equal(Png, await logo.Content.ReadAsByteArrayAsync());
            Assert.Equal(HttpStatusCode.NotFound, (await guest.GetAsync("/api/public/bill/not-a-real-token/logo")).StatusCode);
        }
    }
}
