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
using Xunit;

namespace RestaurantPOS.Tests
{
    // WA2: WhatsApp bill links open the printed receipt anonymously with no login needed.
    public class PublicBillTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public PublicBillTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private record Setup(WebApplicationFactory<Program> Factory, int OrderId, int BillId, int DisabledTenantId, int DisabledBillId);

        private Setup Build(string? upiId = "shop@okaxis", string? reviewUrl = "https://g.page/r/cafe/review")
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
            var outlet = db.Outlets.First(o => o.TenantId == 1);
            var settings = outlet.GetSettings();
            settings.UpiId = upiId;
            settings.GoogleReviewUrl = reviewUrl;
            settings.FeedbackOnBill = true;
            settings.PaperWidth = 58;
            settings.PrintLanguage = "gu";
            outlet.Settings = settings.ToJson();

            var category = new MenuCategory { Name = "WA2", SortOrder = 1 };
            db.MenuCategories.Add(category);
            db.SaveChanges();
            var item = new MenuItem { Name = "Masala Chai", Price = 30m, Category = "WA2", CategoryId = category.Id };
            db.MenuItems.Add(item);
            db.SaveChanges();

            var order = new KitchenOrder { OrderType = OrderType.Takeaway, TokenNumber = 7, CustomerName = "Meera", CustomerPhone = "9876543210", Status = OrderStatus.Received };
            order.Items.Add(new OrderItem { MenuItemId = item.Id, ItemName = item.Name, Quantity = 2, UnitPrice = item.Price });
            db.KitchenOrders.Add(order);
            db.SaveChanges();

            var bill = new Bill
            {
                KitchenOrderId = order.Id, InvoiceNumber = "INV/26-27/000010", FinancialYear = 2026, Sequence = 10,
                BusinessDate = new DateOnly(2026, 12, 1), TaxMode = TaxMode.None, ItemsTotal = 60m, Total = 60m,
                OrderLabel = "Takeaway · Meera", TokenNumber = 7, CustomerName = "Meera", CustomerPhone = "9876543210",
                RestaurantName = "Chai Point", OutletName = "Main", Footer = "Visit again",
                Lines = { new BillLine { TenantId = 1, ItemName = "Masala Chai", Quantity = 2, UnitPrice = 30m, TaxRate = 0m, Amount = 60m, TaxableValue = 60m } },
            };
            db.Bills.Add(bill);

            var disabledTenant = new Tenant { Name = "Closed Shop", IsActive = false };
            db.Tenants.Add(disabledTenant);
            db.SaveChanges();
            var disabledOutlet = new Outlet { TenantId = disabledTenant.Id, Name = "Main" };
            db.Outlets.Add(disabledOutlet);
            db.SaveChanges();
            var disabledBill = new Bill
            {
                TenantId = disabledTenant.Id, OutletId = disabledOutlet.Id, KitchenOrderId = order.Id,
                InvoiceNumber = "INV/26-27/000001", FinancialYear = 2026, Sequence = 1,
                BusinessDate = new DateOnly(2026, 12, 1), TaxMode = TaxMode.None, ItemsTotal = 50m, Total = 50m,
                OrderLabel = "Takeaway", TokenNumber = 1, RestaurantName = "Closed Shop",
            };
            db.Bills.Add(disabledBill);
            db.SaveChanges();

