using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // INT2: two fixed days of one grocery shop on real PostgreSQL, made through the real API (supplier bills, bills with a
    // loose item, an offer, a member discount, khata and split payment, returns, khata money in, a damage and a count) and
    // then moved to fixed times. Every expected figure is worked out by hand in docs/grocery-accuracy-tests.md; change the
    // book and that page together.
    public sealed class GroceryBook : IDisposable
    {
        public const string From = "2026-12-11";
        public const string To = "2026-12-12";
        private static readonly DateOnly Friday = new(2026, 12, 11);
        private static readonly DateOnly Saturday = new(2026, 12, 12);

        public WebApplicationFactory<Program> Factory { get; }
        public Dictionary<string, int> Products { get; } = new();
        public Dictionary<string, JsonElement> Bills { get; } = new();
        public int Customer { get; private set; }

        private GroceryBook(WebApplicationFactory<Program> factory)
        {
            Factory = factory;
        }

        public void Dispose() => Factory.Dispose();

        public static bool DockerMissing(PostgresFixture pg)
        {
            if (pg.Container != null) return false;
            Assert.True(string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CI")), "Docker is required in CI: " + pg.DockerError);
            return true;
        }

        public static string NewDatabase(PostgresFixture pg, string prefix) =>
            new NpgsqlConnectionStringBuilder(pg.Container!.GetConnectionString()) { Database = prefix + "_" + Guid.NewGuid().ToString("N") }.ConnectionString;

        public static WebApplicationFactory<Program> App(WebApplicationFactory<Program> factory, string connection) =>
            factory.WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Development");
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseNpgsql(connection));
                    services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                    services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
                });
            });

        public static async Task<GroceryBook> Open(PostgresFixture pg, WebApplicationFactory<Program> factory, string prefix)
        {
            var book = new GroceryBook(App(factory, NewDatabase(pg, prefix)));
            await book.Fill();
            return book;
        }

        public HttpClient As(string role, int outlet = 1) => As(Factory, role, outlet);

        public static HttpClient As(WebApplicationFactory<Program> factory, string role, int outlet = 1)
        {
            var client = factory.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", "1");
            client.DefaultRequestHeaders.Add("X-Test-Outlet", outlet.ToString());
            return client;
        }

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            var text = await response.Content.ReadAsStringAsync();
            Assert.True(response.IsSuccessStatusCode, $"{(int)response.StatusCode}: {text}");
            using var doc = JsonDocument.Parse(text);
            return doc.RootElement.Clone();
        }

        public static async Task<JsonElement> Get(HttpClient client, string url) => await Read(await client.GetAsync(url));

        private static async Task<JsonElement> Post(HttpClient client, string url, object body) =>
            await Read(await client.PostAsync(url, new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json")));

        // Indian time on a day of the book, as UTC.
        private static DateTime Ist(DateOnly day, int hour, int minute) =>
            DateTime.SpecifyKind(day.ToDateTime(new TimeOnly(hour, minute)).AddMinutes(-330), DateTimeKind.Utc);

        private object Line(string product, decimal quantity) => new { productId = Products[product], quantity };

        private object Bought(string product, decimal quantity, decimal costPrice) => new { productId = Products[product], quantity, costPrice };

        private async Task Fill()
        {
            int second;
            using (var scope = Factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var tenant = await db.Tenants.IgnoreQueryFilters().SingleAsync(t => t.Id == 1);
                tenant.Capabilities = null;
                var shop = await db.Outlets.IgnoreQueryFilters().SingleAsync(o => o.Id == 1);
                (shop.TimeZone, shop.BusinessDayStartHour) = ("Asia/Kolkata", 4);
                var other = new Outlet { TenantId = 1, Name = "Second Shop", TimeZone = "Asia/Kolkata", BusinessDayStartHour = 4 };
                db.Outlets.Add(other);
                await db.SaveChangesAsync();
                second = other.Id;
            }

            var owner = As("admin");
            async Task Product(string name, string hsn, decimal gst, decimal mrp, decimal price, string unit) =>
                Products[name] = (await Post(owner, "/api/retail/products", new { name, hsn, gstRate = gst, mrp, sellingPrice = price, unit })).GetProperty("id").GetInt32();
            await Product("Book Rice", "1006", 5m, 90m, 84m, "kg");
            await Product("Book Biscuit", "1905", 18m, 30m, 29.50m, "pack");
            await Product("Book Soap", "3401", 5m, 42m, 42m, "piece");
            await Product("Book Oil", "1508", 5m, 160m, 157.50m, "pack");
            await Product("Book Milk", "0401", 0m, 33m, 33m, "pack");
            await Post(owner, "/api/retail/offers", new { name = "Soap 2+1", kind = "buyget", productId = Products["Book Soap"], buy = 2, free = 1 });
            var member = (await Post(owner, "/api/retail/discounts", new { name = "Member", percent = 10m })).GetProperty("id").GetInt32();
            Customer = (await Post(owner, "/api/retail/khata/customers", new { name = "Ramesh Patel", creditLimit = 1000m })).GetProperty("id").GetInt32();

            // Three supplier bills; the last one raises the cost price of the rice.
            await Post(owner, "/api/retail/purchases", new { supplier = "Shree Traders", billNo = "ST-101", billDate = From,
                lines = new[] { Bought("Book Rice", 50m, 60m), Bought("Book Biscuit", 40m, 20m), Bought("Book Soap", 30m, 30m) } });
            await Post(owner, "/api/retail/purchases", new { supplier = "Jay Oil", billNo = "JO-7", billDate = From,
                lines = new[] { Bought("Book Oil", 12m, 130m), Bought("Book Milk", 20m, 30m) } });
            await Post(owner, "/api/retail/purchases", new { supplier = "Shree Traders", billNo = "ST-118", billDate = To,
                lines = new[] { Bought("Book Rice", 10m, 62.50m) } });

            var cashier = As("cashier");
            async Task Sell(string name, DateTime at, object request)
            {
                var bill = await Post(cashier, "/api/retail/sales", request);
                Bills[name] = bill;
                await MoveSale(bill.GetProperty("id").GetInt32(), at);
            }
            await Sell("G1", Ist(Friday, 10, 0), new { lines = new[] { Line("Book Rice", 2.5m), Line("Book Biscuit", 2m) }, cash = 500m });
            await Sell("G2", Ist(Friday, 18, 0), new { lines = new[] { Line("Book Soap", 3m), Line("Book Oil", 1m), Line("Book Milk", 2m) }, discountId = member, upi = 277m });
            await Sell("G3", Ist(Saturday, 2, 30), new { lines = new[] { Line("Book Rice", 1m), Line("Book Biscuit", 1m) }, khata = 114m, customerId = Customer });
            await Sell("G4", Ist(Saturday, 11, 0), new { lines = new[] { Line("Book Oil", 2m), Line("Book Soap", 1m) }, cash = 157m, upi = 200m });
            await Sell("G5", Ist(Saturday, 19, 0), new { lines = new[] { Line("Book Rice", 5m), Line("Book Milk", 4m) }, cash = 200m, khata = 352m, customerId = Customer });
            // Never counted: a held bill, and a bill of the second shop.
            await Post(cashier, "/api/retail/sales", new { lines = new[] { Line("Book Rice", 1m) }, hold = true });
            var elsewhere = await Post(As("cashier", second), "/api/retail/sales", new { lines = new[] { Line("Book Rice", 10m) }, cash = 840m });
            await MoveSale(elsewhere.GetProperty("id").GetInt32(), Ist(Friday, 12, 0));

            async Task GiveBack(string bill, int position, string refund, DateTime at)
            {
                var back = await Post(owner, $"/api/retail/returns/bill/{Bills[bill].GetProperty("number").GetInt32()}",
                    new { lines = new[] { new { position, quantity = 1m } }, refund, reason = "Wrong item" });
                await MoveReturn(back.GetProperty("id").GetInt32(), at);
            }
            await GiveBack("G2", 1, "upi", Ist(Saturday, 12, 0));
            await GiveBack("G5", 1, "khata", Ist(Saturday, 20, 0));

            async Task MoneyIn(decimal amount, string mode, DateTime at)
            {
                await Post(cashier, $"/api/retail/khata/customers/{Customer}/payments", new { amount, mode });
                await MoveLastPayment(at);
            }
            await MoneyIn(100m, "cash", Ist(Saturday, 17, 0));
            await MoneyIn(50m, "upi", Ist(Saturday, 20, 30));

            await Post(owner, $"/api/retail/stock/{Products["Book Milk"]}/damage", new { quantity = 2m, note = "Leaked" });
            await Post(owner, $"/api/retail/stock/{Products["Book Biscuit"]}/count", new { counted = 36m, note = "Shelf count" });
        }

        // Puts a bill, a return or a khata payment at a fixed time, as if it was made then.
        private async Task Change(Func<AppDbContext, Task> change)
        {
            using var scope = Factory.Services.CreateScope();
            await change(scope.ServiceProvider.GetRequiredService<AppDbContext>());
        }

        private Task MoveSale(int saleId, DateTime utc) => Change(async db =>
        {
            await db.RetailSales.IgnoreQueryFilters().Where(s => s.Id == saleId)
                .ExecuteUpdateAsync(s => s.SetProperty(x => x.PaidAt, utc).SetProperty(x => x.CreatedAt, utc));
            await db.RetailKhataEntries.IgnoreQueryFilters().Where(e => e.RetailSaleId == saleId).ExecuteUpdateAsync(s => s.SetProperty(x => x.CreatedAt, utc));
            await db.RetailStockMoves.IgnoreQueryFilters().Where(m => m.RetailSaleId == saleId).ExecuteUpdateAsync(s => s.SetProperty(x => x.CreatedAt, utc));
        });

        private Task MoveReturn(int returnId, DateTime utc) => Change(db =>
            db.RetailReturns.IgnoreQueryFilters().Where(r => r.Id == returnId).ExecuteUpdateAsync(s => s.SetProperty(x => x.CreatedAt, utc)));

        private Task MoveLastPayment(DateTime utc) => Change(async db =>
        {
            var last = await db.RetailKhataEntries.IgnoreQueryFilters().Where(e => e.Kind == RetailKhataEntry.Payment).MaxAsync(e => e.Id);
            await db.RetailKhataEntries.IgnoreQueryFilters().Where(e => e.Id == last).ExecuteUpdateAsync(s => s.SetProperty(x => x.CreatedAt, utc));
        });

        public static decimal Dec(JsonElement e, string name) => e.GetProperty(name).GetDecimal();

        // "name=value" for each figure, so a failing test shows every figure that is wrong at once.
        private static string Figures(JsonElement e, params string[] names) =>
            string.Join(" ", names.Select(n => $"{n}={Dec(e, n):0.00}"));

        private static string TaxRows(JsonElement report, string list) => string.Join("\n", report.GetProperty(list).EnumerateArray().Select(r =>
            $"{r.GetProperty("hsn").GetString() ?? "-"} {Dec(r, "rate"):0} {Dec(r, "taxable"):0.00} {Dec(r, "cgst"):0.00} {Dec(r, "sgst"):0.00} {Dec(r, "total"):0.00}"));

        // The figures of the book, whatever the version of the app that made it.
        public static async Task CheckReports(HttpClient owner)
        {
            var both = await Get(owner, $"/api/retail/reports/sales?from={From}&to={To}");
            Assert.Equal("bills=5.00 sales=1569.00 discount=30.75 saving=132.00 cash=626.00 upi=477.00 khata=466.00",
                Figures(both, "bills", "sales", "discount", "saving", "cash", "upi", "khata"));
            Assert.Equal("returnCount=2.00 returns=109.20 returnCash=0.00 returnUpi=25.20 returnKhata=84.00",
                Figures(both, "returnCount", "returns", "returnCash", "returnUpi", "returnKhata"));
            Assert.Equal("khataPaidCash=100.00 khataPaidUpi=50.00 netSales=1459.80 cashIn=726.00 upiIn=501.80",
                Figures(both, "khataPaidCash", "khataPaidUpi", "netSales", "cashIn", "upiIn"));

            Assert.Equal("0401 0 191.40 0.00 0.00 191.40\n1006 5 600.00 15.00 15.00 630.00\n1508 5 435.00 10.88 10.87 456.75\n" +
                "1905 18 75.00 6.75 6.75 88.50\n3401 5 88.00 2.20 2.20 92.40", TaxRows(both, "byHsn"));
            Assert.Equal("- 0 191.40 0.00 0.00 191.40\n- 5 1123.00 28.08 28.07 1179.15\n- 18 75.00 6.75 6.75 88.50", TaxRows(both, "byRate"));
            Assert.Equal("Book Rice 7.5 630.00\nBook Oil 3 456.75\nBook Milk 6 191.40\nBook Soap 3 92.40\nBook Biscuit 3 88.50",
                string.Join("\n", both.GetProperty("topProducts").EnumerateArray().Select(p =>
                    $"{p.GetProperty("name").GetString()} {Dec(p, "quantity"):0.###} {Dec(p, "amount"):0.00}")));
            Assert.Equal("2026-12-11 3 660.00 0.00\n2026-12-12 2 909.00 109.20",
                string.Join("\n", both.GetProperty("days").EnumerateArray().Select(d =>
                    $"{d.GetProperty("date").GetString()} {d.GetProperty("bills").GetInt32()} {Dec(d, "sales"):0.00} {Dec(d, "returns"):0.00}")));

            // Money the customers paid less what went back = the goods with their GST and the round off of G2 and G3.
            var goods = both.GetProperty("byHsn").EnumerateArray().Sum(r => Dec(r, "total"));
            Assert.Equal(1459.05m, goods);
            Assert.Equal(0.25m + 0.50m, Dec(both, "netSales") - goods);
            Assert.Equal(Dec(both, "sales"), Dec(both, "cash") + Dec(both, "upi") + Dec(both, "khata"));

            // Each day alone, and the two days add up to the report of both.
            var friday = await Get(owner, $"/api/retail/reports/sales?from={From}");
            var saturday = await Get(owner, $"/api/retail/reports/sales?from={To}");
            string[] added = { "bills", "sales", "discount", "saving", "cash", "upi", "khata", "returnCount", "returns", "netSales", "cashIn", "upiIn", "khataPaidCash", "khataPaidUpi" };
            Assert.Equal("bills=3.00 sales=660.00 cash=269.00 upi=277.00 khata=114.00 cashIn=269.00 upiIn=277.00",
                Figures(friday, "bills", "sales", "cash", "upi", "khata", "cashIn", "upiIn"));
            Assert.Equal("bills=2.00 sales=909.00 cash=357.00 upi=200.00 khata=352.00 cashIn=457.00 upiIn=224.80",
                Figures(saturday, "bills", "sales", "cash", "upi", "khata", "cashIn", "upiIn"));
            foreach (var name in added) Assert.True(Dec(both, name) == Dec(friday, name) + Dec(saturday, name), $"{name} of the two days does not add up");

            // The file for the accountant has the same figures.
            var csv = await (await owner.GetAsync($"/api/retail/reports/gst.csv?from={From}&to={To}")).Content.ReadAsStringAsync();
            Assert.Contains("1508,5.00,435.00,10.88,10.87,21.75,456.75\n", csv);
            Assert.Contains("Total,,1389.40,34.83,34.82,69.65,1459.05\n", csv);

            // The day before and the day after have nothing in them (negative).
            var empty = await Get(owner, "/api/retail/reports/sales?from=2026-12-10");
            Assert.Equal("bills=0.00 sales=0.00 returns=0.00 cashIn=0.00", Figures(empty, "bills", "sales", "returns", "cashIn"));
            var next = await Get(owner, "/api/retail/reports/sales?from=2026-12-13");
            Assert.Equal("bills=0.00 sales=0.00 returns=0.00 cashIn=0.00", Figures(next, "bills", "sales", "returns", "cashIn"));
        }

        public static async Task CheckStock(HttpClient owner)
        {
            var rows = (await Get(owner, "/api/retail/stock?q=Book")).EnumerateArray()
                .Select(r => $"{r.GetProperty("name").GetString()} {Dec(r, "onHand"):0.###} {Dec(r, "costPrice"):0.00} {Dec(r, "stockValue"):0.00}");
            Assert.Equal("Book Biscuit 36 20.00 720.00\nBook Milk 12 30.00 360.00\nBook Oil 9 130.00 1170.00\nBook Rice 52.5 62.50 3281.25\nBook Soap 27 30.00 810.00",
                string.Join("\n", rows));
            var value = await Get(owner, "/api/retail/reports/stock-value");
            Assert.Equal("products=5.00 noCost=0.00 costValue=6341.25 sellingValue=8419.50 mrpValue=8775.00",
                Figures(value, "products", "noCost", "costValue", "sellingValue", "mrpValue"));
        }

        public static async Task CheckKhata(HttpClient owner, int customer)
        {
            var khata = await Get(owner, $"/api/retail/khata/customers/{customer}");
            Assert.Equal(232m, Dec(khata.GetProperty("customer"), "balance"));
            Assert.Equal(768m, Dec(khata.GetProperty("customer"), "available"));
            Assert.Equal("bill 114.00, bill 352.00, payment 50.00, payment 100.00, return 84.00", string.Join(", ", khata.GetProperty("entries").EnumerateArray()
                .Select(e => $"{e.GetProperty("kind").GetString()} {Dec(e, "amount"):000.00}").OrderBy(x => x, StringComparer.Ordinal).Select(x => x.Replace(" 0", " "))));
        }
    }
}
