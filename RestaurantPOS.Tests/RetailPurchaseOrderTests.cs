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
    // P7-01a (Mahesh, 15 Dec 2026): purchase orders. A draft is numbered per outlet, sent as text for WhatsApp or SMS, and
    // received in one or more deliveries, each a supplier bill that brings stock in.
    public class RetailPurchaseOrderTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailPurchaseOrderTests(WebApplicationFactory<Program> factory)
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

        private static object Order(string supplier, params object[] lines) =>
            new { supplier, supplierPhone = (string?)null, expectedOn = (string?)null, note = (string?)null, lines };

        private static object Delivery(string billNo, params object[] lines) =>
            new { billNo, billDate = DateTime.UtcNow.Date.AddDays(-1), lines };

        private static async Task<JsonElement> NewOrder(HttpClient owner, object body) =>
            await Read(await owner.PostAsync("/api/retail/purchase-orders", Json(body)), HttpStatusCode.Created);

        [Fact]
        public async Task A_draft_order_is_numbered_per_outlet_and_gives_text_to_share()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap");
            var rice = await AddProduct(owner, "Kolam Rice loose", "kg", 60m);

            var first = await NewOrder(owner, new
            {
                supplier = " Shree Traders ", supplierPhone = "+91 98765 43210", expectedOn = DateTime.UtcNow.Date.AddDays(3).ToString("yyyy-MM-dd"),
                note = "Fresh stock only",
                lines = new object[] { new { productId = soap, quantity = 24m, costPrice = 31.5m }, new { productId = rice, quantity = 25.5m } },
            });
            Assert.Equal(1, first.GetProperty("number").GetInt32());
            Assert.Equal("draft", first.GetProperty("status").GetString());
            Assert.Equal("Shree Traders", first.GetProperty("supplier").GetString());
            Assert.Equal("9876543210", first.GetProperty("supplierPhone").GetString());
            // Only lines with a cost count in the total: 24 x 31.50.
            Assert.Equal(756m, first.GetProperty("total").GetDecimal());
            var text = first.GetProperty("text").GetString()!;
            Assert.StartsWith("Purchase order PO-1\nTo: Shree Traders\nPlease deliver by ", text);
            Assert.Contains("1. Lifebuoy Soap: 24 pack\n2. Kolam Rice loose: 25.5 kg\nNote: Fresh stock only", text);
            Assert.Equal(24m, first.GetProperty("lines")[0].GetProperty("left").GetDecimal());

            var second = await NewOrder(owner, Order("Patel Distributors", new { productId = soap, quantity = 6m }));
            Assert.Equal(2, second.GetProperty("number").GetInt32());
            // Another outlet starts at 1 and doesn't see these orders.
            var outlet2 = As(f, "admin", outlet: "2");
            Assert.Empty((await Read(await outlet2.GetAsync("/api/retail/purchase-orders"))).EnumerateArray());
            Assert.Equal(HttpStatusCode.NotFound, (await outlet2.GetAsync($"/api/retail/purchase-orders/{second.GetProperty("id").GetInt32()}")).StatusCode);
            Assert.Equal(1, (await NewOrder(outlet2, Order("Shree Traders", new { productId = soap, quantity = 1m }))).GetProperty("number").GetInt32());

            var list = await Read(await owner.GetAsync("/api/retail/purchase-orders"));
            Assert.Equal(new[] { 2, 1 }, list.EnumerateArray().Select(r => r.GetProperty("number").GetInt32()).ToArray());
            Assert.Equal(2, list[1].GetProperty("lineCount").GetInt32());
        }

        [Fact]
        public async Task A_draft_can_be_changed_until_it_is_sent()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap");
            var tea = await AddProduct(owner, "Wagh Bakri Tea 250g", "pack", 140m);
            var order = await NewOrder(owner, Order("Shree Traders", new { productId = soap, quantity = 12m }));
            var id = order.GetProperty("id").GetInt32();

            var changed = await Read(await owner.PutAsync($"/api/retail/purchase-orders/{id}",
                Json(Order("Shree Traders", new { productId = tea, quantity = 10m, costPrice = 110m }, new { productId = soap, quantity = 6m }))));
            Assert.Equal(2, changed.GetProperty("lines").GetArrayLength());
            Assert.Equal("Wagh Bakri Tea 250g", changed.GetProperty("lines")[0].GetProperty("name").GetString());
            Assert.Equal(1100m, changed.GetProperty("total").GetDecimal());

            var sent = await Read(await owner.PostAsync($"/api/retail/purchase-orders/{id}/send", null));
            Assert.Equal("sent", sent.GetProperty("status").GetString());
            Assert.NotEqual(JsonValueKind.Null, sent.GetProperty("sentAt").ValueKind);
            // Sending again gives the same text and keeps the order sent.
            var again = await Read(await owner.PostAsync($"/api/retail/purchase-orders/{id}/send", null));
            Assert.Equal(sent.GetProperty("text").GetString(), again.GetProperty("text").GetString());

            Assert.Equal("Only a draft order can be changed. Close this one and make a new order for anything more.",
                await Refused(await owner.PutAsync($"/api/retail/purchase-orders/{id}", Json(Order("Shree Traders", new { productId = soap, quantity = 1m })))));
            Assert.Equal(2, (await Read(await owner.GetAsync($"/api/retail/purchase-orders/{id}"))).GetProperty("lines").GetArrayLength());
        }

        [Fact]
        public async Task Goods_are_received_against_the_order_in_two_deliveries()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap", "pack", 40m);
            var rice = await AddProduct(owner, "Kolam Rice loose", "kg", 60m);
            var order = await NewOrder(owner, Order("Shree Traders",
                new { productId = soap, quantity = 24m, costPrice = 31m }, new { productId = rice, quantity = 25m, costPrice = 48m }));
            var id = order.GetProperty("id").GetInt32();
            await Read(await owner.PostAsync($"/api/retail/purchase-orders/{id}/send", null));

            var bill = await Read(await owner.PostAsync($"/api/retail/purchase-orders/{id}/receive",
                Json(Delivery("ST-501", new { productId = soap, quantity = 12m, costPrice = 31.5m, mrp = 38m }))), HttpStatusCode.Created);
            Assert.Equal("Shree Traders", bill.GetProperty("supplier").GetString());
            Assert.Equal(id, bill.GetProperty("orderId").GetInt32());
            Assert.Equal(12m, await OnHand(owner, soap));
            var product = await Read(await owner.GetAsync($"/api/retail/products/{soap}"));
            Assert.Equal(31.5m, product.GetProperty("costPrice").GetDecimal());
            Assert.Equal(38m, product.GetProperty("mrp").GetDecimal());

            var part = await Read(await owner.GetAsync($"/api/retail/purchase-orders/{id}"));
            Assert.Equal("part", part.GetProperty("status").GetString());
            Assert.Equal(12m, part.GetProperty("lines")[0].GetProperty("received").GetDecimal());
            Assert.Equal(12m, part.GetProperty("lines")[0].GetProperty("left").GetDecimal());
            Assert.Equal(1, part.GetProperty("deliveries").GetArrayLength());

            // The second delivery brings a little more rice than ordered; the order is then fully received.
            await Read(await owner.PostAsync($"/api/retail/purchase-orders/{id}/receive",
                Json(Delivery("ST-517", new { productId = soap, quantity = 12m, costPrice = 31.5m }, new { productId = rice, quantity = 25.25m, costPrice = 48m }))),
                HttpStatusCode.Created);
            var done = await Read(await owner.GetAsync($"/api/retail/purchase-orders/{id}"));
            Assert.Equal("received", done.GetProperty("status").GetString());
            Assert.Equal(0m, done.GetProperty("lines")[1].GetProperty("left").GetDecimal());
            Assert.Equal(new[] { "ST-501", "ST-517" }, done.GetProperty("deliveries").EnumerateArray().Select(d => d.GetProperty("billNo").GetString()).ToArray());
            Assert.Equal(24m, await OnHand(owner, soap));
            Assert.Equal(25.25m, await OnHand(owner, rice));
            Assert.Equal(2, (await Read(await owner.GetAsync("/api/retail/purchases?q=shree"))).GetArrayLength());
            Assert.Empty((await Read(await owner.GetAsync("/api/retail/purchase-orders"))).EnumerateArray());
            Assert.Single((await Read(await owner.GetAsync("/api/retail/purchase-orders?status=received"))).EnumerateArray());
        }

        [Fact]
        public async Task Wrong_deliveries_are_refused_and_change_nothing()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap", "pack", 40m);
            var tea = await AddProduct(owner, "Wagh Bakri Tea 250g", "pack", 140m);
            var id = (await NewOrder(owner, Order("Shree Traders", new { productId = soap, quantity = 10m }))).GetProperty("id").GetInt32();
            async Task<string> Try(object body) => await Refused(await owner.PostAsync($"/api/retail/purchase-orders/{id}/receive", Json(body)));

            Assert.Equal("Line 1: this product is not on the order. Enter it as a separate supplier bill.",
                await Try(Delivery("ST-1", new { productId = tea, quantity = 1m, costPrice = 100m })));
            Assert.Equal("Type the supplier's bill number.", await Try(Delivery(" ", new { productId = soap, quantity = 1m, costPrice = 30m })));
            Assert.Equal("Add at least one product.", await Try(Delivery("ST-1")));
            Assert.Equal("Line 1: type the cost price.", await Try(Delivery("ST-1", new { productId = soap, quantity = 1m })));
            Assert.Equal("Line 1: Pieces and packs are counted in whole numbers.", await Try(Delivery("ST-1", new { productId = soap, quantity = 1.5m, costPrice = 30m })));
            Assert.Equal(0m, await OnHand(owner, soap));
            Assert.Equal("draft", (await Read(await owner.GetAsync($"/api/retail/purchase-orders/{id}"))).GetProperty("status").GetString());

            // A bill already typed on the purchase screen can't come in again through the order.
            await Read(await owner.PostAsync("/api/retail/purchases", Json(new { supplier = "Shree Traders", billNo = "ST-9", billDate = DateTime.UtcNow.Date,
                lines = new[] { new { productId = soap, quantity = 2m, costPrice = 30m } } })), HttpStatusCode.Created);
            var twice = await Read(await owner.PostAsync($"/api/retail/purchase-orders/{id}/receive",
                Json(Delivery("st-9", new { productId = soap, quantity = 2m, costPrice = 30m }))), HttpStatusCode.Conflict);
            Assert.Contains("already entered", twice.GetProperty("message").GetString());
            Assert.Equal(0m, (await Read(await owner.GetAsync($"/api/retail/purchase-orders/{id}"))).GetProperty("lines")[0].GetProperty("received").GetDecimal());
        }

        [Fact]
        public async Task Closing_cancels_an_order_with_nothing_received_and_closes_a_part_received_one()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap");
            var a = (await NewOrder(owner, Order("Shree Traders", new { productId = soap, quantity = 10m }))).GetProperty("id").GetInt32();
            var b = (await NewOrder(owner, Order("Patel Distributors", new { productId = soap, quantity = 10m }))).GetProperty("id").GetInt32();

            Assert.Equal("cancelled", (await Read(await owner.PostAsync($"/api/retail/purchase-orders/{a}/close", null))).GetProperty("status").GetString());
            await Read(await owner.PostAsync($"/api/retail/purchase-orders/{b}/receive",
                Json(Delivery("PD-1", new { productId = soap, quantity = 4m, costPrice = 30m }))), HttpStatusCode.Created);
            var closed = await Read(await owner.PostAsync($"/api/retail/purchase-orders/{b}/close", null));
            Assert.Equal("closed", closed.GetProperty("status").GetString());
            Assert.NotEqual(JsonValueKind.Null, closed.GetProperty("closedAt").ValueKind);

            Assert.Equal("This order is already closed.", await Refused(await owner.PostAsync($"/api/retail/purchase-orders/{b}/close", null)));
            Assert.Equal("This order is closed. Enter more goods as a new supplier bill.", await Refused(await owner.PostAsync($"/api/retail/purchase-orders/{b}/receive",
                Json(Delivery("PD-2", new { productId = soap, quantity = 1m, costPrice = 30m })))));
            Assert.Equal("This order is closed, so it can't be sent again.", await Refused(await owner.PostAsync($"/api/retail/purchase-orders/{a}/send", null)));
            Assert.Equal(4m, await OnHand(owner, soap));
            Assert.Equal(2, (await Read(await owner.GetAsync("/api/retail/purchase-orders?status=all"))).GetArrayLength());
        }

        [Fact]
        public async Task Low_stock_suggestions_fill_up_to_twice_the_reorder_level_less_what_is_on_order()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap");
            var rice = await AddProduct(owner, "Kolam Rice loose", "kg", 60m);
            var tea = await AddProduct(owner, "Wagh Bakri Tea 250g", "pack", 140m);
            await Read(await owner.PutAsync($"/api/retail/stock/{soap}/reorder", Json(new { level = 10m })));
            await Read(await owner.PutAsync($"/api/retail/stock/{rice}/reorder", Json(new { level = 5m })));
            await Read(await owner.PutAsync($"/api/retail/stock/{tea}/reorder", Json(new { level = 2m })));
            await Read(await owner.PostAsync($"/api/retail/stock/{soap}/count", Json(new { counted = 4m })));
            await Read(await owner.PostAsync($"/api/retail/stock/{rice}/count", Json(new { counted = 1.25m })));
            await Read(await owner.PostAsync($"/api/retail/stock/{tea}/count", Json(new { counted = 9m })));

            var rows = await Read(await owner.GetAsync("/api/retail/purchase-orders/suggest"));
            Assert.Equal(new[] { "Kolam Rice loose", "Lifebuoy Soap" }, rows.EnumerateArray().Select(r => r.GetProperty("name").GetString()).ToArray());
            Assert.Equal(8.75m, rows[0].GetProperty("quantity").GetDecimal());
            Assert.Equal(16m, rows[1].GetProperty("quantity").GetDecimal());
            Assert.Equal(30m, rows[1].GetProperty("costPrice").GetDecimal());

            await NewOrder(owner, Order("Shree Traders", new { productId = soap, quantity = 10m }));
            var after = await Read(await owner.GetAsync("/api/retail/purchase-orders/suggest"));
            var soapRow = after.EnumerateArray().Single(r => r.GetProperty("productId").GetInt32() == soap);
            Assert.Equal(10m, soapRow.GetProperty("onOrder").GetDecimal());
            Assert.Equal(6m, soapRow.GetProperty("quantity").GetDecimal());

            // supplier= keeps the products last bought from that supplier.
            await Read(await owner.PostAsync("/api/retail/purchases", Json(new { supplier = "Patel Distributors", billNo = "PD-1", billDate = DateTime.UtcNow.Date,
                lines = new[] { new { productId = rice, quantity = 0.5m, costPrice = 48m } } })), HttpStatusCode.Created);
            var patel = await Read(await owner.GetAsync("/api/retail/purchase-orders/suggest?supplier=patel%20distributors"));
            Assert.Equal(rice, patel.EnumerateArray().Single().GetProperty("productId").GetInt32());
            Assert.Empty((await Read(await owner.GetAsync("/api/retail/purchase-orders/suggest?supplier=Shree%20Traders"))).EnumerateArray());
        }

        [Fact]
        public async Task Wrong_orders_are_refused()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap");
            var good = new { productId = soap, quantity = 2m };
            async Task<string> Try(object body) => await Refused(await owner.PostAsync("/api/retail/purchase-orders", Json(body)));

            Assert.Equal("Type the supplier's name.", await Try(Order(" ", good)));
            Assert.Equal("Type the supplier's 10-digit mobile number, or leave it empty.",
                await Try(new { supplier = "Shree Traders", supplierPhone = "12345", lines = new[] { good } }));
            Assert.Equal("The delivery date can't be in the past.",
                await Try(new { supplier = "Shree Traders", expectedOn = DateTime.UtcNow.Date.AddDays(-5).ToString("yyyy-MM-dd"), lines = new[] { good } }));
            Assert.Equal("Keep the note to 200 letters.", await Try(new { supplier = "Shree Traders", note = new string('a', 201), lines = new[] { good } }));
            Assert.Equal("Add at least one product.", await Try(Order("Shree Traders")));
            Assert.Equal("Line 1: this product is not in your list.", await Try(Order("Shree Traders", new { productId = 9999, quantity = 1m })));
            Assert.Equal("Line 2: this product is already on the order. Change the quantity on its first line.", await Try(Order("Shree Traders", good, good)));
            Assert.Equal("Line 1: Pieces and packs are counted in whole numbers.", await Try(Order("Shree Traders", new { productId = soap, quantity = 2.5m })));
            Assert.Equal("Line 1: type the quantity.", await Try(Order("Shree Traders", new { productId = soap })));
            Assert.Equal("Line 1: use at most 2 decimals in the cost price.", await Try(Order("Shree Traders", new { productId = soap, quantity = 1m, costPrice = 30.555m })));
            Assert.Empty((await Read(await owner.GetAsync("/api/retail/purchase-orders?status=all"))).EnumerateArray());

            Assert.Equal("9876543210", RetailPurchaseOrdersMobile("098765-43210"));
            Assert.Null(RetailPurchaseOrdersMobile("5876543210"));
        }

        private static string? RetailPurchaseOrdersMobile(string value) => POSSystem.Retail.RetailPurchaseOrders.Mobile(value);

        [Fact]
        public async Task Only_owners_and_managers_use_purchase_orders()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap");
            var id = (await NewOrder(As(f, "manager"), Order("Shree Traders", new { productId = soap, quantity = 2m }))).GetProperty("id").GetInt32();
            foreach (var role in new[] { "cashier", "waiter", "kitchen" })
            {
                Assert.Equal(HttpStatusCode.Forbidden, (await As(f, role).GetAsync("/api/retail/purchase-orders")).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await As(f, role).PostAsync($"/api/retail/purchase-orders/{id}/receive",
                    Json(Delivery("X-1", new { productId = soap, quantity = 1m, costPrice = 30m })))).StatusCode);
            }
            Assert.Equal(0m, await OnHand(owner, soap));
        }
    }
}
