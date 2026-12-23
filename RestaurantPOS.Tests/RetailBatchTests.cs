using System;
using System.Collections.Generic;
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
    // P7-04a (Mahesh, 15 Dec 2026): batches and expiry dates. Supplier bill lines with an expiry make batches, the oldest
    // expiry is taken as sold first, and expired batches are written off as wastage.
    public class RetailBatchTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailBatchTests(WebApplicationFactory<Program> factory)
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

        private static async Task<string> Message(HttpResponseMessage response, HttpStatusCode expected) =>
            (await Read(response, expected)).GetProperty("message").GetString()!;

        private static async Task<int> AddProduct(HttpClient owner, string name, string unit = "pack")
        {
            var added = await Read(await owner.PostAsync("/api/retail/products",
                Json(new { name, gstRate = 5m, mrp = 60m, sellingPrice = 60m, costPrice = 25m, unit })), HttpStatusCode.Created);
            return added.GetProperty("id").GetInt32();
        }

        private static string Day(int fromToday) => DateTime.UtcNow.Date.AddDays(fromToday).ToString("yyyy-MM-dd");

        private static object Bill(string billNo, params object[] lines) =>
            new { supplier = "Shree Dairy", billNo, billDate = DateTime.UtcNow.Date.AddDays(-1), lines };

        private static async Task SetStock(HttpClient owner, int productId, decimal counted) =>
            await Read(await owner.PostAsync($"/api/retail/stock/{productId}/count", Json(new { counted })));

        private static JsonElement BatchOf(JsonElement list, string batchNo) =>
            list.EnumerateArray().Single(b => b.GetProperty("batchNo").GetString() == batchNo);

        [Fact]
        public async Task Bill_lines_with_an_expiry_make_batches_and_the_oldest_expiry_goes_first()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var milk = await AddProduct(owner, "Amul Milk 500 ml");
            var bill = await Read(await owner.PostAsync("/api/retail/purchases", Json(Bill("SD/1",
                new { productId = milk, quantity = 10m, costPrice = 25m, batchNo = " B1 ", expiryDate = Day(3) }))), HttpStatusCode.Created);
            Assert.Equal("B1", bill.GetProperty("lines")[0].GetProperty("batchNo").GetString());
            Assert.Equal(Day(3), bill.GetProperty("lines")[0].GetProperty("expiryDate").GetString());
            await Read(await owner.PostAsync("/api/retail/purchases", Json(Bill("SD/2",
                new { productId = milk, quantity = 20m, costPrice = 25m, batchNo = "B2", expiryDate = Day(40) }))), HttpStatusCode.Created);

            var product = await Read(await owner.GetAsync($"/api/retail/batches/product/{milk}"));
            Assert.Equal(30m, product.GetProperty("onHand").GetDecimal());
            Assert.Equal(0m, product.GetProperty("notInBatch").GetDecimal());
            Assert.Equal(10m, BatchOf(product.GetProperty("batches"), "B1").GetProperty("left").GetDecimal());
            Assert.Equal("Shree Dairy", BatchOf(product.GetProperty("batches"), "B1").GetProperty("supplier").GetString());

            // 8 sold: they came out of B1, the older expiry.
            await SetStock(owner, milk, 22m);
            var list = await Read(await owner.GetAsync("/api/retail/batches"));
            var today = DateOnly.Parse(list.GetProperty("today").GetString()!);
            var b1 = Assert.Single(list.GetProperty("batches").EnumerateArray());
            Assert.Equal("B1", b1.GetProperty("batchNo").GetString());
            Assert.Equal("soon", b1.GetProperty("status").GetString());
            Assert.Equal(DateOnly.Parse(Day(3)).DayNumber - today.DayNumber, b1.GetProperty("daysLeft").GetInt32());
            Assert.Equal(2m, b1.GetProperty("left").GetDecimal());
            Assert.Equal(50m, b1.GetProperty("value").GetDecimal());
            Assert.Equal(1, list.GetProperty("soon").GetInt32());
            Assert.Equal(0, list.GetProperty("expired").GetInt32());
            var all = await Read(await owner.GetAsync("/api/retail/batches?all=true&q=b2"));
            Assert.Equal(20m, BatchOf(all.GetProperty("batches"), "B2").GetProperty("left").GetDecimal());

            // More stock than all batches (an earlier bill without expiry) is not in a batch.
            await SetStock(owner, milk, 35m);
            product = await Read(await owner.GetAsync($"/api/retail/batches/product/{milk}"));
            Assert.Equal(5m, product.GetProperty("notInBatch").GetDecimal());
            Assert.Equal(10m, BatchOf(product.GetProperty("batches"), "B1").GetProperty("left").GetDecimal());
        }

        [Fact]
        public async Task An_expired_batch_on_the_shelf_is_written_off_as_wastage()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var curd = await AddProduct(owner, "Curd 400 g");
            await SetStock(owner, curd, 12m);
            var added = await Read(await owner.PostAsync("/api/retail/batches",
                Json(new { productId = curd, batchNo = "E1", expiryDate = Day(-5), quantity = 5m })), HttpStatusCode.Created);
            Assert.Equal("expired", added.GetProperty("status").GetString());
            Assert.Equal(5m, added.GetProperty("left").GetDecimal());
            Assert.Equal("Only 7 of Curd 400 g are not in a batch yet. Enter new stock with its supplier bill.",
                await Message(await owner.PostAsync("/api/retail/batches", Json(new { productId = curd, expiryDate = Day(10), quantity = 8m })), HttpStatusCode.BadRequest));
            var id = added.GetProperty("id").GetInt32();
            Assert.Equal(1, (await Read(await owner.GetAsync("/api/retail/batches"))).GetProperty("expired").GetInt32());

            var written = await Read(await owner.PostAsync($"/api/retail/batches/{id}/write-off", Json(new { })));
            Assert.Equal(5m, written.GetProperty("writtenOff").GetDecimal());
            Assert.Equal(0m, written.GetProperty("left").GetDecimal());
            var moves = await Read(await owner.GetAsync($"/api/retail/stock/{curd}/moves"));
            Assert.Equal(-5m, moves[0].GetProperty("quantity").GetDecimal());
            Assert.Equal("expired", moves[0].GetProperty("reason").GetString());
            Assert.StartsWith("Batch E1, expiry ", moves[0].GetProperty("note").GetString());
            Assert.Equal(125m, (await Read(await owner.GetAsync("/api/retail/wastage?reason=expired"))).GetProperty("value").GetDecimal());
            Assert.Empty((await Read(await owner.GetAsync("/api/retail/batches"))).GetProperty("batches").EnumerateArray());

            Assert.Equal("Nothing is left of this batch. The newer stock was sold or counted after it.",
                await Message(await owner.PostAsync($"/api/retail/batches/{id}/write-off", Json(new { })), HttpStatusCode.BadRequest));
            Assert.Equal("Part of this batch was written off, so it stays.", await Message(await owner.DeleteAsync($"/api/retail/batches/{id}"), HttpStatusCode.BadRequest));
        }

        [Fact]
        public async Task Wrong_batches_dates_and_roles_are_refused()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var milk = await AddProduct(owner, "Amul Milk 500 ml");
            Assert.Equal("Line 1: type the expiry date of batch B9.", await Message(await owner.PostAsync("/api/retail/purchases",
                Json(Bill("SD/9", new { productId = milk, quantity = 1m, costPrice = 25m, batchNo = "B9" }))), HttpStatusCode.BadRequest));
            Assert.StartsWith("Line 1: the expiry date ", await Message(await owner.PostAsync("/api/retail/purchases",
                Json(Bill("SD/9", new { productId = milk, quantity = 1m, costPrice = 25m, expiryDate = Day(-30) }))), HttpStatusCode.BadRequest));
            Assert.EndsWith("is more than 10 years away. Check the pack.", await Message(await owner.PostAsync("/api/retail/purchases",
                Json(Bill("SD/9", new { productId = milk, quantity = 1m, costPrice = 25m, expiryDate = Day(4000) }))), HttpStatusCode.BadRequest));
            Assert.Equal("Line 1: keep the batch number to 40 letters.", await Message(await owner.PostAsync("/api/retail/purchases",
                Json(Bill("SD/9", new { productId = milk, quantity = 1m, costPrice = 25m, batchNo = new string('X', 41), expiryDate = Day(5) }))), HttpStatusCode.BadRequest));
            Assert.Empty((await Read(await owner.GetAsync("/api/retail/purchases"))).EnumerateArray());

            await Read(await owner.PostAsync("/api/retail/purchases", Json(Bill("SD/10",
                new { productId = milk, quantity = 6m, costPrice = 25m, batchNo = "B10", expiryDate = Day(5) }))), HttpStatusCode.Created);
            var batch = BatchOf((await Read(await owner.GetAsync($"/api/retail/batches/product/{milk}"))).GetProperty("batches"), "B10").GetProperty("id").GetInt32();
            Assert.Equal("Only 6 pack are left in this batch.",
                await Message(await owner.PostAsync($"/api/retail/batches/{batch}/write-off", Json(new { quantity = 7m })), HttpStatusCode.BadRequest));
            Assert.Equal(RetailWastage.PickReason,
                await Message(await owner.PostAsync($"/api/retail/batches/{batch}/write-off", Json(new { quantity = 1m, reason = "gift" })), HttpStatusCode.BadRequest));
            Assert.Equal("This batch came on a supplier bill, so it stays. Write it off if it is not in the shop.",
                await Message(await owner.DeleteAsync($"/api/retail/batches/{batch}"), HttpStatusCode.BadRequest));
            Assert.Equal("Type the expiry date.", await Message(await owner.PostAsync("/api/retail/batches", Json(new { productId = milk, quantity = 1m })), HttpStatusCode.BadRequest));
            Assert.Equal("Pick 0 to 365 days.", await Message(await owner.GetAsync("/api/retail/batches?days=400"), HttpStatusCode.BadRequest));

            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "admin", outlet: "2").PostAsync($"/api/retail/batches/{batch}/write-off", Json(new { }))).StatusCode);
            var cashier = As(f, "cashier");
            Assert.Equal(HttpStatusCode.Forbidden, (await cashier.GetAsync("/api/retail/batches")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await cashier.PostAsync($"/api/retail/batches/{batch}/write-off", Json(new { }))).StatusCode);
            Assert.Equal(6m, (await Read(await owner.GetAsync($"/api/retail/batches/product/{milk}"))).GetProperty("onHand").GetDecimal());
        }

        [Fact]
        public async Task A_batch_typed_by_mistake_can_be_removed()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var oil = await AddProduct(owner, "Oil 1 l");
            await SetStock(owner, oil, 4m);
            var added = await Read(await owner.PostAsync("/api/retail/batches",
                Json(new { productId = oil, expiryDate = Day(200), quantity = 4m })), HttpStatusCode.Created);
            Assert.Equal("ok", added.GetProperty("status").GetString());
            Assert.Equal(HttpStatusCode.NoContent, (await owner.DeleteAsync($"/api/retail/batches/{added.GetProperty("id").GetInt32()}")).StatusCode);
            Assert.Equal(4m, (await Read(await owner.GetAsync($"/api/retail/batches/product/{oil}"))).GetProperty("notInBatch").GetDecimal());
        }

        [Fact]
        public void Stock_fills_the_newest_expiry_first()
        {
            var batches = new[]
            {
                new RetailBatch { Id = 1, ExpiryDate = new DateOnly(2026, 12, 20), Quantity = 10m },
                new RetailBatch { Id = 2, ExpiryDate = new DateOnly(2027, 1, 20), Quantity = 10m, WrittenOff = 4m },
                new RetailBatch { Id = 3, ExpiryDate = new DateOnly(2026, 12, 25), Quantity = 5m },
            };
            var (left, rest) = RetailBatches.Allocate(batches, 9m);
            Assert.Equal(6m, left[2]);
            Assert.Equal(3m, left[3]);
            Assert.Equal(0m, left[1]);
            Assert.Equal(0m, rest);
            (left, rest) = RetailBatches.Allocate(batches, 30m);
            Assert.Equal(10m, left[1]);
            Assert.Equal(9m, rest);
            Assert.Equal(0m, RetailBatches.Allocate(batches, -3m).Left.Values.Sum());
            Assert.Equal(RetailBatches.Expired, RetailBatches.StatusOf(new DateOnly(2026, 12, 14), new DateOnly(2026, 12, 15), 30));
            Assert.Equal(RetailBatches.Soon, RetailBatches.StatusOf(new DateOnly(2026, 12, 15), new DateOnly(2026, 12, 15), 0));
            Assert.Equal(RetailBatches.Fine, RetailBatches.StatusOf(new DateOnly(2027, 1, 20), new DateOnly(2026, 12, 15), 30));
        }
    }
}
