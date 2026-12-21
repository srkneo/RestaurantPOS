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
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // GAP02a (Mahesh, 15 Dec 2026): grocery bill numbers count per outlet and start again at 1 every financial year
    // (1 April). The receipt number carries the outlet's bill prefix and the year, like INV/26-27/5, and a return can find
    // last year's bill by its year.
    public class RetailBillNumberTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailBillNumberTests(WebApplicationFactory<Program> factory)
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

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string outlet = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", "1");
            client.DefaultRequestHeaders.Add("X-Test-Outlet", outlet);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response, HttpStatusCode expected = HttpStatusCode.OK)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.StatusCode == expected, $"expected {(int)expected}, got {(int)response.StatusCode}: {body}");
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.Clone();
        }

        // The financial year of today's business day at the default outlet (Asia/Kolkata, day starts at 4 am).
        private static int ThisYear() =>
            RetailBillNumbers.YearOf(BusinessClock.BusinessDate(DateTime.UtcNow, null, BusinessClock.DefaultDayStartHour));

        private static void SetPrefix(WebApplicationFactory<Program> f, string prefix)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            if (db.Tenants.FirstOrDefault(x => x.Id == 1) == null) db.Tenants.Add(new Tenant { Id = 1, Name = "Shree Kirana", IsActive = true });
            var outlet = db.Outlets.IgnoreQueryFilters().FirstOrDefault(o => o.Id == 1);
            if (outlet == null)
            {
                outlet = new Outlet { Id = 1, TenantId = 1, Name = "Main" };
                db.Outlets.Add(outlet);
            }
            var settings = outlet.GetSettings();
            settings.BillPrefix = prefix;
            outlet.Settings = settings.ToJson();
            db.SaveChanges();
        }

        private static async Task<int> AddProduct(HttpClient owner, string name, decimal price)
        {
            var added = await Read(await owner.PostAsync("/api/retail/products",
                Json(new { name, gstRate = 5m, mrp = price, sellingPrice = price, unit = "pack" })), HttpStatusCode.Created);
            return added.GetProperty("id").GetInt32();
        }

        private static async Task<JsonElement> Pay(HttpClient client, int productId, decimal price) =>
            await Read(await client.PostAsync("/api/retail/sales", Json(new { lines = new[] { new { productId, quantity = 1m } }, cash = price })));

        [Fact]
        public void Bill_number_text_and_year_follow_the_April_year()
        {
            Assert.Equal(2026, RetailBillNumbers.YearOf(new DateOnly(2026, 4, 1)));
            Assert.Equal(2025, RetailBillNumbers.YearOf(new DateOnly(2026, 3, 31)));
            Assert.Equal(2026, RetailBillNumbers.YearOf(new DateOnly(2027, 3, 31)));
            Assert.Equal("26-27", RetailBillNumbers.YearText(2026));
            Assert.Equal("99-00", RetailBillNumbers.YearText(2099));
            Assert.Equal("INV/26-27/5", RetailBillNumbers.Text("INV", 2026, 5));
            // No prefix set: INV. A prefix is printed in capitals.
            Assert.Equal("INV/25-26/12", RetailBillNumbers.Text(" ", 2025, 12));
            Assert.Equal("GRC/26-27/1", RetailBillNumbers.Text("grc", 2026, 1));
            // GST allows 16 letters: the longest prefix with a six-digit count still fits.
            Assert.True(RetailBillNumbers.Text("ABC", 2026, 999999).Length <= 16);
        }

        [Fact]
        public async Task Each_outlet_counts_its_own_bills_and_the_number_carries_the_year()
        {
            using var f = Build();
            SetPrefix(f, "GRC");
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap", 40m);
            var year = ThisYear();
            var yy = RetailBillNumbers.YearText(year);

            var first = await Pay(owner, soap, 40m);
            Assert.Equal(1, first.GetProperty("number").GetInt32());
            Assert.Equal($"GRC/{yy}/1", first.GetProperty("billNo").GetString());
            Assert.Equal(year, first.GetProperty("year").GetInt32());
            var second = await Pay(As(f, "cashier"), soap, 40m);
            Assert.Equal(2, second.GetProperty("number").GetInt32());
            Assert.Equal($"GRC/{yy}/2", second.GetProperty("billNo").GetString());

            // A held bill has no number yet (negative).
            var held = await Read(await owner.PostAsync("/api/retail/sales", Json(new { lines = new[] { new { productId = soap, quantity = 1m } }, hold = true })));
            Assert.Equal(JsonValueKind.Null, held.GetProperty("number").ValueKind);
            Assert.Equal(JsonValueKind.Null, held.GetProperty("billNo").ValueKind);
            Assert.Equal(JsonValueKind.Null, held.GetProperty("year").ValueKind);

            // Another outlet of the same business starts at 1 with its own prefix (none set: INV).
            var otherOutlet = await Pay(As(f, "admin", outlet: "2"), soap, 40m);
            Assert.Equal(1, otherOutlet.GetProperty("number").GetInt32());
            Assert.Equal($"INV/{yy}/1", otherOutlet.GetProperty("billNo").GetString());
            // ...and this outlet carries on from 2, not from the other outlet's count.
            var third = await Pay(owner, soap, 40m);
            Assert.Equal(3, third.GetProperty("number").GetInt32());

            // Paying the held bill gives it the next number; reading a bill again shows the same bill number.
            var heldPaid = await Read(await owner.PostAsync("/api/retail/sales", Json(new
            {
                heldSaleId = held.GetProperty("id").GetInt32(), lines = new[] { new { productId = soap, quantity = 1m } }, cash = 40m,
            })));
            Assert.Equal($"GRC/{yy}/4", heldPaid.GetProperty("billNo").GetString());
            var again = await Read(await owner.GetAsync($"/api/retail/sales/{first.GetProperty("id").GetInt32()}"));
            Assert.Equal($"GRC/{yy}/1", again.GetProperty("billNo").GetString());

            // Returns at outlet 1 find bill 1 of outlet 1, with its bill number.
            var found = await Read(await owner.GetAsync("/api/retail/returns/bill/1"));
            Assert.Equal(first.GetProperty("id").GetInt32(), found.GetProperty("saleId").GetInt32());
            Assert.Equal($"GRC/{yy}/1", found.GetProperty("billNo").GetString());
            Assert.Equal(year, found.GetProperty("year").GetInt32());
        }

        [Fact]
        public async Task A_new_year_starts_again_at_1_and_last_years_bill_is_found_by_its_year()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap", 40m);
            var year = ThisYear();
            var last = year - 1;
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                RetailSale Old(int number, int? fy, string? billNo) => new()
                {
                    Number = number, FinancialYear = fy, BillNo = billNo, Status = RetailSale.Paid, Gross = 40m, MrpTotal = 40m, Total = 40m,
                    Cash = 40m, PaidAt = DateTime.UtcNow.AddDays(-300),
                    Lines =
                    {
                        new RetailSaleLine
                        {
                            Position = 1, RetailProductId = soap, Name = "Lifebuoy Soap", Unit = "pack", GstRate = 5m, Quantity = 1m,
                            Mrp = 40m, Price = 40m, Total = 40m, Taxable = 38.10m, Tax = 1.90m,
                        },
                    },
                };
                // Bill 7 of last year, and bill 3 paid before bill years were kept.
                db.RetailSales.Add(Old(7, last, RetailBillNumbers.Text("INV", last, 7)));
                db.RetailSales.Add(Old(3, null, null));
                db.SaveChanges();
            }

            // The new year's first bill is 1, not 8.
            var first = await Pay(owner, soap, 40m);
            Assert.Equal(1, first.GetProperty("number").GetInt32());
            Assert.Equal($"INV/{RetailBillNumbers.YearText(year)}/1", first.GetProperty("billNo").GetString());

            const string missing = "No paid grocery bill has this number at this shop.";
            // A number alone is this year's bill (negative: last year's 7 needs its year).
            var notThisYear = await Read(await owner.GetAsync("/api/retail/returns/bill/7"), HttpStatusCode.NotFound);
            Assert.Equal(missing, notThisYear.GetProperty("message").GetString());
            var lastYears = await Read(await owner.GetAsync($"/api/retail/returns/bill/7?year={last}"));
            Assert.Equal($"INV/{RetailBillNumbers.YearText(last)}/7", lastYears.GetProperty("billNo").GetString());
            Assert.Equal(last, lastYears.GetProperty("year").GetInt32());

            // A bill from before years were kept is found by its number alone, and not under a year (negative).
            var old = await Read(await owner.GetAsync("/api/retail/returns/bill/3"));
            Assert.Equal(JsonValueKind.Null, old.GetProperty("billNo").ValueKind);
            Assert.Equal(HttpStatusCode.NotFound, (await owner.GetAsync($"/api/retail/returns/bill/3?year={year}")).StatusCode);

            // Negative: a year with no such bill, and another outlet asking for last year's bill.
            Assert.Equal(HttpStatusCode.NotFound, (await owner.GetAsync("/api/retail/returns/bill/7?year=1990")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "admin", outlet: "2").GetAsync($"/api/retail/returns/bill/7?year={last}")).StatusCode);

            // Goods come back from last year's bill when the year is given; without it nothing is saved (negative).
            var back = Json(new { lines = new[] { new { position = 1, quantity = 1m } }, refund = "cash", reason = "Damaged" });
            Assert.Equal(HttpStatusCode.NotFound, (await owner.PostAsync("/api/retail/returns/bill/7", back)).StatusCode);
            var saved = await Read(await owner.PostAsync($"/api/retail/returns/bill/7?year={last}",
                Json(new { lines = new[] { new { position = 1, quantity = 1m } }, refund = "cash", reason = "Damaged" })), HttpStatusCode.Created);
            Assert.Equal(7, saved.GetProperty("saleNumber").GetInt32());
            Assert.Equal(40m, saved.GetProperty("amount").GetDecimal());
            var after = await Read(await owner.GetAsync($"/api/retail/returns/bill/7?year={last}"));
            Assert.Equal(0m, after.GetProperty("lines")[0].GetProperty("left").GetDecimal());
            // This year's bill 1 is untouched.
            var thisYears = await Read(await owner.GetAsync("/api/retail/returns/bill/1"));
            Assert.Equal(1m, thisYears.GetProperty("lines")[0].GetProperty("left").GetDecimal());
        }
    }
}
