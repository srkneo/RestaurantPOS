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
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // P7-02a (Mahesh, 15 Dec 2026): stock takes. Scans add up per product, cashiers count blind, posting turns the
    // differences into count moves and nothing changes stock before that.
    public class RetailStockTakeTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailStockTakeTests(WebApplicationFactory<Program> factory)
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

        private static async Task<int> AddProduct(HttpClient owner, string name, string unit = "pack", string? shortCode = null,
            string? category = null, int? plu = null)
        {
            var added = await Read(await owner.PostAsync("/api/retail/products",
                Json(new { name, gstRate = 5m, mrp = 40m, sellingPrice = 40m, costPrice = 30m, unit, shortCode, category, plu })), HttpStatusCode.Created);
            return added.GetProperty("id").GetInt32();
        }

        private static async Task SetStock(HttpClient owner, int productId, decimal counted) =>
            await Read(await owner.PostAsync($"/api/retail/stock/{productId}/count", Json(new { counted, note = "Opening" })));

        private static async Task<decimal> OnHand(HttpClient owner, int productId) =>
            (await Read(await owner.GetAsync("/api/retail/stock"))).EnumerateArray()
                .Single(r => r.GetProperty("productId").GetInt32() == productId).GetProperty("onHand").GetDecimal();

        private static async Task<JsonElement> Start(HttpClient owner, string? category = null) =>
            await Read(await owner.PostAsync("/api/retail/stock-takes", Json(new { category, note = (string?)null })), HttpStatusCode.Created);

        private static Task<HttpResponseMessage> Scan(HttpClient client, int take, object body) =>
            client.PostAsync($"/api/retail/stock-takes/{take}/scan", Json(body));

        private static Task<HttpResponseMessage> Post(HttpClient client, int take, bool zeroUncounted = false) =>
            client.PostAsync($"/api/retail/stock-takes/{take}/post", Json(new { zeroUncounted }));

        private static JsonElement LineOf(JsonElement take, int productId) =>
            take.GetProperty("lines").EnumerateArray().Single(l => l.GetProperty("productId").GetInt32() == productId);

        [Fact]
        public async Task Scans_add_up_a_typed_count_replaces_them_and_posting_saves_the_differences()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var salt = await AddProduct(owner, "Tata Salt 1 kg", shortCode: "SALT");
            var sugar = await AddProduct(owner, "Sugar loose", "kg", "SUG");
            var soap = await AddProduct(owner, "Lifebuoy Soap", shortCode: "SOAP");
            await SetStock(owner, salt, 10m);
            await SetStock(owner, sugar, 5m);
            await SetStock(owner, soap, 3m);

            var take = await Start(owner);
            var id = take.GetProperty("id").GetInt32();
            Assert.Equal(1, take.GetProperty("number").GetInt32());
            Assert.Equal("open", take.GetProperty("status").GetString());
            Assert.Equal(3, take.GetProperty("notCounted").GetInt32());

            var first = await Read(await Scan(owner, id, new { code = "salt" }));
            Assert.Equal(1m, first.GetProperty("added").GetDecimal());
            Assert.Equal(2m, (await Read(await Scan(owner, id, new { code = "SALT" }))).GetProperty("counted").GetDecimal());
            Assert.Equal(8m, (await Read(await owner.PutAsync($"/api/retail/stock-takes/{id}/products/{salt}", Json(new { counted = 8m })))).GetProperty("counted").GetDecimal());
            Assert.Equal(4.5m, (await Read(await Scan(owner, id, new { productId = sugar, quantity = 4.5m }))).GetProperty("counted").GetDecimal());

            var open = await Read(await owner.GetAsync($"/api/retail/stock-takes/{id}"));
            Assert.Equal(2, open.GetProperty("counted").GetInt32());
            Assert.Equal(1, open.GetProperty("notCounted").GetInt32());
            Assert.Equal(10m, LineOf(open, salt).GetProperty("before").GetDecimal());
            Assert.Equal(-2m, LineOf(open, salt).GetProperty("difference").GetDecimal());
            Assert.Equal(3, LineOf(open, salt).GetProperty("scans").GetInt32());
            // Nothing changes stock before the take is posted.
            Assert.Equal(10m, await OnHand(owner, salt));
            var missing = await Read(await owner.GetAsync($"/api/retail/stock-takes/{id}/missing"));
            Assert.Equal(soap, missing.EnumerateArray().Single().GetProperty("productId").GetInt32());

            var posted = await Read(await Post(owner, id));
            Assert.Equal("posted", posted.GetProperty("status").GetString());
            Assert.Equal(2, posted.GetProperty("less").GetInt32());
            // 2 salt and 0.5 kg sugar short at cost 30.
            Assert.Equal(75m, posted.GetProperty("shortValue").GetDecimal());
            Assert.Equal(8m, await OnHand(owner, salt));
            Assert.Equal(4.5m, await OnHand(owner, sugar));
            Assert.Equal(3m, await OnHand(owner, soap));
            var moves = await Read(await owner.GetAsync($"/api/retail/stock/{salt}/moves"));
            Assert.Equal("Stock take 1", moves[0].GetProperty("note").GetString());
            Assert.Equal("count", moves[0].GetProperty("kind").GetString());

            var list = await Read(await owner.GetAsync("/api/retail/stock-takes"));
            Assert.Equal(2, list[0].GetProperty("products").GetInt32());
            Assert.Equal(75m, list[0].GetProperty("shortValue").GetDecimal());
            Assert.Equal(2, (await Start(owner)).GetProperty("number").GetInt32());
        }

        [Fact]
        public async Task Moves_after_a_product_is_counted_still_come_off()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var oil = await AddProduct(owner, "Fortune Oil 1 l", shortCode: "OIL");
            await SetStock(owner, oil, 10m);
            var id = (await Start(owner)).GetProperty("id").GetInt32();
            await Read(await owner.PutAsync($"/api/retail/stock-takes/{id}/products/{oil}", Json(new { counted = 9m })));
            // Two packs leave the shelf after it was counted.
            await Read(await owner.PostAsync($"/api/retail/stock/{oil}/damage", Json(new { quantity = 2m, note = "Leaking" })));
            Assert.Equal(8m, await OnHand(owner, oil));
            await Read(await Post(owner, id));
            // Counted 9 against 10 before: 1 short, and the 2 damaged after counting stay out.
            Assert.Equal(7m, await OnHand(owner, oil));
        }

        [Fact]
        public async Task A_category_take_counts_only_its_products_and_can_set_uncounted_ones_to_zero()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var toor = await AddProduct(owner, "Toor dal loose", "kg", "TOOR", "Dal");
            var moong = await AddProduct(owner, "Moong dal loose", "kg", "MOONG", "Dal");
            var oil = await AddProduct(owner, "Fortune Oil 1 l", shortCode: "OIL", category: "Oil");
            await SetStock(owner, toor, 20m);
            await SetStock(owner, moong, 6m);
            await SetStock(owner, oil, 12m);

            Assert.Equal("No product on sale is in the category Masala.",
                await Message(await owner.PostAsync("/api/retail/stock-takes", Json(new { category = "Masala" })), HttpStatusCode.BadRequest));
            var take = await Start(owner, " dal ");
            var id = take.GetProperty("id").GetInt32();
            Assert.Equal("Dal", take.GetProperty("category").GetString());
            Assert.Equal(2, take.GetProperty("notCounted").GetInt32());
            Assert.Equal("Fortune Oil 1 l is not in Dal, so it is not part of this stock take.",
                await Message(await Scan(owner, id, new { code = "OIL" }), HttpStatusCode.BadRequest));
            Assert.Equal("Type the kg of Toor dal loose you counted, for example 0.750.",
                await Message(await Scan(owner, id, new { code = "TOOR" }), HttpStatusCode.BadRequest));
            await Read(await Scan(owner, id, new { code = "TOOR", quantity = 21.25m }));

            var posted = await Read(await Post(owner, id, zeroUncounted: true));
            Assert.Equal(1, posted.GetProperty("zeroed").GetInt32());
            Assert.Equal(1, posted.GetProperty("more").GetInt32());
            // 1.25 kg extra at 30; 6 kg Moong not counted, set to 0 at 30.
            Assert.Equal(37.5m, posted.GetProperty("extraValue").GetDecimal());
            Assert.Equal(180m, posted.GetProperty("shortValue").GetDecimal());
            Assert.Equal(21.25m, await OnHand(owner, toor));
            Assert.Equal(0m, await OnHand(owner, moong));
            Assert.Equal(12m, await OnHand(owner, oil));
            var moves = await Read(await owner.GetAsync($"/api/retail/stock/{moong}/moves"));
            Assert.Equal("Stock take 1, not counted", moves[0].GetProperty("note").GetString());
        }

        [Fact]
        public async Task Cashiers_scan_blind_and_only_owners_and_managers_start_post_and_cancel()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var salt = await AddProduct(owner, "Tata Salt 1 kg", shortCode: "SALT");
            await SetStock(owner, salt, 10m);
            var cashier = As(f, "cashier");
            Assert.Equal(HttpStatusCode.NoContent, (await cashier.GetAsync("/api/retail/stock-takes/current")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await cashier.PostAsync("/api/retail/stock-takes", Json(new { }))).StatusCode);

            var manager = As(f, "manager");
            var id = (await Start(manager)).GetProperty("id").GetInt32();
            await Read(await Scan(cashier, id, new { code = "SALT", quantity = 6m }));
            var seen = await Read(await cashier.GetAsync("/api/retail/stock-takes/current"));
            var line = LineOf(seen, salt);
            Assert.Equal(6m, line.GetProperty("counted").GetDecimal());
            Assert.Equal(JsonValueKind.Null, line.GetProperty("before").ValueKind);
            Assert.Equal(JsonValueKind.Null, line.GetProperty("difference").ValueKind);
            Assert.Equal(0m, seen.GetProperty("shortValue").GetDecimal());

            Assert.Equal(HttpStatusCode.Forbidden, (await Post(cashier, id)).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await cashier.PostAsync($"/api/retail/stock-takes/{id}/cancel", null)).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await cashier.GetAsync("/api/retail/stock-takes")).StatusCode);
            Assert.Equal(-4m, LineOf(await Read(await manager.GetAsync($"/api/retail/stock-takes/{id}")), salt).GetProperty("difference").GetDecimal());
            await Read(await Post(manager, id));
            Assert.Equal(6m, await OnHand(owner, salt));
        }

        [Fact]
        public async Task Undo_takes_one_scan_back()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var salt = await AddProduct(owner, "Tata Salt 1 kg", shortCode: "SALT");
            await SetStock(owner, salt, 10m);
            var id = (await Start(owner)).GetProperty("id").GetInt32();
            var first = (await Read(await Scan(owner, id, new { code = "SALT", quantity = 5m }))).GetProperty("countId").GetInt32();
            await Read(await Scan(owner, id, new { code = "SALT", quantity = 3m }));
            var undone = await Read(await owner.DeleteAsync($"/api/retail/stock-takes/{id}/counts/{first}"));
            Assert.Equal(-5m, undone.GetProperty("added").GetDecimal());
            Assert.Equal(3m, undone.GetProperty("counted").GetDecimal());
            // The stock before counting stays with the product.
            Assert.Equal(10m, LineOf(await Read(await owner.GetAsync($"/api/retail/stock-takes/{id}")), salt).GetProperty("before").GetDecimal());
            Assert.Equal(HttpStatusCode.NotFound, (await owner.DeleteAsync($"/api/retail/stock-takes/{id}/counts/{first}")).StatusCode);
        }

        [Fact]
        public async Task Wrong_scans_and_closed_takes_are_refused()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var salt = await AddProduct(owner, "Tata Salt 1 kg", shortCode: "SALT");
            var take = await Start(owner);
            var id = take.GetProperty("id").GetInt32();
            Assert.Equal("Stock take 1 is still open. Post it or cancel it before starting another.",
                await Message(await owner.PostAsync("/api/retail/stock-takes", Json(new { })), HttpStatusCode.Conflict));
            Assert.Equal("Count at least one product before posting.", await Message(await Post(owner, id), HttpStatusCode.BadRequest));
            Assert.Equal("No product has this barcode or short code.", await Message(await Scan(owner, id, new { code = "NOPE" }), HttpStatusCode.NotFound));
            Assert.Equal("Scan a barcode, or type the product's code.", await Message(await Scan(owner, id, new { code = " " }), HttpStatusCode.BadRequest));
            Assert.Equal("Pieces and packs are counted in whole numbers.",
                await Message(await Scan(owner, id, new { code = "SALT", quantity = 1.5m }), HttpStatusCode.BadRequest));
            Assert.Equal("The quantity must be more than 0, up to 1,00,000.",
                await Message(await Scan(owner, id, new { code = "SALT", quantity = -2m }), HttpStatusCode.BadRequest));
            Assert.Equal("The quantity must be 0 or more, up to 1,00,000.",
                await Message(await owner.PutAsync($"/api/retail/stock-takes/{id}/products/{salt}", Json(new { counted = -1m })), HttpStatusCode.BadRequest));

            await Read(await owner.PostAsync($"/api/retail/stock-takes/{id}/cancel", null));
            Assert.Equal("Stock take 1 was cancelled. Start a new one to count again.",
                await Message(await Scan(owner, id, new { code = "SALT" }), HttpStatusCode.BadRequest));
            var next = (await Start(owner)).GetProperty("id").GetInt32();
            await Read(await Scan(owner, next, new { code = "SALT" }));
            await Read(await Post(owner, next));
            Assert.Equal("Stock take 2 is already posted. Start a new one to count again.", await Message(await Post(owner, next), HttpStatusCode.BadRequest));
            // One scan of a product with no stock brings 1 in.
            Assert.Equal(1m, await OnHand(owner, salt));
        }

        [Fact]
        public async Task Takes_stay_with_their_outlet_and_shop_and_scale_labels_count_their_weight()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var sugar = await AddProduct(owner, "Sugar loose", "kg", "SUG", plu: 101);
            var id = (await Start(owner)).GetProperty("id").GetInt32();
            var outlet2 = As(f, "admin", outlet: "2");
            Assert.Equal(HttpStatusCode.NoContent, (await outlet2.GetAsync("/api/retail/stock-takes/current")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await outlet2.GetAsync($"/api/retail/stock-takes/{id}")).StatusCode);
            Assert.Equal(1, (await Start(outlet2)).GetProperty("number").GetInt32());
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "admin", tenant: "2").GetAsync($"/api/retail/stock-takes/{id}")).StatusCode);

            var label = RetailScale.Make("21", 101, 750);
            // Scale labels are switched off: the label is not a product code.
            Assert.Equal(HttpStatusCode.NotFound, (await Scan(owner, id, new { code = label })).StatusCode);
            await Read(await owner.PutAsync("/api/retail/settings", Json(new { scaleLabels = true })));
            Assert.Equal(0.75m, (await Read(await Scan(owner, id, new { code = label }))).GetProperty("added").GetDecimal());
            Assert.Equal(1.5m, (await Read(await Scan(owner, id, new { code = label }))).GetProperty("counted").GetDecimal());
            Assert.Equal(sugar, LineOf(await Read(await owner.GetAsync($"/api/retail/stock-takes/{id}")), sugar).GetProperty("productId").GetInt32());
        }
    }
}
