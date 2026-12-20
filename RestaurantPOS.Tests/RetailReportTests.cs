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
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // RTL09a: grocery reports. Sales, returns, khata and money in for a range of business days, GST by HSN with returns
    // taken off, top products and the value of the stock on hand. Only owners and managers see them, per outlet.
    public class RetailReportTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailReportTests(WebApplicationFactory<Program> factory)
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

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1", string outlet = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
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

        private static async Task<string> Refused(HttpResponseMessage response) =>
            (await Read(response, HttpStatusCode.BadRequest)).GetProperty("message").GetString()!;

        private static async Task<int> AddProduct(HttpClient owner, string name, string hsn, decimal gst, decimal price, decimal mrp, decimal? cost = null)
        {
            var added = await Read(await owner.PostAsync("/api/retail/products",
                Json(new { name, hsn, gstRate = gst, mrp, sellingPrice = price, costPrice = cost, unit = "pack" })), HttpStatusCode.Created);
            return added.GetProperty("id").GetInt32();
        }

        private static object Line(int product, decimal quantity) => new { productId = product, quantity };

        private static decimal Dec(JsonElement e, string name) => e.GetProperty(name).GetDecimal();

        [Fact]
        public async Task Sales_report_adds_up_bills_returns_khata_money_in_and_gst()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var cashier = As(f, "cashier");
            var soap = await AddProduct(owner, "Lifebuoy Soap", "3401", 5m, 40m, 40m);
            var biscuit = await AddProduct(owner, "Good Day Biscuit", "1905", 18m, 118m, 120m);
            var customer = (await Read(await owner.PostAsync("/api/retail/khata/customers", Json(new { name = "Ramesh Patel", creditLimit = 1000m })), HttpStatusCode.Created))
                .GetProperty("id").GetInt32();

            // 5 soaps for 200 in cash (500 given, 300 back); 2 biscuits for 236 by UPI; a soap and a biscuit (158) on khata.
            var first = await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = new[] { Line(soap, 5m) }, cash = 500m })));
            await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = new[] { Line(biscuit, 2m) }, upi = 236m })));
            await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = new[] { Line(soap, 1m), Line(biscuit, 1m) }, khata = 158m, customerId = customer })));
            // A held bill is not a sale.
            await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = new[] { Line(soap, 1m) }, hold = true })));
            await Read(await cashier.PostAsync($"/api/retail/khata/customers/{customer}/payments", Json(new { amount = 100m, mode = "cash" })));
            await Read(await owner.PostAsync($"/api/retail/returns/bill/{first.GetProperty("number").GetInt32()}",
                Json(new { lines = new[] { new { position = 1, quantity = 1m } }, refund = "cash", reason = "Torn pack" })), HttpStatusCode.Created);

            var report = await Read(await owner.GetAsync("/api/retail/reports/sales"));
            Assert.Equal(3, report.GetProperty("bills").GetInt32());
            Assert.Equal(594m, Dec(report, "sales"));
            Assert.Equal(200m, Dec(report, "cash"));
            Assert.Equal(236m, Dec(report, "upi"));
            Assert.Equal(158m, Dec(report, "khata"));
            Assert.Equal(1, report.GetProperty("returnCount").GetInt32());
            Assert.Equal(40m, Dec(report, "returns"));
            Assert.Equal(40m, Dec(report, "returnCash"));
            Assert.Equal(100m, Dec(report, "khataPaidCash"));
            Assert.Equal(554m, Dec(report, "netSales"));
            Assert.Equal(260m, Dec(report, "cashIn"));
            Assert.Equal(236m, Dec(report, "upiIn"));

            // GST: the returned soap takes its own GST off, so soap is back to the first bill's figures.
            var hsn = report.GetProperty("byHsn").EnumerateArray().ToList();
            Assert.Equal(new[] { "1905", "3401" }, hsn.Select(h => h.GetProperty("hsn").GetString()).ToArray());
            Assert.Equal(300m, Dec(hsn[0], "taxable"));
            Assert.Equal(27m, Dec(hsn[0], "cgst"));
            Assert.Equal(27m, Dec(hsn[0], "sgst"));
            Assert.Equal(190.48m, Dec(hsn[1], "taxable"));
            Assert.Equal(4.76m, Dec(hsn[1], "cgst"));
            Assert.Equal(4.76m, Dec(hsn[1], "sgst"));
            Assert.Equal(200m, Dec(hsn[1], "total"));
            var rates = report.GetProperty("byRate").EnumerateArray().ToList();
            Assert.Equal(new[] { 5m, 18m }, rates.Select(r => Dec(r, "rate")).ToArray());

            var top = report.GetProperty("topProducts").EnumerateArray().ToList();
            Assert.Equal("Good Day Biscuit", top[0].GetProperty("name").GetString());
            Assert.Equal(354m, Dec(top[0], "amount"));
            Assert.Equal(5m, Dec(top[1], "quantity"));
            var day = report.GetProperty("days").EnumerateArray().Single();
            Assert.Equal(3, day.GetProperty("bills").GetInt32());
            Assert.Equal(40m, Dec(day, "returns"));

            var csv = await owner.GetAsync("/api/retail/reports/gst.csv");
            Assert.Equal(HttpStatusCode.OK, csv.StatusCode);
            Assert.Equal("text/csv", csv.Content.Headers.ContentType!.MediaType);
            var text = await csv.Content.ReadAsStringAsync();
            Assert.Contains("HSN,GST rate,Taxable value,CGST,SGST,Total tax,Total", text);
            Assert.Contains("3401,5.00,190.48,4.76,4.76,9.52,200.00", text);
            Assert.Contains("Total,,490.48,31.76,31.76,63.52,554.00", text);
        }

        [Fact]
        public async Task Reports_check_dates_roles_and_keep_each_outlet_apart()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap", "3401", 5m, 40m, 40m);
            await Read(await As(f, "cashier", outlet: "2").PostAsync("/api/retail/sales", Json(new { lines = new[] { Line(soap, 1m) }, cash = 40m })));

            var mine = await Read(await owner.GetAsync("/api/retail/reports/sales"));
            Assert.Equal(0, mine.GetProperty("bills").GetInt32());
            Assert.Empty(mine.GetProperty("byHsn").EnumerateArray());
            Assert.Equal(1, (await Read(await As(f, "manager", outlet: "2").GetAsync("/api/retail/reports/sales"))).GetProperty("bills").GetInt32());

            var past = await Read(await owner.GetAsync("/api/retail/reports/sales?from=2026-11-01&to=2026-11-02"));
            Assert.Equal(2, past.GetProperty("days").GetArrayLength());
            Assert.Equal("2026-11-01", past.GetProperty("from").GetString());
            Assert.Equal(0m, Dec(past, "sales"));

            Assert.Equal(RetailReports.DateMessage, await Refused(await owner.GetAsync("/api/retail/reports/sales?from=15-12-2026")));
            Assert.Equal("The end date is before the start date.", await Refused(await owner.GetAsync("/api/retail/reports/sales?from=2026-11-02&to=2026-11-01")));
            Assert.Equal("Pick at most 92 days.", await Refused(await owner.GetAsync("/api/retail/reports/sales?from=2026-01-01&to=2026-04-30")));
            Assert.Equal(RetailReports.DateMessage, await Refused(await owner.GetAsync("/api/retail/reports/gst.csv?to=yesterday")));
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").GetAsync("/api/retail/reports/sales")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").GetAsync("/api/retail/reports/stock-value")).StatusCode);
        }

        [Fact]
        public async Task Stock_value_counts_only_stock_on_hand_and_flags_missing_cost()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap", "3401", 5m, 40m, 45m, cost: 30m);
            var biscuit = await AddProduct(owner, "Good Day Biscuit", "1905", 18m, 118m, 120m);
            var rice = await AddProduct(owner, "Rice Pack", "1006", 5m, 60m, 65m, cost: 50m);
            await Read(await owner.PostAsync($"/api/retail/stock/{soap}/count", Json(new { counted = 10m })));
            await Read(await owner.PostAsync($"/api/retail/stock/{biscuit}/count", Json(new { counted = 4m })));
            // Rice has no stock, and stock below 0 is not worth anything (negative).
            await Read(await owner.PostAsync("/api/retail/sales", Json(new { lines = new[] { Line(rice, 2m) }, cash = 120m })));

            var value = await Read(await As(f, "manager").GetAsync("/api/retail/reports/stock-value"));
            Assert.Equal(2, value.GetProperty("products").GetInt32());
            Assert.Equal(1, value.GetProperty("noCost").GetInt32());
            Assert.Equal(300m, Dec(value, "costValue"));
            Assert.Equal(872m, Dec(value, "sellingValue"));
            Assert.Equal(930m, Dec(value, "mrpValue"));
        }

        [Fact]
        public void Business_days_follow_the_outlet_clock()
        {
            var zone = BusinessClock.FindZone("Asia/Kolkata");
            // 1 am in India on 16 Dec is still the 15th's business day when the day starts at 4 am.
            Assert.Equal(new DateOnly(2026, 12, 15), RetailReports.DayOf(new DateTime(2026, 12, 15, 19, 30, 0, DateTimeKind.Utc), zone, 4));
            Assert.Equal(new DateOnly(2026, 12, 16), RetailReports.DayOf(new DateTime(2026, 12, 15, 22, 30, 0, DateTimeKind.Utc), zone, 4));
            Assert.Equal(new DateTime(2026, 12, 14, 22, 30, 0, DateTimeKind.Utc), RetailReports.StartOf(new DateOnly(2026, 12, 15), zone, 4));
        }
    }
}
