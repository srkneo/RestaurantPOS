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
    // RTL07b: purchase entry. A supplier's bill brings stock in, sets cost prices and MRP, and is entered only once.
    public class RetailPurchaseTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailPurchaseTests(WebApplicationFactory<Program> factory)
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

        [Fact]
        public async Task A_purchase_brings_stock_in_and_updates_cost_and_mrp()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap", "pack", 40m);
            var rice = await AddProduct(owner, "Kolam Rice loose", "kg", 60m);

            var saved = await Read(await owner.PostAsync("/api/retail/purchases", Json(Bill(" Shree Traders ", "ST-1042",
                new { productId = soap, quantity = 24m, costPrice = 31.5m, mrp = 38m },
                new { productId = rice, quantity = 25.5m, costPrice = 48m }))), HttpStatusCode.Created);
            var id = saved.GetProperty("id").GetInt32();
            Assert.Equal("Shree Traders", saved.GetProperty("supplier").GetString());
            Assert.Equal(1980m, saved.GetProperty("total").GetDecimal());
            Assert.Equal(2, saved.GetProperty("lines").GetArrayLength());
            Assert.Equal("Lifebuoy Soap", saved.GetProperty("lines")[0].GetProperty("name").GetString());

            Assert.Equal(24m, await OnHand(owner, soap));
            Assert.Equal(25.5m, await OnHand(owner, rice));
            var moves = await Read(await owner.GetAsync($"/api/retail/stock/{soap}/moves"));
            Assert.Equal("purchase", moves[0].GetProperty("kind").GetString());
            Assert.Equal(id, moves[0].GetProperty("retailPurchaseId").GetInt32());

            // The new MRP is below the old selling price, so the selling price comes down to it.
            var product = await Read(await owner.GetAsync($"/api/retail/products/{soap}"));
            Assert.Equal(31.5m, product.GetProperty("costPrice").GetDecimal());
            Assert.Equal(38m, product.GetProperty("mrp").GetDecimal());
            Assert.Equal(38m, product.GetProperty("sellingPrice").GetDecimal());
            var riceRow = await Read(await owner.GetAsync($"/api/retail/products/{rice}"));
            Assert.Equal(60m, riceRow.GetProperty("mrp").GetDecimal());
            Assert.Equal(48m, riceRow.GetProperty("costPrice").GetDecimal());

            var list = await Read(await owner.GetAsync("/api/retail/purchases?q=shree"));
            Assert.Equal(1, list.GetArrayLength());
            Assert.Equal(2, list[0].GetProperty("lineCount").GetInt32());
            Assert.Empty((await Read(await owner.GetAsync("/api/retail/purchases?q=patel"))).EnumerateArray());
            var detail = await Read(await owner.GetAsync($"/api/retail/purchases/{id}"));
            Assert.Equal("ST-1042", detail.GetProperty("billNo").GetString());
            Assert.Equal("kg", detail.GetProperty("lines")[1].GetProperty("unit").GetString());
        }

        [Fact]
        public async Task The_same_supplier_bill_is_entered_only_once()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap");
            var line = new { productId = soap, quantity = 12m, costPrice = 30m };
            await Read(await owner.PostAsync("/api/retail/purchases", Json(Bill("Shree Traders", "ST-1042", line))), HttpStatusCode.Created);

            var again = await Read(await owner.PostAsync("/api/retail/purchases", Json(Bill("shree traders ", "ST-1042", line))), HttpStatusCode.Conflict);
            Assert.Contains("already entered", again.GetProperty("message").GetString());
            Assert.Equal(12m, await OnHand(owner, soap));

            // The same bill number from another supplier is a different bill.
            await Read(await owner.PostAsync("/api/retail/purchases", Json(Bill("Patel Distributors", "ST-1042", line))), HttpStatusCode.Created);
            Assert.Equal(24m, await OnHand(owner, soap));
        }

        [Fact]
        public async Task Wrong_bills_are_refused_and_change_nothing()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap", "pack", 40m);
            var good = new { productId = soap, quantity = 2m, costPrice = 30m };
            async Task<string> Try(object body) => await Refused(await owner.PostAsync("/api/retail/purchases", Json(body)));

            Assert.Equal("Type the supplier's name.", await Try(Bill(" ", "A1", good)));
            Assert.Equal("Type the supplier's bill number.", await Try(Bill("Shree Traders", "", good)));
            Assert.Equal("Add at least one product.", await Try(Bill("Shree Traders", "A1")));
            Assert.Equal("The bill date can't be in the future.",
                await Try(new { supplier = "Shree Traders", billNo = "A1", billDate = DateTime.UtcNow.Date.AddDays(5), lines = new[] { good } }));
            Assert.Equal("Line 1: this product is not in your list.", await Try(Bill("Shree Traders", "A1", new { productId = 9999, quantity = 1m, costPrice = 5m })));
            Assert.Equal("Line 2: this product is already on the bill. Change the quantity on its first line.", await Try(Bill("Shree Traders", "A1", good, good)));
            Assert.Equal("Line 1: Pieces and packs are counted in whole numbers.", await Try(Bill("Shree Traders", "A1", new { productId = soap, quantity = 1.5m, costPrice = 30m })));
            Assert.Equal("Line 1: type the cost price.", await Try(Bill("Shree Traders", "A1", new { productId = soap, quantity = 1m })));
            Assert.Equal("Line 1: the cost price must be more than 0, up to 10,00,000.", await Try(Bill("Shree Traders", "A1", new { productId = soap, quantity = 1m, costPrice = 0m })));
            Assert.Equal("Line 1: the cost price is more than the MRP. Check the bill.", await Try(Bill("Shree Traders", "A1", new { productId = soap, quantity = 1m, costPrice = 41m })));
            Assert.Equal("Line 1: the cost price is more than the MRP. Check the bill.", await Try(Bill("Shree Traders", "A1", new { productId = soap, quantity = 1m, costPrice = 30m, mrp = 25m })));

            Assert.Equal(0m, await OnHand(owner, soap));
            Assert.Empty((await Read(await owner.GetAsync("/api/retail/purchases"))).EnumerateArray());
            var product = await Read(await owner.GetAsync($"/api/retail/products/{soap}"));
            Assert.Equal(40m, product.GetProperty("mrp").GetDecimal());
        }

        [Fact]
        public async Task Purchases_are_per_outlet_and_per_shop_and_only_for_owners_and_managers()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap");
            var saved = await Read(await owner.PostAsync("/api/retail/purchases",
                Json(Bill("Shree Traders", "ST-1", new { productId = soap, quantity = 6m, costPrice = 30m }))), HttpStatusCode.Created);
            var id = saved.GetProperty("id").GetInt32();
            await Read(await As(f, "manager").GetAsync($"/api/retail/purchases/{id}"));

            var outlet2 = As(f, "admin", outlet: "2");
            Assert.Empty((await Read(await outlet2.GetAsync("/api/retail/purchases"))).EnumerateArray());
            Assert.Equal(HttpStatusCode.NotFound, (await outlet2.GetAsync($"/api/retail/purchases/{id}")).StatusCode);
            Assert.Equal(0m, await OnHand(outlet2, soap));

            int otherTenant;
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var tenant = new Tenant { Name = "Patel Kirana", IsActive = true };
                db.Tenants.Add(tenant);
                db.SaveChanges();
                otherTenant = tenant.Id;
            }
            var stranger = As(f, "admin", otherTenant.ToString());
            Assert.Empty((await Read(await stranger.GetAsync("/api/retail/purchases"))).EnumerateArray());
            Assert.Equal(HttpStatusCode.NotFound, (await stranger.GetAsync($"/api/retail/purchases/{id}")).StatusCode);
            Assert.Equal("Line 1: this product is not in your list.", await Refused(await stranger.PostAsync("/api/retail/purchases",
                Json(Bill("Shree Traders", "ST-2", new { productId = soap, quantity = 1m, costPrice = 30m })))));

            foreach (var role in new[] { "cashier", "waiter", "kitchen" })
            {
                Assert.Equal(HttpStatusCode.Forbidden, (await As(f, role).GetAsync("/api/retail/purchases")).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await As(f, role).PostAsync("/api/retail/purchases",
                    Json(Bill("Shree Traders", "ST-3", new { productId = soap, quantity = 1m, costPrice = 30m })))).StatusCode);
            }
            Assert.Equal(6m, await OnHand(owner, soap));
        }
    }
}
