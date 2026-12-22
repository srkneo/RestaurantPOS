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
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // GAP03a (Mahesh, 15 Dec 2026): fixes from the grocery test plan, Appendix A. A bill never rounds up above the MRP total,
    // prices round half up, the MRP limit has its own message, a cashier can't list switched-off products, a cashier on
    // Returns is told why, and a supplier bill number matches in any capitals and says when another outlet entered it.
    public class RetailGapFixTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailGapFixTests(WebApplicationFactory<Program> factory)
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

        private static async Task<string> Message(HttpResponseMessage response, HttpStatusCode expected) =>
            (await Read(response, expected)).GetProperty("message").GetString()!;

        private static async Task<JsonElement> AddProduct(HttpClient owner, string name, decimal mrp, decimal price, string unit = "pack", decimal? cost = null) =>
            await Read(await owner.PostAsync("/api/retail/products",
                Json(new { name, gstRate = 5m, mrp, sellingPrice = price, unit, costPrice = cost })), HttpStatusCode.Created);

        private static async Task<JsonElement> Quote(HttpClient client, int productId, decimal quantity) =>
            await Read(await client.PostAsync("/api/retail/sales/quote", Json(new { lines = new[] { new { productId, quantity } } })));

        [Fact]
        public void Rounding_up_never_goes_above_the_MRP_total()
        {
            Assert.Equal(16m, RetailPricing.RoundBill(16.50m, 16.50m));
            Assert.Equal(17m, RetailPricing.RoundBill(16.50m, 18.75m));
            Assert.Equal(16m, RetailPricing.RoundBill(16.49m, 16.49m));
            Assert.Equal(54m, RetailPricing.RoundBill(54.30m, 54.30m));
            Assert.Equal(17m, RetailPricing.RoundBill(16.60m, 17.00m));
            // Rounding down is never changed (negative): 16.40 is 16 whatever the MRP.
            Assert.Equal(16m, RetailPricing.RoundBill(16.40m, 16.40m));
            Assert.Equal(0m, RetailPricing.RoundBill(0m, 0m));
        }

        [Fact]
        public async Task A_bill_at_MRP_with_half_a_rupee_rounds_down_and_the_customer_is_told_the_saving()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var sugar = (await AddProduct(owner, "Sugar loose", 44m, 44m, "kg")).GetProperty("id").GetInt32();
            var cheaper = (await AddProduct(owner, "Sugar loose offer", 50m, 44m, "kg")).GetProperty("id").GetInt32();

            var atMrp = await Quote(owner, sugar, 0.375m);
            Assert.Equal(16.50m, atMrp.GetProperty("mrpTotal").GetDecimal());
            Assert.Equal(16m, atMrp.GetProperty("total").GetDecimal());
            Assert.Equal(-0.50m, atMrp.GetProperty("roundOff").GetDecimal());
            Assert.Equal(0.50m, atMrp.GetProperty("saving").GetDecimal());

            // Below the MRP, half a rupee still rounds up (negative: nothing changes there).
            var below = await Quote(owner, cheaper, 0.375m);
            Assert.Equal(17m, below.GetProperty("total").GetDecimal());
            Assert.Equal(0.50m, below.GetProperty("roundOff").GetDecimal());

            // The paid bill is the same as the quote: ₹16 settles it, ₹15 is refused.
            Assert.Equal("₹1.00 more is needed to pay this bill.", await Message(await owner.PostAsync("/api/retail/sales",
                Json(new { lines = new[] { new { productId = sugar, quantity = 0.375m } }, cash = 15m })), HttpStatusCode.BadRequest));
            var paid = await Read(await owner.PostAsync("/api/retail/sales", Json(new { lines = new[] { new { productId = sugar, quantity = 0.375m } }, cash = 16m })));
            Assert.Equal(16m, paid.GetProperty("total").GetDecimal());
            Assert.Equal(0m, paid.GetProperty("change").GetDecimal());
        }

        [Fact]
        public async Task Prices_round_half_up_and_the_MRP_limit_has_its_own_message()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var edge = await AddProduct(owner, "Edge item", 28.125m, 25.005m, cost: 10.005m);
            Assert.Equal(28.13m, edge.GetProperty("mrp").GetDecimal());
            Assert.Equal(25.01m, edge.GetProperty("sellingPrice").GetDecimal());
            Assert.Equal(10.01m, edge.GetProperty("costPrice").GetDecimal());

            // The limit itself is allowed; above it, and 0, are refused with their own messages (negative).
            await AddProduct(owner, "Top item", 1_000_000m, 999_999.99m);
            Assert.Equal("The MRP can be at most ₹10,00,000.", await Message(await owner.PostAsync("/api/retail/products",
                Json(new { name = "Too dear", gstRate = 5m, mrp = 1_000_001m, sellingPrice = 100m, unit = "pack" })), HttpStatusCode.BadRequest));
            Assert.Equal("Enter the MRP (more than 0).", await Message(await owner.PostAsync("/api/retail/products",
                Json(new { name = "Free item", gstRate = 5m, mrp = 0m, sellingPrice = 0m, unit = "pack" })), HttpStatusCode.BadRequest));
        }

        [Fact]
        public async Task Only_the_owner_or_manager_lists_switched_off_products()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap", 40m, 38m);
            var id = soap.GetProperty("id").GetInt32();
            await Read(await owner.PutAsync($"/api/retail/products/{id}",
                Json(new { name = "Lifebuoy Soap", gstRate = 5m, mrp = 40m, sellingPrice = 38m, unit = "pack", isActive = false })));
            await AddProduct(owner, "Lux Soap", 45m, 42m);

            Assert.Equal(2, (await Read(await owner.GetAsync("/api/retail/products?all=true"))).GetArrayLength());
            Assert.Equal(2, (await Read(await As(f, "manager").GetAsync("/api/retail/products?all=true"))).GetArrayLength());
            // A cashier asking for all still gets only what is on sale (negative).
            var cashier = await Read(await As(f, "cashier").GetAsync("/api/retail/products?all=true"));
            Assert.Equal(new[] { "Lux Soap" }, cashier.EnumerateArray().Select(p => p.GetProperty("name").GetString()).ToArray());
        }

        [Fact]
        public async Task A_cashier_on_returns_is_told_why_and_a_wrong_refund_names_all_three_ways()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var cashier = As(f, "cashier");
            const string why = "Only the owner or manager can take returns.";
            Assert.Equal(why, await Message(await cashier.GetAsync("/api/retail/returns"), HttpStatusCode.Forbidden));
            Assert.Equal(why, await Message(await cashier.GetAsync("/api/retail/returns/bill/1"), HttpStatusCode.Forbidden));
            Assert.Equal(why, await Message(await cashier.PostAsync("/api/retail/returns/bill/1",
                Json(new { lines = new[] { new { position = 1, quantity = 1m } }, refund = "cash", reason = "Damaged" })), HttpStatusCode.Forbidden));
            Assert.Equal(HttpStatusCode.OK, (await As(f, "manager").GetAsync("/api/retail/returns")).StatusCode);

            var soap = (await AddProduct(owner, "Lifebuoy Soap", 40m, 40m)).GetProperty("id").GetInt32();
            var bill = await Read(await owner.PostAsync("/api/retail/sales", Json(new { lines = new[] { new { productId = soap, quantity = 1m } }, cash = 40m })));
            Assert.Equal("Choose how the money goes back: cash, UPI or khata.", await Message(await owner.PostAsync(
                $"/api/retail/returns/bill/{bill.GetProperty("number").GetInt32()}",
                Json(new { lines = new[] { new { position = 1, quantity = 1m } }, refund = "card", reason = "Damaged" })), HttpStatusCode.BadRequest));
        }

        [Fact]
        public async Task A_supplier_bill_number_matches_in_any_capitals_and_another_outlets_bill_says_so()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = (await AddProduct(owner, "Lifebuoy Soap", 40m, 38m)).GetProperty("id").GetInt32();
            object Bill(string billNo) => new
            {
                supplier = "Shree Traders", billNo, billDate = DateTime.UtcNow.Date.AddDays(-1),
                lines = new[] { new { productId = soap, quantity = 12m, costPrice = 30m } },
            };
            await Read(await owner.PostAsync("/api/retail/purchases", Json(Bill("ST/1001"))), HttpStatusCode.Created);

            Assert.Equal("This supplier's bill is already entered. Open it from the purchase list.",
                await Message(await owner.PostAsync("/api/retail/purchases", Json(Bill(" st/1001 "))), HttpStatusCode.Conflict));
            Assert.Equal("This supplier's bill is already entered at another shop of this business.",
                await Message(await As(f, "admin", outlet: "2").PostAsync("/api/retail/purchases", Json(Bill("St/1001"))), HttpStatusCode.Conflict));
            // Another bill number from the same supplier saves (negative: no false match).
            await Read(await owner.PostAsync("/api/retail/purchases", Json(Bill("ST/1002"))), HttpStatusCode.Created);
        }
    }
}
