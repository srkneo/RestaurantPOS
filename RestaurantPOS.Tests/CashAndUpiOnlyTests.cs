using System;
using System.Globalization;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using System.Xml.Linq;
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
    // CARD1: only Cash and UPI are accepted for new payments, refunds and tips, while old card payments stay readable.
    public class CashAndUpiOnlyTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public CashAndUpiOnlyTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private record Setup(WebApplicationFactory<Program> Factory, int NaanId);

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
            var outlet = db.Outlets.Single(o => o.Id == 1);
            var settings = outlet.GetSettings();
            settings.TaxMode = TaxMode.Regular;
            outlet.Gstin = "24ABCDE1234F1Z5";
            outlet.Settings = settings.ToJson();
            var food = new MenuCategory { Name = "Food", SortOrder = 1 };
            db.MenuCategories.Add(food);
            db.SaveChanges();
            var naan = new MenuItem { Name = "Butter Naan", Price = 100m, Category = "Food", CategoryId = food.Id, TaxRate = 5m };
            db.MenuItems.Add(naan);
            db.SaveChanges();
            return new Setup(f, naan.Id);
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role)
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", "1");
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static async Task<JsonElement> CreateBill(Setup s)
        {
            var cashier = As(s.Factory, "cashier");
            var order = await Read(await cashier.PostAsync("/api/orders", Json(new
            {
                orderType = "Takeaway",
                customerName = "Walk-in",
                clientOrderId = Guid.NewGuid().ToString(),
                items = new[] { new { menuItemId = s.NaanId, quantity = 1 } }
            })));
            var bill = await cashier.PostAsync($"/api/orders/{order.GetProperty("orderId").GetInt32()}/bill", Json(new { }));
            Assert.Equal(HttpStatusCode.Created, bill.StatusCode);
            return await Read(bill);
        }

        [Fact]
        public async Task CardPayment_CreditNoteRefund_AndTip_Return400_WhileCashAndUpiWork()
        {
            var s = Build();
            using var f = s.Factory;
            var cashier = As(f, "cashier");
            var manager = As(f, "manager");

            var bill1 = await CreateBill(s);
            var id1 = bill1.GetProperty("id").GetInt32();
            var total1 = bill1.GetProperty("total").GetDecimal();

            var cardPay = await cashier.PostAsync($"/api/bills/{id1}/payments", Json(new { method = "Card", amount = total1, version = 1 }));
            Assert.Equal(HttpStatusCode.BadRequest, cardPay.StatusCode);
            Assert.Contains("Choose Cash or UPI.", await cardPay.Content.ReadAsStringAsync());

            var cardTip = await cashier.PostAsync($"/api/bills/{id1}/tips", Json(new { method = "Card", amount = 20m, waiterName = "Ravi" }));
            Assert.Equal(HttpStatusCode.BadRequest, cardTip.StatusCode);
            Assert.Contains("Choose Cash or UPI.", await cardTip.Content.ReadAsStringAsync());

            Assert.Equal(HttpStatusCode.OK, (await cashier.PostAsync($"/api/bills/{id1}/payments", Json(new { method = "Upi", amount = total1, version = 1 }))).StatusCode);
            Assert.Equal(HttpStatusCode.Created, (await cashier.PostAsync($"/api/bills/{id1}/tips", Json(new { method = "Cash", amount = 20m, waiterName = "Ravi" }))).StatusCode);

            // Credit note on yesterday's paid bill: Card refund is refused; UPI refund works.
            var bill2 = await CreateBill(s);
            var id2 = bill2.GetProperty("id").GetInt32();
            var total2 = bill2.GetProperty("total").GetDecimal();
            Assert.Equal(HttpStatusCode.OK, (await cashier.PostAsync($"/api/bills/{id2}/payments", Json(new { method = "Cash", amount = total2, version = 1 }))).StatusCode);

            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var row = db.Bills.Single(b => b.Id == id2);
                row.BusinessDate = row.BusinessDate.AddDays(-1);
                await db.SaveChangesAsync();
            }

            var cardRefund = await manager.PostAsync($"/api/bills/{id2}/credit-note", Json(new { reason = "Overcharged", refundMethod = "Card", version = 2 }));
            Assert.Equal(HttpStatusCode.BadRequest, cardRefund.StatusCode);
            Assert.Contains("Choose how the money is given back: Cash or UPI.", await cardRefund.Content.ReadAsStringAsync());

            var upiRefund = await manager.PostAsync($"/api/bills/{id2}/credit-note", Json(new { reason = "Overcharged", refundMethod = "Upi", version = 2 }));
            Assert.Equal(HttpStatusCode.Created, upiRefund.StatusCode);
        }

        [Fact]
        public async Task OldCardPayments_StillCountInDayReport_SalesReport_AndTally_WhileZeroCardIsOmitted()
        {
            var s = Build();
            using var f = s.Factory;
            var manager = As(f, "manager");
            var bill = await CreateBill(s);
            var billId = bill.GetProperty("id").GetInt32();
            var total = bill.GetProperty("total").GetDecimal();
            var businessDate = bill.GetProperty("businessDate").GetString()!;

            // Before any card row exists: reports and Tally omit Card completely.
            var cleanDay = await Read(await manager.GetAsync($"/api/reports/day?date={businessDate}"));
            Assert.DoesNotContain(cleanDay.GetProperty("payments").EnumerateArray(), p => p.GetProperty("method").GetString() == "Card");
            var cleanSales = await Read(await manager.GetAsync($"/api/reports/sales?from={businessDate}&to={businessDate}"));
            Assert.DoesNotContain(cleanSales.GetProperty("payments").EnumerateArray(), p => p.GetProperty("method").GetString() == "Card");
            var cleanTally = await (await manager.GetAsync($"/api/reports/tally.xml?from={businessDate}&to={businessDate}")).Content.ReadAsStringAsync();
            Assert.DoesNotContain("Card Collections", cleanTally);

            // Historical Card payment row inserted directly in the DB still counts in reports and Tally.
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var row = db.Bills.Single(b => b.Id == billId);
                row.Payments.Add(new BillPayment { BillId = billId, Method = PaymentMethod.Card, Amount = total, Reference = "OLD-4242" });
                row.Status = BillStatus.Paid;
                await db.SaveChangesAsync();
            }

            var withCardDay = await Read(await manager.GetAsync($"/api/reports/day?date={businessDate}"));
            var cardDay = Assert.Single(withCardDay.GetProperty("payments").EnumerateArray(), p => p.GetProperty("method").GetString() == "Card");
            Assert.Equal(total, cardDay.GetProperty("amount").GetDecimal());
            Assert.Equal(total, withCardDay.GetProperty("amountReceived").GetDecimal());

            var withCardSales = await Read(await manager.GetAsync($"/api/reports/sales?from={businessDate}&to={businessDate}"));
            var cardSales = Assert.Single(withCardSales.GetProperty("payments").EnumerateArray(), p => p.GetProperty("method").GetString() == "Card");
            Assert.Equal(total, cardSales.GetProperty("amount").GetDecimal());

            var xml = XDocument.Parse(await (await manager.GetAsync($"/api/reports/tally.xml?from={businessDate}&to={businessDate}")).Content.ReadAsStringAsync());
            var voucher = Assert.Single(xml.Descendants("VOUCHER"));
            var cardEntry = Assert.Single(voucher.Elements("ALLLEDGERENTRIES.LIST"), e => (string?)e.Element("LEDGERNAME") == TallyExport.CardLedger);
            Assert.Equal(-total, decimal.Parse((string)cardEntry.Element("AMOUNT")!, CultureInfo.InvariantCulture));
            Assert.Equal(0m, voucher.Elements("ALLLEDGERENTRIES.LIST").Sum(e => decimal.Parse((string)e.Element("AMOUNT")!, CultureInfo.InvariantCulture)));
        }
    }
}