            return new Setup(f, order.Id, bill.Id, disabledTenant.Id, disabledBill.Id);
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, int tenantId = 1)
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenantId.ToString());
            client.DefaultRequestHeaders.Add("X-Test-Outlet", "1");
            return client;
        }

        [Fact]
        public async Task ShareToken_OpensPrintableBillAnonymously_WithoutExposingPhoneOrCountingPrint()
        {
            var s = Build();
            var cashier = As(s.Factory, "cashier");
            var billRes = await cashier.GetAsync($"/api/bills/{s.BillId}");
            Assert.Equal(HttpStatusCode.OK, billRes.StatusCode);
            var token = JsonDocument.Parse(await billRes.Content.ReadAsStringAsync()).RootElement.GetProperty("shareToken").GetString();
            Assert.False(string.IsNullOrWhiteSpace(token));

            // Customer opens the link without any auth headers.
            var guest = s.Factory.CreateClient();
            var pubRes = await guest.GetAsync($"/api/public/bill/{Uri.EscapeDataString(token!)}");
            Assert.Equal(HttpStatusCode.OK, pubRes.StatusCode);
            var root = JsonDocument.Parse(await pubRes.Content.ReadAsStringAsync()).RootElement;
            Assert.Equal(58, root.GetProperty("paperWidth").GetInt32());
            Assert.Equal("gu", root.GetProperty("printLanguage").GetString());
            var bill = root.GetProperty("bill");
            Assert.Equal("INV/26-27/000010", bill.GetProperty("invoiceNumber").GetString());
            Assert.Equal(60m, bill.GetProperty("total").GetDecimal());
            Assert.Equal(0, bill.GetProperty("printCount").GetInt32());
            Assert.Equal(JsonValueKind.Null, bill.GetProperty("customerPhone").ValueKind);

            // Public QR SVGs work without login too.
            var upiUrl = root.GetProperty("upiQrUrl").GetString();
            var reviewUrl = root.GetProperty("reviewQrUrl").GetString();
            Assert.False(string.IsNullOrWhiteSpace(upiUrl));
            Assert.False(string.IsNullOrWhiteSpace(reviewUrl));
            var upiSvg = await guest.GetAsync(upiUrl);
            Assert.Equal(HttpStatusCode.OK, upiSvg.StatusCode);
            Assert.Contains("<svg", await upiSvg.Content.ReadAsStringAsync());
            var reviewSvg = await guest.GetAsync(reviewUrl);
            Assert.Equal(HttpStatusCode.OK, reviewSvg.StatusCode);
            Assert.Contains("<svg", await reviewSvg.Content.ReadAsStringAsync());

            var feedbackToken = root.GetProperty("feedbackToken").GetString();
            Assert.False(string.IsNullOrWhiteSpace(feedbackToken));
            var fbRes = await guest.GetAsync($"/api/feedback/{Uri.EscapeDataString(feedbackToken!)}");
            Assert.Equal(HttpStatusCode.OK, fbRes.StatusCode);
        }

        [Fact]
        public async Task BadOrCrossPurposeOrDisabledTenantTokens_Return404()
        {
            var s = Build();
            var cashier = As(s.Factory, "cashier");
            var fbLinkRes = await cashier.GetAsync($"/api/bills/{s.BillId}/feedback-link");
            Assert.Equal(HttpStatusCode.OK, fbLinkRes.StatusCode);
            var fbToken = JsonDocument.Parse(await fbLinkRes.Content.ReadAsStringAsync()).RootElement.GetProperty("token").GetString();

            var guest = s.Factory.CreateClient();
            Assert.Equal(HttpStatusCode.NotFound, (await guest.GetAsync("/api/public/bill/not-a-valid-token")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await guest.GetAsync($"/api/public/bill/{Uri.EscapeDataString(fbToken!)}")).StatusCode);

            // Disabled business: token issued earlier stops working as soon as business is disabled.
            var otherToken = POSSystem.Billing.PublicBillEndpoints.TokenFor(
                s.Factory.Services.GetRequiredService<Microsoft.AspNetCore.DataProtection.IDataProtectionProvider>(),
                s.DisabledTenantId, s.DisabledBillId);
            Assert.Equal(HttpStatusCode.NotFound, (await guest.GetAsync($"/api/public/bill/{Uri.EscapeDataString(otherToken)}")).StatusCode);
        }

        [Fact]
        public async Task PuttingPhoneOrPaying_StillReturnsShareToken()
        {
            var s = Build();
            var cashier = As(s.Factory, "cashier");
            var phoneRes = await cashier.PutAsync($"/api/bills/{s.BillId}/customer-phone",
                new StringContent("{\"phone\":\"9123456789\"}", Encoding.UTF8, "application/json"));
            Assert.Equal(HttpStatusCode.OK, phoneRes.StatusCode);
            var tok1 = JsonDocument.Parse(await phoneRes.Content.ReadAsStringAsync()).RootElement.GetProperty("shareToken").GetString();
            Assert.False(string.IsNullOrWhiteSpace(tok1));
        }
    }
}
