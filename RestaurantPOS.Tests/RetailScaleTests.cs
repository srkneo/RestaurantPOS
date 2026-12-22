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
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // P6-04a (Mahesh, 15 Dec 2026): PLU codes on grocery products and the weighing scale's barcodes (21 PPPPP WWWWW C).
    public class RetailScaleTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailScaleTests(WebApplicationFactory<Program> factory)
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

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string user, string? name = null, string outlet = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", "1");
            client.DefaultRequestHeaders.Add("X-Test-Outlet", outlet);
            client.DefaultRequestHeaders.Add("X-Test-User", user);
            if (name != null) client.DefaultRequestHeaders.Add("X-Test-Name", name);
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

        private static Task<HttpResponseMessage> SaveProduct(HttpClient owner, string name, string unit, decimal price, int? plu, string? shortCode = null) =>
            owner.PostAsync("/api/retail/products", Json(new { name, gstRate = 0m, mrp = price, sellingPrice = price, unit, plu, shortCode }));

        private static async Task<int> AddProduct(HttpClient owner, string name, string unit, decimal price, int? plu, string? shortCode = null) =>
            (await Read(await SaveProduct(owner, name, unit, price, plu, shortCode), HttpStatusCode.Created)).GetProperty("id").GetInt32();

        private static Task<HttpResponseMessage> Settings(HttpClient owner, object body) => owner.PutAsync("/api/retail/settings", Json(body));

        [Fact]
        public void A_scale_label_is_read_and_made_with_its_check_digit()
        {
            var label = RetailScale.Make("21", 101, 750);
            Assert.Equal(13, label.Length);
            Assert.StartsWith("210010100750", label);
            Assert.True(RetailRules.ValidEan13(label));
            Assert.Equal(new RetailScale.RetailScaleLabel(101, 750), RetailScale.Read(label, "21"));
            Assert.True(RetailScale.ValidPrefix("20"));
            Assert.True(RetailScale.ValidPrefix("29"));
            // Negative: another start, a short code, letters, and starts outside 20 to 29.
            Assert.Null(RetailScale.Read(label, "22"));
            Assert.Null(RetailScale.Read("21001010075", "21"));
            Assert.Null(RetailScale.Read("2100101007A0", "21"));
            Assert.False(RetailScale.ValidPrefix("19"));
            Assert.False(RetailScale.ValidPrefix("2"));
            Assert.False(RetailScale.ValidPrefix("2A"));
            Assert.Equal(1, RetailProductEndpoints.PluOf("00001"));
            Assert.Null(RetailProductEndpoints.PluOf("0"));
            Assert.Null(RetailProductEndpoints.PluOf("123456"));
            Assert.Null(RetailProductEndpoints.PluOf("TOM1"));
        }

        [Fact]
        public async Task A_plu_is_saved_found_by_typing_and_kept_unique()
        {
            using var f = Build();
            var owner = As(f, "admin", "owner-1", "Owner");
            var cashier = As(f, "cashier", "cashier-1", "Asha");
            var tomato = await AddProduct(owner, "Tomato loose", "kg", 40m, 101);
            var product = await Read(await cashier.GetAsync($"/api/retail/products/{tomato}"));
            Assert.Equal(101, product.GetProperty("plu").GetInt32());

            // Typing the PLU at the counter finds it, with or without leading zeros, and so does the search.
            Assert.Equal(tomato, (await Read(await cashier.GetAsync("/api/retail/products/code/101"))).GetProperty("id").GetInt32());
            Assert.Equal(tomato, (await Read(await cashier.GetAsync("/api/retail/products/code/00101"))).GetProperty("id").GetInt32());
            Assert.Single((await Read(await cashier.GetAsync("/api/retail/products?q=101"))).EnumerateArray());
            // A short code that looks like a PLU wins over the PLU.
            var onion = await AddProduct(owner, "Onion loose", "kg", 30m, 102, shortCode: "101");
            Assert.Equal(onion, (await Read(await cashier.GetAsync("/api/retail/products/code/101"))).GetProperty("id").GetInt32());

            // Negative: the same PLU twice, 0, and more than 5 digits.
            Assert.Equal("PLU 101 is already used by Tomato loose.", await Message(await SaveProduct(owner, "Potato loose", "kg", 25m, 101), HttpStatusCode.Conflict));
            Assert.Equal("The PLU must be a number from 1 to 99999.", await Message(await SaveProduct(owner, "Potato loose", "kg", 25m, 0), HttpStatusCode.BadRequest));
            Assert.Equal("The PLU must be a number from 1 to 99999.", await Message(await SaveProduct(owner, "Potato loose", "kg", 25m, 100000), HttpStatusCode.BadRequest));
            // Clearing the PLU frees it.
            await Read(await owner.PutAsync($"/api/retail/products/{tomato}", Json(new { name = "Tomato loose", gstRate = 0m, mrp = 40m, sellingPrice = 40m, unit = "kg", plu = (int?)null })));
            Assert.Equal(HttpStatusCode.NotFound, (await cashier.GetAsync("/api/retail/products/code/00101")).StatusCode);
            await AddProduct(owner, "Potato loose", "kg", 25m, 101);
        }

        [Fact]
        public async Task The_owner_sets_the_scale_labels_and_bad_settings_are_refused()
        {
            using var f = Build();
            var owner = As(f, "admin", "owner-1", "Owner");
            var cashier = As(f, "cashier", "cashier-1", "Asha");
            var start = await Read(await cashier.GetAsync("/api/retail/settings"));
            Assert.False(start.GetProperty("scaleLabels").GetBoolean());
            Assert.Equal("21", start.GetProperty("scalePrefix").GetString());
            Assert.Equal("weight", start.GetProperty("scaleValue").GetString());

            var saved = await Read(await Settings(owner, new { scaleLabels = true, scalePrefix = "24", scaleValue = "Price" }));
            Assert.True(saved.GetProperty("scaleLabels").GetBoolean());
            Assert.Equal("24", saved.GetProperty("scalePrefix").GetString());
            Assert.Equal("price", saved.GetProperty("scaleValue").GetString());
            // Other settings are kept when only one changes.
            var pin = await Read(await Settings(owner, new { voidPinRequired = true }));
            Assert.Equal("24", pin.GetProperty("scalePrefix").GetString());
            Assert.True(pin.GetProperty("scaleLabels").GetBoolean());

            // Negative: a start outside 20 to 29, another value, and a cashier changing it.
            Assert.Equal("Scale labels must start with two digits from 20 to 29.", await Message(await Settings(owner, new { scalePrefix = "19" }), HttpStatusCode.BadRequest));
            Assert.Equal("Scale labels must start with two digits from 20 to 29.", await Message(await Settings(owner, new { scalePrefix = "210" }), HttpStatusCode.BadRequest));
            Assert.Equal("Choose what the scale prints after the PLU: weight or price.", await Message(await Settings(owner, new { scaleValue = "count" }), HttpStatusCode.BadRequest));
            Assert.Equal(HttpStatusCode.Forbidden, (await Settings(cashier, new { scaleLabels = false })).StatusCode);
            Assert.Equal("24", (await Read(await cashier.GetAsync("/api/retail/settings"))).GetProperty("scalePrefix").GetString());
        }

        [Fact]
        public async Task A_weight_label_gives_the_kg_and_a_price_label_the_kg_for_that_price()
        {
            using var f = Build();
            var owner = As(f, "admin", "owner-1", "Owner");
            var cashier = As(f, "cashier", "cashier-1", "Asha");
            var tomato = await AddProduct(owner, "Tomato loose", "kg", 40m, 101);
            await Read(await Settings(owner, new { scaleLabels = true }));

            var weighed = await Read(await cashier.GetAsync($"/api/retail/products/scale/{RetailScale.Make("21", 101, 750)}"));
            Assert.Equal(tomato, weighed.GetProperty("product").GetProperty("id").GetInt32());
            Assert.Equal(0.75m, weighed.GetProperty("quantity").GetDecimal());
            Assert.Equal(JsonValueKind.Null, weighed.GetProperty("labelAmount").ValueKind);

            // The bill prices the kg as usual: 0.750 kg x 40 = 30.
            var sale = await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = new[] { new { productId = tomato, quantity = 0.75m } }, cash = 30m })));
            Assert.Equal(30m, sale.GetProperty("total").GetDecimal());

            // Price labels: Rs 31.00 of tomatoes at Rs 40 a kg is 0.775 kg.
            await Read(await Settings(owner, new { scaleValue = "price", scalePrefix = "26" }));
            var priced = await Read(await cashier.GetAsync($"/api/retail/products/scale/{RetailScale.Make("26", 101, 3100)}"));
            Assert.Equal(0.775m, priced.GetProperty("quantity").GetDecimal());
            Assert.Equal(31m, priced.GetProperty("labelAmount").GetDecimal());
        }

        [Fact]
        public async Task A_bad_scale_label_is_refused_with_its_reason()
        {
            using var f = Build();
            var owner = As(f, "admin", "owner-1", "Owner");
            var cashier = As(f, "cashier", "cashier-1", "Asha");
            await AddProduct(owner, "Tomato loose", "kg", 40m, 101);
            await AddProduct(owner, "Eggs loose", "piece", 7m, 202);
            await AddProduct(owner, "Old dal", "kg", 90m, 303);
            var label = RetailScale.Make("21", 101, 750);

            // Off by default.
            Assert.Equal("Scale labels are switched off. The owner can switch them on under Grocery products.",
                await Message(await cashier.GetAsync($"/api/retail/products/scale/{label}"), HttpStatusCode.NotFound));
            await Read(await Settings(owner, new { scaleLabels = true }));
            var old = (await Read(await owner.GetAsync("/api/retail/products?q=Old%20dal"))).EnumerateArray().First().GetProperty("id").GetInt32();
            await Read(await owner.PutAsync($"/api/retail/products/{old}", Json(new { name = "Old dal", gstRate = 0m, mrp = 90m, sellingPrice = 90m, unit = "kg", plu = 303, isActive = false })));

            Assert.Equal("This is not a scale label for this shop. Scale labels have 13 digits and start with 21.",
                await Message(await cashier.GetAsync($"/api/retail/products/scale/{RetailScale.Make("22", 101, 750)}"), HttpStatusCode.BadRequest));
            var damaged = label[..12] + (char)('0' + (label[12] - '0' + 1) % 10);
            Assert.Equal("This scale label's barcode is damaged. Check the last digit, or type the PLU and the weight.",
                await Message(await cashier.GetAsync($"/api/retail/products/scale/{damaged}"), HttpStatusCode.BadRequest));
            Assert.Equal("No product has PLU 404. Add the PLU to the product under Grocery products.",
                await Message(await cashier.GetAsync($"/api/retail/products/scale/{RetailScale.Make("21", 404, 500)}"), HttpStatusCode.NotFound));
            Assert.Equal("No product has PLU 303. Add the PLU to the product under Grocery products.",
                await Message(await cashier.GetAsync($"/api/retail/products/scale/{RetailScale.Make("21", 303, 500)}"), HttpStatusCode.NotFound));
            Assert.Equal("Eggs loose is sold by piece, not by kg, so it can't come from a scale label.",
                await Message(await cashier.GetAsync($"/api/retail/products/scale/{RetailScale.Make("21", 202, 6)}"), HttpStatusCode.BadRequest));
            Assert.Equal("This scale label shows no weight or price.",
                await Message(await cashier.GetAsync($"/api/retail/products/scale/{RetailScale.Make("21", 101, 0)}"), HttpStatusCode.BadRequest));
            Assert.Equal("This scale label has no PLU.",
                await Message(await cashier.GetAsync($"/api/retail/products/scale/{RetailScale.Make("21", 0, 500)}"), HttpStatusCode.BadRequest));
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "kitchen", "kitchen-1", "Cook").GetAsync($"/api/retail/products/scale/{label}")).StatusCode);
        }
    }
}
