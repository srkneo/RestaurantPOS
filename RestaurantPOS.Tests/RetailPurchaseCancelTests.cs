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
    // SUPFIX1 (owner, 24 Dec 2026): a supplier bill typed wrong is cancelled with a reason and typed again.
    public class RetailPurchaseCancelTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailPurchaseCancelTests(WebApplicationFactory<Program> factory)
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

        private static async Task<int> AddProduct(HttpClient owner, string name, string unit = "pack", decimal price = 40m)
        {
            var added = await Read(await owner.PostAsync("/api/retail/products",
                Json(new { name, gstRate = 5m, mrp = price, sellingPrice = price, costPrice = 30m, unit })), HttpStatusCode.Created);
            return added.GetProperty("id").GetInt32();
        }

        private static async Task<decimal> OnHand(HttpClient owner, int productId) =>
            (await Read(await owner.GetAsync("/api/retail/stock"))).EnumerateArray()
                .Single(r => r.GetProperty("productId").GetInt32() == productId).GetProperty("onHand").GetDecimal();

        private static object Bill(string supplier, string billNo, params object[] lines) =>
            new { supplier, billNo, billDate = DateTime.UtcNow.Date.AddDays(-1), lines };

        private static async Task<int> Enter(HttpClient owner, string billNo, int product, decimal quantity, decimal cost, string? batch = null) =>
            (await Read(await owner.PostAsync("/api/retail/purchases", Json(Bill("Shree Traders", billNo, new { productId = product, quantity, costPrice = cost, batchNo = batch,
                expiryDate = batch == null ? null : DateTime.UtcNow.AddDays(90).ToString("yyyy-MM-dd") }))), HttpStatusCode.Created)).GetProperty("id").GetInt32();

        private static Task<HttpResponseMessage> Cancel(HttpClient c, int id, string? reason) => c.PostAsync($"/api/retail/purchases/{id}/cancel", Json(new { reason }));

        [Fact]
        public async Task The_stock_goes_out_the_cost_goes_back_and_the_same_bill_can_be_typed_again()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap");
            await Enter(owner, "ST-1", soap, 10m, 29m);
            var wrong = await Enter(owner, "ST-2", soap, 240m, 35m, "B7");
            Assert.Equal(250m, await OnHand(owner, soap));

            var cancelled = await Read(await Cancel(owner, wrong, " 24, not 240 "));
            Assert.Equal("24, not 240", cancelled.GetProperty("cancelReason").GetString());
            Assert.Equal(10m, await OnHand(owner, soap));
            Assert.Equal(29m, (await Read(await owner.GetAsync($"/api/retail/products/{soap}"))).GetProperty("costPrice").GetDecimal());
            var batches = await Read(await owner.GetAsync($"/api/retail/batches/product/{soap}"));
            Assert.All(batches.GetProperty("batches").EnumerateArray(), b => Assert.Equal(0m, b.GetProperty("left").GetDecimal()));
            var moves = await Read(await owner.GetAsync($"/api/retail/stock/{soap}/moves"));
            Assert.Equal(-240m, moves[0].GetProperty("quantity").GetDecimal());
            Assert.Equal("Cancelled: 24, not 240", moves[0].GetProperty("note").GetString());

            var right = await Enter(owner, "ST-2", soap, 24m, 35m);
            Assert.Equal(34m, await OnHand(owner, soap));
            var rows = (await Read(await owner.GetAsync("/api/retail/purchases"))).EnumerateArray().ToDictionary(r => r.GetProperty("id").GetInt32(), r => r.GetProperty("cancelled").GetBoolean());
            Assert.True(rows[wrong]);
            Assert.False(rows[right]);

            // Negative: the right one can't be typed twice, a cancelled one can't be cancelled again.
            Assert.Equal(HttpStatusCode.Conflict, (await owner.PostAsync("/api/retail/purchases", Json(Bill("Shree Traders", "st-2", new { productId = soap, quantity = 1m, costPrice = 30m })))).StatusCode);
            Assert.Equal(HttpStatusCode.Conflict, (await Cancel(owner, wrong, "again")).StatusCode);
        }

        [Fact]
        public async Task A_cost_price_changed_since_stays()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap");
            var first = await Enter(owner, "ST-1", soap, 10m, 29m);
            await Enter(owner, "ST-2", soap, 10m, 33m);
            await Read(await Cancel(owner, first, "wrong supplier"));
            Assert.Equal(33m, (await Read(await owner.GetAsync($"/api/retail/products/{soap}"))).GetProperty("costPrice").GetDecimal());
        }

        [Fact]
        public async Task A_reason_the_owner_and_a_bill_of_this_shop_are_needed()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var bill = await Enter(owner, "ST-1", await AddProduct(owner, "Lifebuoy Soap"), 10m, 29m);
            Assert.Equal("Write why the bill is cancelled.", await Refused(await Cancel(owner, bill, " ")));
            Assert.Equal("Keep the reason to 80 letters.", await Refused(await Cancel(owner, bill, new string('a', 81))));
            Assert.Equal(HttpStatusCode.NotFound, (await Cancel(owner, 9999, "x")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await Cancel(As(f, "cashier"), bill, "x")).StatusCode);
            await Read(await Cancel(owner, bill, new string('a', 80)));
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.Equal(80, db.RetailStockMoves.IgnoreQueryFilters().OrderByDescending(m => m.Id).First().Note!.Length);
        }
    }
}
