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
    // RTL08a: goods come back from a paid grocery bill. Stock comes back in; the money is what was paid for the line after
    // the bill discount; UPI refunds never pass what was paid by UPI; nothing comes back twice.
    public class RetailReturnTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailReturnTests(WebApplicationFactory<Program> factory)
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

        private static async Task<int> AddProduct(HttpClient owner, string name, string unit, decimal price)
        {
            var added = await Read(await owner.PostAsync("/api/retail/products",
                Json(new { name, gstRate = 5m, mrp = price, sellingPrice = price, unit })), HttpStatusCode.Created);
            return added.GetProperty("id").GetInt32();
        }

        private static async Task<decimal> OnHand(HttpClient owner, int productId) =>
            (await Read(await owner.GetAsync("/api/retail/stock"))).EnumerateArray()
                .Single(r => r.GetProperty("productId").GetInt32() == productId).GetProperty("onHand").GetDecimal();

        // Soap 3 x 40 and loose rice 2.5 kg x 60 with 10% off: soap's share of the discount is 12, so soap was paid 108
        // and rice 135. The bill is 243.
        private static async Task<(int Number, int Soap, int Rice)> PaidBill(HttpClient owner, decimal cash, decimal upi)
        {
            var soap = await AddProduct(owner, "Lifebuoy Soap", "pack", 40m);
            var rice = await AddProduct(owner, "Kolam Rice loose", "kg", 60m);
            var discount = await Read(await owner.PostAsync("/api/retail/discounts", Json(new { name = "Staff", percent = 10m })), HttpStatusCode.Created);
            var bill = await Read(await owner.PostAsync("/api/retail/sales", Json(new
            {
                lines = new object[] { new { productId = soap, quantity = 3m }, new { productId = rice, quantity = 2.5m } },
                discountId = discount.GetProperty("id").GetInt32(), cash, upi,
            })));
            Assert.Equal(243m, bill.GetProperty("total").GetDecimal());
            return (bill.GetProperty("number").GetInt32(), soap, rice);
        }

        private static object Back(string refund, string reason, params object[] lines) => new { lines, refund, reason };

        [Fact]
        public async Task Goods_come_back_with_their_share_of_the_discount_and_stock_comes_back_in()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var (number, soap, rice) = await PaidBill(owner, 300m, 0m);
            Assert.Equal(-3m, await OnHand(owner, soap));

            var first = await Read(await owner.PostAsync($"/api/retail/returns/bill/{number}",
                Json(Back("cash", " Damaged pack ", new { position = 1, quantity = 1m }, new { position = 2, quantity = 1.25m }))), HttpStatusCode.Created);
            Assert.Equal(103.5m, first.GetProperty("amount").GetDecimal());
            Assert.Equal("Damaged pack", first.GetProperty("reason").GetString());
            Assert.Equal(36m, first.GetProperty("lines")[0].GetProperty("amount").GetDecimal());
            Assert.Equal(67.5m, first.GetProperty("lines")[1].GetProperty("amount").GetDecimal());
            Assert.Equal(-2m, await OnHand(owner, soap));
            Assert.Equal(-1.25m, await OnHand(owner, rice));
            var moves = await Read(await owner.GetAsync($"/api/retail/stock/{soap}/moves"));
            Assert.Equal("return", moves[0].GetProperty("kind").GetString());
            Assert.Equal($"Bill {number}: Damaged pack", moves[0].GetProperty("note").GetString());

            // The last two soaps give back exactly what is left of the 108 paid for the line.
            var second = await Read(await owner.PostAsync($"/api/retail/returns/bill/{number}",
                Json(Back("cash", "Wrong item", new { position = 1, quantity = 2m }))), HttpStatusCode.Created);
            Assert.Equal(72m, second.GetProperty("amount").GetDecimal());

            var bill = await Read(await owner.GetAsync($"/api/retail/returns/bill/{number}"));
            Assert.Equal(0m, bill.GetProperty("lines")[0].GetProperty("left").GetDecimal());
            Assert.Equal(3m, bill.GetProperty("lines")[0].GetProperty("returned").GetDecimal());
            Assert.Equal(1.25m, bill.GetProperty("lines")[1].GetProperty("left").GetDecimal());
            Assert.Equal(135m, bill.GetProperty("lines")[1].GetProperty("net").GetDecimal());
            Assert.Equal(2, bill.GetProperty("returns").GetArrayLength());

            var list = await Read(await owner.GetAsync("/api/retail/returns"));
            Assert.Equal(2, list.GetArrayLength());
            Assert.Equal(number, list[0].GetProperty("saleNumber").GetInt32());
            Assert.Equal(1, list[0].GetProperty("lineCount").GetInt32());
        }

        [Fact]
        public async Task Nothing_comes_back_twice_and_wrong_returns_change_nothing()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var (number, soap, _) = await PaidBill(owner, 243m, 0m);
            var url = $"/api/retail/returns/bill/{number}";

            Assert.Equal("Line 1: only 3 of Lifebuoy Soap can still be returned.", await Refused(await owner.PostAsync(url, Json(Back("cash", "Damaged", new { position = 1, quantity = 4m })))));
            Assert.Equal("Line 1: Pieces and packs are counted in whole numbers.", await Refused(await owner.PostAsync(url, Json(Back("cash", "Damaged", new { position = 1, quantity = 0.5m })))));
            Assert.Equal("Line 2: Use at most 3 decimals for kg and litre.", await Refused(await owner.PostAsync(url, Json(Back("cash", "Damaged", new { position = 2, quantity = 1.2345m })))));
            Assert.Equal("Line 9: this line is not on the bill.", await Refused(await owner.PostAsync(url, Json(Back("cash", "Damaged", new { position = 9, quantity = 1m })))));
            Assert.Equal("Line 1: this line is listed twice.", await Refused(await owner.PostAsync(url, Json(Back("cash", "Damaged", new { position = 1, quantity = 1m }, new { position = 1, quantity = 1m })))));
            Assert.Equal("Pick at least one product to return.", await Refused(await owner.PostAsync(url, Json(Back("cash", "Damaged")))));
            Assert.Equal("Say why the goods came back, for example damaged or wrong item.", await Refused(await owner.PostAsync(url, Json(Back("cash", " ", new { position = 1, quantity = 1m })))));
            Assert.Equal("Choose how the money goes back: cash, UPI or khata.", await Refused(await owner.PostAsync(url, Json(Back("card", "Damaged", new { position = 1, quantity = 1m })))));
            Assert.Equal("This bill was not paid by UPI, so give the money back in cash.", await Refused(await owner.PostAsync(url, Json(Back("upi", "Damaged", new { position = 1, quantity = 1m })))));
            Assert.Equal(-3m, await OnHand(owner, soap));
            Assert.Empty((await Read(await owner.GetAsync("/api/retail/returns"))).EnumerateArray());

            await Read(await owner.PostAsync(url, Json(Back("cash", "Damaged", new { position = 1, quantity = 3m }))), HttpStatusCode.Created);
            Assert.Equal("Line 1: only 0 of Lifebuoy Soap can still be returned.", await Refused(await owner.PostAsync(url, Json(Back("cash", "Damaged", new { position = 1, quantity = 1m })))));
            Assert.Equal(0m, await OnHand(owner, soap));
        }

        [Fact]
        public async Task A_upi_refund_never_passes_what_was_paid_by_upi()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var (number, _, _) = await PaidBill(owner, 143m, 100m);
            var url = $"/api/retail/returns/bill/{number}";

            Assert.Equal("Only ₹100.00 of this bill was paid by UPI and not yet given back. Give the rest in cash.",
                await Refused(await owner.PostAsync(url, Json(Back("upi", "Wrong item", new { position = 2, quantity = 2.5m })))));
            await Read(await owner.PostAsync(url, Json(Back("UPI", "Wrong item", new { position = 1, quantity = 2m }))), HttpStatusCode.Created);
            Assert.Equal("Only ₹28.00 of this bill was paid by UPI and not yet given back. Give the rest in cash.",
                await Refused(await owner.PostAsync(url, Json(Back("upi", "Wrong item", new { position = 1, quantity = 1m })))));
            var bill = await Read(await owner.GetAsync(url));
            Assert.Equal(28m, bill.GetProperty("upiLeft").GetDecimal());
            Assert.Equal("upi", bill.GetProperty("returns")[0].GetProperty("refund").GetString());
            await Read(await owner.PostAsync(url, Json(Back("cash", "Wrong item", new { position = 1, quantity = 1m }))), HttpStatusCode.Created);
        }

        [Fact]
        public async Task Only_owners_and_managers_return_goods_and_only_from_paid_bills_at_their_outlet()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var (number, _, _) = await PaidBill(owner, 243m, 0m);
            var line = Json(Back("cash", "Damaged", new { position = 1, quantity = 1m }));

            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").PostAsync($"/api/retail/returns/bill/{number}", line)).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").GetAsync("/api/retail/returns")).StatusCode);
            var missing = await Read(await owner.GetAsync("/api/retail/returns/bill/999"), HttpStatusCode.NotFound);
            Assert.Equal("No paid grocery bill has this number at this shop.", missing.GetProperty("message").GetString());
            // Another outlet of the same business can't take goods back from this outlet's bill.
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "admin", outlet: "2").PostAsync($"/api/retail/returns/bill/{number}",
                Json(Back("cash", "Damaged", new { position = 1, quantity = 1m })))).StatusCode);

            var manager = As(f, "manager");
            await Read(await manager.PostAsync($"/api/retail/returns/bill/{number}", Json(Back("cash", "Damaged", new { position = 1, quantity = 1m }))), HttpStatusCode.Created);
        }
    }
}
