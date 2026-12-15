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
    // SPLIT2a (Mahesh, 13 Dec 2026): split what is due equally or by percent; each share is paid as a normal payment.
    public class BillShareTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public BillShareTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private (WebApplicationFactory<Program> F, int TableId, int PaneerId, int ColaId) Build()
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
            outlet.Settings = settings.ToJson();
            var category = new MenuCategory { Name = "Mains", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var table = new RestaurantTable { TableNumber = "7", QRCodeString = "t1-7", SortOrder = 7 };
            db.RestaurantTables.Add(table);
            db.SaveChanges();
            var paneer = new MenuItem { Name = "Paneer Tikka", Price = 220m, Category = "Mains", CategoryId = category.Id };
            var cola = new MenuItem { Name = "Cola", Price = 60m, Category = "Mains", CategoryId = category.Id };
            db.MenuItems.AddRange(paneer, cola);
            db.SaveChanges();
            return (f, table.Id, paneer.Id, cola.Id);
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

        // 2 x Paneer Tikka 220 + Cola 60 = 500, no GST.
        private static async Task<int> Billed((WebApplicationFactory<Program> F, int TableId, int PaneerId, int ColaId) s, HttpClient cashier)
        {
            var order = await Read(await cashier.PostAsync("/api/orders", Json(new
            {
                table = s.TableId,
                items = new object[] { new { menuItemId = s.PaneerId, quantity = 2 }, new { menuItemId = s.ColaId, quantity = 1 } },
                clientOrderId = Guid.NewGuid()
            })));
            var bill = await Read(await cashier.PostAsync($"/api/orders/{order.GetProperty("orderId").GetInt32()}/bill", Json(new { })));
            Assert.Equal(500m, bill.GetProperty("total").GetDecimal());
            return bill.GetProperty("id").GetInt32();
        }

        private static decimal[] Amounts(JsonElement shares) =>
            shares.GetProperty("shares").EnumerateArray().Select(x => x.GetProperty("amount").GetDecimal()).ToArray();

        [Theory]
        [InlineData(100, 3, new[] { 34, 33, 33 })]
        [InlineData(500, 3, new[] { 167, 167, 166 })]
        [InlineData(500, 2, new[] { 250, 250 })]
        [InlineData(7, 7, new[] { 1, 1, 1, 1, 1, 1, 1 })]
        public void EqualShares_AreWholeRupees_SpareRupeesFirst(int due, int parts, int[] expected)
        {
            Assert.Equal(expected.Select(x => (decimal)x), BillShares.Split(due, Enumerable.Repeat(1, parts).ToList()));
        }

        [Fact]
        public void PercentShares_AndPaise_GoOnTheFirstShare()
        {
            Assert.Equal(new[] { 300m, 200m }, BillShares.Split(500m, new[] { 60, 40 }));
            Assert.Equal(new[] { 34m, 33m, 33m }, BillShares.Split(100m, new[] { 34, 33, 33 }));
            Assert.Equal(new[] { 34.50m, 33m, 33m }, BillShares.Split(100.50m, new[] { 1, 1, 1 }));
        }

        [Fact]
        public void RandomTotals_SharesAlwaysAddUpToWhatIsDue()
        {
            var random = new Random(1312);
            for (var run = 0; run < 2000; run++)
            {
                var parts = random.Next(2, 21);
                var due = Math.Round((decimal)(random.NextDouble() * 99999) + parts, 2);
                var equal = BillShares.Split(due, Enumerable.Repeat(1, parts).ToList());
                Assert.Equal(due, equal.Sum());
                Assert.All(equal.Skip(1), a => Assert.Equal(decimal.Truncate(a), a));
                Assert.True(equal.Max() - equal.Min() < 2m);

                var first = random.Next(1, 100);
                var percents = new[] { first, 100 - first };
                if (decimal.Truncate(due) * Math.Min(first, 100 - first) < 100m) continue;
                var byPercent = BillShares.Split(due, percents);
                Assert.Equal(due, byPercent.Sum());
            }
        }

        [Fact]
        public void TooLittleDue_OrBadParts_AreRefused()
        {
            Assert.Throws<ArgumentException>(() => BillShares.Split(2m, new[] { 1, 1, 1 }));
            Assert.Throws<ArgumentException>(() => BillShares.Split(500m, new[] { 1 }));
            Assert.Throws<ArgumentException>(() => BillShares.Split(500m, new[] { 100, 0 }));
            Assert.Throws<ArgumentException>(() => BillShares.Split(0m, new[] { 1, 1 }));
            Assert.Null(BillShares.ParsePercents("60,abc"));
            Assert.Null(BillShares.ParsePercents("60,-40"));
            Assert.Null(BillShares.ParsePercents("60.5,39.5"));
        }

        [Fact]
        public async Task SplitThreeWays_PayEachShareInCashOrUpi_BillIsPaid()
        {
            var s = Build();
            using var f = s.F;
            var cashier = As(f, "cashier");
            var billId = await Billed(s, cashier);

            var shares = await Read(await cashier.GetAsync($"/api/bills/{billId}/shares?parts=3"));
            Assert.Equal("equal", shares.GetProperty("mode").GetString());
            Assert.Equal(new[] { 167m, 167m, 166m }, Amounts(shares));
            Assert.All(shares.GetProperty("shares").EnumerateArray(), x => Assert.Equal(3, x.GetProperty("of").GetInt32()));
            Assert.StartsWith("INV", shares.GetProperty("invoiceNumber").GetString());

            var version = shares.GetProperty("version").GetInt32();
            var methods = new[] { "cash", "upi", "cash" };
            var amounts = Amounts(shares);
            for (var i = 0; i < 3; i++)
            {
                var paid = await cashier.PostAsync($"/api/bills/{billId}/payments", Json(new { method = methods[i], amount = amounts[i], version }));
                Assert.Equal(HttpStatusCode.OK, paid.StatusCode);
                version = (await Read(paid)).GetProperty("version").GetInt32();
            }
            var bill = await Read(await cashier.GetAsync($"/api/bills/{billId}"));
            Assert.Equal("Paid", bill.GetProperty("status").GetString());
            Assert.Equal(3, bill.GetProperty("payments").GetArrayLength());

            var again = await cashier.GetAsync($"/api/bills/{billId}/shares?parts=2");
            Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);
            Assert.Equal("paid", (await Read(again)).GetProperty("code").GetString());
        }

        [Fact]
        public async Task ByPercent_AndAfterAPartPayment_OnlyWhatIsDueIsSplit()
        {
            var s = Build();
            using var f = s.F;
            var cashier = As(f, "cashier");
            var billId = await Billed(s, cashier);

            var byPercent = await Read(await cashier.GetAsync($"/api/bills/{billId}/shares?percents=60,40"));
            Assert.Equal("percent", byPercent.GetProperty("mode").GetString());
            Assert.Equal(new[] { 300m, 200m }, Amounts(byPercent));
            Assert.Equal(60, byPercent.GetProperty("shares")[0].GetProperty("percent").GetInt32());

            var paid = await cashier.PostAsync($"/api/bills/{billId}/payments", Json(new { method = "cash", amount = 200, version = byPercent.GetProperty("version").GetInt32() }));
            Assert.Equal(HttpStatusCode.OK, paid.StatusCode);
            var rest = await Read(await cashier.GetAsync($"/api/bills/{billId}/shares?parts=3"));
            Assert.Equal(300m, rest.GetProperty("amountDue").GetDecimal());
            Assert.Equal(200m, rest.GetProperty("amountPaid").GetDecimal());
            Assert.Equal(new[] { 100m, 100m, 100m }, Amounts(rest));
        }

        [Theory]
        [InlineData("parts=1")]
        [InlineData("parts=21")]
        [InlineData("parts=0")]
        [InlineData("percents=60,30")]
        [InlineData("percents=100")]
        [InlineData("percents=110,-10")]
        [InlineData("percents=100,0")]
        [InlineData("percents=60,abc")]
        [InlineData("percents=10,10,10,10,10,10,10,10,10,5,5")]
        [InlineData("parts=2&percents=50,50")]
        [InlineData("")]
        public async Task BadSplits_Are400(string query)
        {
            var s = Build();
            using var f = s.F;
            var cashier = As(f, "cashier");
            var billId = await Billed(s, cashier);
            var response = await cashier.GetAsync($"/api/bills/{billId}/shares?{query}");
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.False(string.IsNullOrEmpty((await Read(response)).GetProperty("message").GetString()));
        }

        [Fact]
        public async Task MoreSharesThanRupeesDue_IsRefused()
        {
            var s = Build();
            using var f = s.F;
            var cashier = As(f, "cashier");
            var billId = await Billed(s, cashier);
            var paid = await cashier.PostAsync($"/api/bills/{billId}/payments", Json(new { method = "cash", amount = 498, version = 1 }));
            Assert.Equal(HttpStatusCode.OK, paid.StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await cashier.GetAsync($"/api/bills/{billId}/shares?parts=3")).StatusCode);
            Assert.Equal(new[] { 1m, 1m }, Amounts(await Read(await cashier.GetAsync($"/api/bills/{billId}/shares?parts=2"))));
        }

        [Fact]
        public async Task VoidBill_CannotBeSplit()
        {
            var s = Build();
            using var f = s.F;
            var cashier = As(f, "cashier");
            var billId = await Billed(s, cashier);
            var voided = await As(f, "admin").PostAsync($"/api/bills/{billId}/void", Json(new { reason = "Wrong items", version = 1 }));
            Assert.Equal(HttpStatusCode.OK, voided.StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await cashier.GetAsync($"/api/bills/{billId}/shares?parts=2")).StatusCode);
        }

        [Fact]
        public async Task OtherBusinessOrWrongRole_CannotSplit()
        {
            var s = Build();
            using var f = s.F;
            var billId = await Billed(s, As(f, "cashier"));
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "cashier", "2").GetAsync($"/api/bills/{billId}/shares?parts=2")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "cashier").GetAsync("/api/bills/999999/shares?parts=2")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "kitchen").GetAsync($"/api/bills/{billId}/shares?parts=2")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "waiter").GetAsync($"/api/bills/{billId}/shares?parts=2")).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await As(f, "manager").GetAsync($"/api/bills/{billId}/shares?parts=2")).StatusCode);
        }
    }
}
