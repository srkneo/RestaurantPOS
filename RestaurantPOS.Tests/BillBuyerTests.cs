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
    // GST1a1: customer GST details on a bill (GSTIN, name, address, SAC 996331) and the Rs 50,000 name-and-address rule.
    public class BillBuyerTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string OwnGstin = "24ABCDE1234F1Z5";
        private const string BuyerGstin = "27AAACC1206D1ZM";
        private const string BadGstin = "Enter a valid 15-character GSTIN, e.g. 24AAACC1206D1ZM.";
        private const string NeedsNameAndAddress = "A bill with the customer's GSTIN needs their name and address.";
        private readonly WebApplicationFactory<Program> _factory;

        public BillBuyerTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private record Setup(WebApplicationFactory<Program> Factory, int BillId, int OtherTenantBillId);

        // Business 1 with one bill (tax mode, taxable value and status chosen by the test) and an unpaid bill of another business.
        private Setup Build(TaxMode mode = TaxMode.Regular, decimal taxable = 200m, BillStatus status = BillStatus.Unpaid)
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
            var category = new MenuCategory { Name = "GST1a1", SortOrder = 1 };
            db.MenuCategories.Add(category);
            db.SaveChanges();
            var item = new MenuItem { Name = "Banquet thali", Price = taxable, Category = "GST1a1", CategoryId = category.Id, TaxRate = 5m };
            db.MenuItems.Add(item);
            db.SaveChanges();

            var order = new KitchenOrder { OrderType = OrderType.Takeaway, TokenNumber = 1, Status = OrderStatus.Received };
            order.Items.Add(new OrderItem { MenuItemId = item.Id, ItemName = item.Name, Quantity = 1, UnitPrice = item.Price });
            db.KitchenOrders.Add(order);
            db.SaveChanges();
            var half = mode == TaxMode.Regular ? BillCalculator.Paise(taxable * 0.025m) : 0m;
            var bill = new Bill
            {
                KitchenOrderId = order.Id, InvoiceNumber = "INV/26-27/000001", FinancialYear = 2026, Sequence = 1,
                BusinessDate = new DateOnly(2026, 12, 1), TaxMode = mode, ItemsTotal = taxable, TaxableValue = taxable, Cgst = half, Sgst = half,
                Total = taxable + half + half, OrderLabel = "Takeaway", TokenNumber = 1, Status = status,
                Gstin = mode == TaxMode.None ? null : OwnGstin,
            };
            if (status == BillStatus.Void)
            {
                bill.VoidReason = "Wrong table";
                bill.VoidedAt = DateTime.UtcNow;
            }
            if (status == BillStatus.Paid) bill.PaidAt = DateTime.UtcNow;
            db.Bills.Add(bill);

            var otherTenant = new Tenant { Name = "Other Biz", IsActive = true };
            db.Tenants.Add(otherTenant);
            db.SaveChanges();
            var otherOutlet = new Outlet { TenantId = otherTenant.Id, Name = "Main" };
            db.Outlets.Add(otherOutlet);
            db.SaveChanges();
            db.CurrentTenantId = otherTenant.Id;
            db.CurrentOutletId = otherOutlet.Id;
            var otherOrder = new KitchenOrder { OrderType = OrderType.Takeaway, TokenNumber = 1, CustomerName = "Other", Status = OrderStatus.Received };
            db.KitchenOrders.Add(otherOrder);
            db.SaveChanges();
            var otherBill = new Bill
            {
                KitchenOrderId = otherOrder.Id, InvoiceNumber = "INV/26-27/000001", FinancialYear = 2026, Sequence = 1,
                BusinessDate = new DateOnly(2026, 12, 1), TaxMode = TaxMode.Regular, ItemsTotal = 50m, TaxableValue = 50m, Total = 50m,
                OrderLabel = "Takeaway", TokenNumber = 1, Gstin = OwnGstin,
            };
            db.Bills.Add(otherBill);
            db.SaveChanges();

            return new Setup(f, bill.Id, otherBill.Id);
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1", string? extraRole = null)
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            if (extraRole != null) client.DefaultRequestHeaders.Add("X-Test-Extra-Role", extraRole);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static Task<HttpResponseMessage> PutBuyer(HttpClient client, int billId, string? gstin, string? name, string? address, int version = 1) =>
            client.PutAsync($"/api/bills/{billId}/buyer", Json(new { gstin, name, address, version }));

        private static async Task<string?> Message(HttpResponseMessage response) => (await Read(response)).GetProperty("message").GetString();

        private static Bill Saved(Setup s, int billId)
        {
            using var scope = s.Factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return db.Bills.IgnoreQueryFilters().AsNoTracking().Single(b => b.Id == billId);
        }

        [Fact]
        public async Task Cashier_SavesCustomerGstin_NameAndAddress_AndTheBillShowsSac996331()
        {
            var s = Build();
            using var _ = s.Factory;
            var res = await PutBuyer(As(s.Factory, "cashier"), s.BillId, " 27aaacc1206d1zm ", " Mehta Traders ", " 12 MG Road, Mumbai ");
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var dto = await Read(res);
            Assert.Equal(BuyerGstin, dto.GetProperty("buyerGstin").GetString());
            Assert.Equal("Mehta Traders", dto.GetProperty("customerName").GetString());
            Assert.Equal("12 MG Road, Mumbai", dto.GetProperty("buyerAddress").GetString());
            Assert.Equal("996331", dto.GetProperty("sac").GetString());
            Assert.Equal(2, dto.GetProperty("version").GetInt32());

            var saved = Saved(s, s.BillId);
            Assert.Equal(BuyerGstin, saved.BuyerGstin);
            Assert.Equal("Mehta Traders", saved.CustomerName);
            Assert.Equal("12 MG Road, Mumbai", saved.BuyerAddress);
            Assert.Equal("INV/26-27/000001", saved.InvoiceNumber);
        }

        [Fact]
        public async Task SupportSession_IsAllowed()
        {
            var s = Build();
            using var _ = s.Factory;
            var res = await PutBuyer(As(s.Factory, "admin", "1", "support"), s.BillId, BuyerGstin, "Mehta Traders", "12 MG Road, Mumbai");
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        }

        [Fact]
        public async Task BillWithoutCustomerGstin_HasNoSac_AndClearingTheGstinRemovesIt()
        {
            var s = Build();
            using var _ = s.Factory;
            var cashier = As(s.Factory, "cashier");
            var plain = await Read(await cashier.GetAsync($"/api/bills/{s.BillId}"));
            Assert.Equal(JsonValueKind.Null, plain.GetProperty("sac").ValueKind);
            Assert.Equal(JsonValueKind.Null, plain.GetProperty("buyerGstin").ValueKind);
            Assert.False(plain.GetProperty("needsBuyerDetails").GetBoolean());

            Assert.Equal(HttpStatusCode.OK, (await PutBuyer(cashier, s.BillId, BuyerGstin, "Mehta Traders", "12 MG Road, Mumbai")).StatusCode);
            var cleared = await PutBuyer(cashier, s.BillId, "", "Mehta Traders", null, version: 2);
            Assert.Equal(HttpStatusCode.OK, cleared.StatusCode);
            var dto = await Read(cleared);
            Assert.Equal(JsonValueKind.Null, dto.GetProperty("buyerGstin").ValueKind);
            Assert.Equal(JsonValueKind.Null, dto.GetProperty("buyerAddress").ValueKind);
            Assert.Equal(JsonValueKind.Null, dto.GetProperty("sac").ValueKind);
            Assert.Equal("Mehta Traders", dto.GetProperty("customerName").GetString());
        }

        [Theory]
        [InlineData("27AAACC1206D1Z", "Mehta Traders", "12 MG Road", BadGstin)]
        [InlineData("99AAACC1206D1ZM", "Mehta Traders", "12 MG Road", BadGstin)]
        [InlineData("27AAACC1206D1XM", "Mehta Traders", "12 MG Road", BadGstin)]
        [InlineData(BuyerGstin, "", "12 MG Road", NeedsNameAndAddress)]
        [InlineData(BuyerGstin, "Mehta Traders", null, NeedsNameAndAddress)]
        [InlineData(OwnGstin, "Mehta Traders", "12 MG Road", "This is your own GSTIN. Enter the customer's GSTIN.")]
        public async Task WrongCustomerGstDetails_AreRefused400_AndNothingIsSaved(string gstin, string? name, string? address, string message)
        {
            var s = Build();
            using var _ = s.Factory;
            var res = await PutBuyer(As(s.Factory, "cashier"), s.BillId, gstin, name, address);
            Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
            Assert.Equal(message, await Message(res));
            var saved = Saved(s, s.BillId);
            Assert.Null(saved.BuyerGstin);
            Assert.Null(saved.BuyerAddress);
            Assert.Equal(1, saved.Version);
        }

        [Fact]
        public async Task TooLongNameOrAddress_IsRefused400()
        {
            var s = Build();
            using var _ = s.Factory;
            var cashier = As(s.Factory, "cashier");
            var longName = await PutBuyer(cashier, s.BillId, null, new string('a', 101), "12 MG Road");
            Assert.Equal(HttpStatusCode.BadRequest, longName.StatusCode);
            Assert.Equal("The name can be at most 100 characters.", await Message(longName));
            var longAddress = await PutBuyer(cashier, s.BillId, null, "Mehta Traders", new string('a', 301));
            Assert.Equal(HttpStatusCode.BadRequest, longAddress.StatusCode);
            Assert.Equal("The address can be at most 300 characters.", await Message(longAddress));
            Assert.Equal(HttpStatusCode.OK, (await PutBuyer(cashier, s.BillId, null, new string('a', 100), new string('b', 300))).StatusCode);
        }

        [Theory]
        [InlineData(BillStatus.Paid, "A paid bill cannot be changed. Make a credit note instead.")]
        [InlineData(BillStatus.Void, "This bill is void.")]
        public async Task PaidOrVoidBill_IsRefused400(BillStatus status, string message)
        {
            var s = Build(status: status);
            using var _ = s.Factory;
            var res = await PutBuyer(As(s.Factory, "cashier"), s.BillId, BuyerGstin, "Mehta Traders", "12 MG Road, Mumbai");
            Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
            Assert.Equal(message, await Message(res));
            Assert.Null(Saved(s, s.BillId).BuyerGstin);
        }

        [Fact]
        public async Task NoGstBill_RefusesACustomerGstin_ButTakesNameAndAddress()
        {
            var s = Build(TaxMode.None);
            using var _ = s.Factory;
            var cashier = As(s.Factory, "cashier");
            var refused = await PutBuyer(cashier, s.BillId, BuyerGstin, "Mehta Traders", "12 MG Road, Mumbai");
            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
            Assert.Equal("This bill has no GST, so a customer GSTIN cannot be added.", await Message(refused));
            var ok = await PutBuyer(cashier, s.BillId, null, "Mehta Traders", "12 MG Road, Mumbai");
            Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
            Assert.Equal(JsonValueKind.Null, (await Read(ok)).GetProperty("sac").ValueKind);
        }

        [Fact]
        public async Task OldVersion_Gives409()
        {
            var s = Build();
            using var _ = s.Factory;
            var res = await PutBuyer(As(s.Factory, "cashier"), s.BillId, BuyerGstin, "Mehta Traders", "12 MG Road, Mumbai", version: 7);
            Assert.Equal(HttpStatusCode.Conflict, res.StatusCode);
            Assert.Null(Saved(s, s.BillId).BuyerGstin);
        }

        [Theory]
        [InlineData("kitchen")]
        [InlineData("waiter")]
        public async Task KitchenAndWaiter_AreRefused403(string role)
        {
            var s = Build();
            using var _ = s.Factory;
            var res = await PutBuyer(As(s.Factory, role), s.BillId, BuyerGstin, "Mehta Traders", "12 MG Road, Mumbai");
            Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
            Assert.Null(Saved(s, s.BillId).BuyerGstin);
        }

        [Fact]
        public async Task AnotherBusinessBill_Gives404_AndIsNotChanged()
        {
            var s = Build();
            using var _ = s.Factory;
            var res = await PutBuyer(As(s.Factory, "cashier"), s.OtherTenantBillId, BuyerGstin, "Mehta Traders", "12 MG Road, Mumbai");
            Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
            Assert.Null(Saved(s, s.OtherTenantBillId).BuyerGstin);
        }

        [Fact]
        public async Task GstBillOf50000OrMore_NeedsNameAndAddressBeforePayment()
        {
            var s = Build(taxable: 50000m);
            using var _ = s.Factory;
            var cashier = As(s.Factory, "cashier");
            var bill = await Read(await cashier.GetAsync($"/api/bills/{s.BillId}"));
            Assert.True(bill.GetProperty("needsBuyerDetails").GetBoolean());
            var total = bill.GetProperty("total").GetDecimal();

            var refused = await cashier.PostAsync($"/api/bills/{s.BillId}/payments", Json(new { method = "Cash", amount = total, version = 1 }));
            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
            Assert.Equal(BillService.LargeBillMessage, await Message(refused));
            Assert.Equal(0m, (await Read(await cashier.GetAsync($"/api/bills/{s.BillId}"))).GetProperty("amountPaid").GetDecimal());

            Assert.Equal(HttpStatusCode.OK, (await PutBuyer(cashier, s.BillId, null, "Ravi Shah", "4 Station Road, Anand")).StatusCode);
            var paid = await cashier.PostAsync($"/api/bills/{s.BillId}/payments", Json(new { method = "Cash", amount = total, version = 2 }));
            Assert.Equal(HttpStatusCode.OK, paid.StatusCode);
            var dto = await Read(paid);
            Assert.Equal("Paid", dto.GetProperty("status").GetString());
            Assert.False(dto.GetProperty("needsBuyerDetails").GetBoolean());
        }

        [Theory]
        [InlineData(TaxMode.Regular, 49999.99)]
        [InlineData(TaxMode.None, 60000)]
        public async Task GstBillBelow50000_OrNoGstBill_PaysWithoutCustomerDetails(TaxMode mode, double taxable)
        {
            var s = Build(mode, (decimal)taxable);
            using var _ = s.Factory;
            var cashier = As(s.Factory, "cashier");
            var bill = await Read(await cashier.GetAsync($"/api/bills/{s.BillId}"));
            Assert.False(bill.GetProperty("needsBuyerDetails").GetBoolean());
            var paid = await cashier.PostAsync($"/api/bills/{s.BillId}/payments",
                Json(new { method = "Cash", amount = bill.GetProperty("total").GetDecimal(), version = 1 }));
            Assert.Equal(HttpStatusCode.OK, paid.StatusCode);
            Assert.Equal("Paid", (await Read(paid)).GetProperty("status").GetString());
        }
    }
}
