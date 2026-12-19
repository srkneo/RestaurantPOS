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
    // RTL07a: grocery stock as a ledger of moves per outlet. Paid bills take stock out, counts and damage correct it,
    // and a reorder level marks low stock.
    public class RetailStockTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailStockTests(WebApplicationFactory<Program> factory)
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

        private static async Task<JsonElement> RowOf(HttpClient owner, int productId) =>
            (await Read(await owner.GetAsync("/api/retail/stock"))).EnumerateArray().Single(r => r.GetProperty("productId").GetInt32() == productId);

        [Fact]
        public async Task A_paid_bill_takes_stock_out_and_a_held_bill_does_not()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap");
            var rice = await AddProduct(owner, "Kolam Rice loose", "kg", 60m);
            await Read(await owner.PostAsync($"/api/retail/stock/{soap}/count", Json(new { counted = 10m })));
            await Read(await owner.PostAsync($"/api/retail/stock/{rice}/count", Json(new { counted = 25m })));

            var cashier = As(f, "cashier");
            var lines = new object[] { new { productId = soap, quantity = 3m }, new { productId = rice, quantity = 1.25m } };
            await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines, hold = true })));
            Assert.Equal(10m, (await RowOf(owner, soap)).GetProperty("onHand").GetDecimal());

            var paid = await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines, cash = 500m })));
            Assert.Equal(7m, (await RowOf(owner, soap)).GetProperty("onHand").GetDecimal());
            Assert.Equal(23.75m, (await RowOf(owner, rice)).GetProperty("onHand").GetDecimal());

            var moves = await Read(await owner.GetAsync($"/api/retail/stock/{soap}/moves"));
            var sale = moves[0];
            Assert.Equal("sale", sale.GetProperty("kind").GetString());
            Assert.Equal(-3m, sale.GetProperty("quantity").GetDecimal());
            Assert.Equal(paid.GetProperty("id").GetInt32(), sale.GetProperty("retailSaleId").GetInt32());
            Assert.Equal("count", moves[1].GetProperty("kind").GetString());

            // Selling more than is in stock is allowed; the stock shows below 0 until the purchase is entered.
            await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = new[] { new { productId = soap, quantity = 9m } }, cash = 400m })));
            Assert.Equal(-2m, (await RowOf(owner, soap)).GetProperty("onHand").GetDecimal());
        }

        [Fact]
        public async Task A_count_becomes_the_stock_and_wrong_quantities_are_refused()
        {
            using var f = Build();
            var owner = As(f, "manager");
            var soap = await AddProduct(As(f, "admin"), "Lifebuoy Soap");
            var rice = await AddProduct(As(f, "admin"), "Kolam Rice loose", "kg", 60m);

            var row = await Read(await owner.PostAsync($"/api/retail/stock/{soap}/count", Json(new { counted = 12m, note = "Shelf count" })));
            Assert.Equal(12m, row.GetProperty("onHand").GetDecimal());
            Assert.Equal(360m, row.GetProperty("stockValue").GetDecimal());
            await Read(await owner.PostAsync($"/api/retail/stock/{soap}/count", Json(new { counted = 12m })));
            await Read(await owner.PostAsync($"/api/retail/stock/{soap}/count", Json(new { counted = 9m })));
            var moves = await Read(await owner.GetAsync($"/api/retail/stock/{soap}/moves"));
            Assert.Equal(2, moves.GetArrayLength());
            Assert.Equal(-3m, moves[0].GetProperty("quantity").GetDecimal());
            Assert.Equal("Shelf count", moves[1].GetProperty("note").GetString());

            Assert.Equal(0.75m, (await Read(await owner.PostAsync($"/api/retail/stock/{rice}/count", Json(new { counted = 0.75m })))).GetProperty("onHand").GetDecimal());
            Assert.Contains("whole numbers", await Refused(await owner.PostAsync($"/api/retail/stock/{soap}/count", Json(new { counted = 1.5m }))));
            Assert.Contains("3 decimals", await Refused(await owner.PostAsync($"/api/retail/stock/{rice}/count", Json(new { counted = 0.7505m }))));
            Assert.Contains("0 or more", await Refused(await owner.PostAsync($"/api/retail/stock/{soap}/count", Json(new { counted = -1m }))));
            Assert.Contains("0 or more", await Refused(await owner.PostAsync($"/api/retail/stock/{soap}/count", Json(new { counted = 100001m }))));
            Assert.Contains("counted quantity", await Refused(await owner.PostAsync($"/api/retail/stock/{soap}/count", Json(new { }))));
            Assert.Equal(HttpStatusCode.NotFound, (await owner.PostAsync("/api/retail/stock/9999/count", Json(new { counted = 1m }))).StatusCode);
        }

        [Fact]
        public async Task Damage_needs_a_reason_and_takes_stock_out()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap");
            await Read(await owner.PostAsync($"/api/retail/stock/{soap}/count", Json(new { counted = 5m })));

            Assert.Contains("Say why", await Refused(await owner.PostAsync($"/api/retail/stock/{soap}/damage", Json(new { quantity = 1m, note = " " }))));
            Assert.Contains("more than 0", await Refused(await owner.PostAsync($"/api/retail/stock/{soap}/damage", Json(new { quantity = 0m, note = "Broken" }))));
            Assert.Contains("damaged", await Refused(await owner.PostAsync($"/api/retail/stock/{soap}/damage", Json(new { note = "Broken" }))));
            var row = await Read(await owner.PostAsync($"/api/retail/stock/{soap}/damage", Json(new { quantity = 2m, note = "Expired on 10 Dec" })));
            Assert.Equal(3m, row.GetProperty("onHand").GetDecimal());
            var moves = await Read(await owner.GetAsync($"/api/retail/stock/{soap}/moves"));
            Assert.Equal("damage", moves[0].GetProperty("kind").GetString());
            Assert.Equal("Expired on 10 Dec", moves[0].GetProperty("note").GetString());
        }

        [Fact]
        public async Task A_reorder_level_marks_low_stock_and_can_be_cleared()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap");
            var tea = await AddProduct(owner, "Wagh Bakri Tea");
            await Read(await owner.PostAsync($"/api/retail/stock/{soap}/count", Json(new { counted = 4m })));
            await Read(await owner.PostAsync($"/api/retail/stock/{tea}/count", Json(new { counted = 40m })));

            var row = await Read(await owner.PutAsync($"/api/retail/stock/{soap}/reorder", Json(new { level = 5m })));
            Assert.True(row.GetProperty("low").GetBoolean());
            await Read(await owner.PutAsync($"/api/retail/stock/{tea}/reorder", Json(new { level = 10m })));
            var low = await Read(await owner.GetAsync("/api/retail/stock?low=true"));
            Assert.Equal(new[] { soap }, low.EnumerateArray().Select(r => r.GetProperty("productId").GetInt32()).ToArray());
            var found = await Read(await owner.GetAsync("/api/retail/stock?q=wagh"));
            Assert.Equal(new[] { tea }, found.EnumerateArray().Select(r => r.GetProperty("productId").GetInt32()).ToArray());

            Assert.Contains("whole numbers", await Refused(await owner.PutAsync($"/api/retail/stock/{soap}/reorder", Json(new { level = 2.5m }))));
            var cleared = await Read(await owner.PutAsync($"/api/retail/stock/{soap}/reorder", Json(new { level = (decimal?)null })));
            Assert.False(cleared.GetProperty("low").GetBoolean());
            Assert.Equal(JsonValueKind.Null, cleared.GetProperty("reorderLevel").ValueKind);
        }

        [Fact]
        public async Task Stock_is_per_outlet_and_per_shop_and_only_for_owners_and_managers()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddProduct(owner, "Lifebuoy Soap");
            await Read(await owner.PostAsync($"/api/retail/stock/{soap}/count", Json(new { counted = 8m })));

            var outlet2 = As(f, "admin", outlet: "2");
            Assert.Equal(0m, (await RowOf(outlet2, soap)).GetProperty("onHand").GetDecimal());
            Assert.Equal(0, (await Read(await outlet2.GetAsync($"/api/retail/stock/{soap}/moves"))).GetArrayLength());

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
            Assert.Empty((await Read(await stranger.GetAsync("/api/retail/stock"))).EnumerateArray());
            Assert.Equal(HttpStatusCode.NotFound, (await stranger.GetAsync($"/api/retail/stock/{soap}/moves")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await stranger.PostAsync($"/api/retail/stock/{soap}/count", Json(new { counted = 1m }))).StatusCode);

            foreach (var role in new[] { "cashier", "waiter", "kitchen" })
            {
                Assert.Equal(HttpStatusCode.Forbidden, (await As(f, role).GetAsync("/api/retail/stock")).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await As(f, role).PostAsync($"/api/retail/stock/{soap}/count", Json(new { counted = 1m }))).StatusCode);
            }
        }
    }
}
