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
using Xunit;

namespace RestaurantPOS.Tests
{
    // GAP01a (Mahesh, 15 Dec 2026): a held grocery bill keeps the shop discount the cashier picked, the counter can name a
    // held bill, and two held bills never share a name (an automatic name skips names in use, a typed one in use is refused).
    public class RetailHeldBillTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailHeldBillTests(WebApplicationFactory<Program> factory)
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

        private static HttpClient As(WebApplicationFactory<Program> f, string role)
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", "1");
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.IsSuccessStatusCode, $"{(int)response.StatusCode}: {body}");
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.Clone();
        }

        private static async Task<string> Message(HttpResponseMessage response, HttpStatusCode expected)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.StatusCode == expected, $"expected {(int)expected}, got {(int)response.StatusCode}: {body}");
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.GetProperty("message").GetString()!;
        }

        private static async Task<int> SoapAsync(HttpClient owner) =>
            (await Read(await owner.PostAsync("/api/retail/products", Json(new { name = "Lux Soap 100 g", hsn = "3401", gstRate = 18m, mrp = 40m, sellingPrice = 35m, unit = "piece" }))))
                .GetProperty("id").GetInt32();

        private static object Line(int soap, decimal quantity = 2m) => new[] { new { productId = soap, quantity } };

        private static async Task<string?[]> HeldNames(HttpClient client) =>
            (await Read(await client.GetAsync("/api/retail/sales/held"))).EnumerateArray().Select(h => h.GetProperty("holdName").GetString()).ToArray();

        [Fact]
        public async Task A_held_bill_keeps_its_discount_and_name_when_it_is_opened_and_held_again()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await SoapAsync(owner);
            var senior = (await Read(await owner.PostAsync("/api/retail/discounts", Json(new { name = "Senior citizen", percent = 10m })))).GetProperty("id").GetInt32();
            var cashier = As(f, "cashier");

            var held = await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = Line(soap, 4m), discountId = senior, hold = true, holdName = "Blue bag" })));
            Assert.Equal(senior, held.GetProperty("discountId").GetInt32());
            Assert.Equal(126m, held.GetProperty("total").GetDecimal());
            var id = held.GetProperty("id").GetInt32();

            var opened = await Read(await cashier.GetAsync($"/api/retail/sales/{id}"));
            Assert.Equal(senior, opened.GetProperty("discountId").GetInt32());
            Assert.Equal("Senior citizen", opened.GetProperty("discountName").GetString());

            // Held again with one more soap and no name typed: it keeps its name and its discount.
            var again = await Read(await cashier.PostAsync("/api/retail/sales", Json(new { heldSaleId = id, lines = Line(soap, 5m), discountId = senior, hold = true })));
            Assert.Equal("Blue bag", again.GetProperty("holdName").GetString());
            Assert.Equal(senior, again.GetProperty("discountId").GetInt32());
            Assert.Equal(new[] { "Blue bag" }, await HeldNames(cashier));

            // Paid without the discount: the bill keeps no discount id.
            var paid = await Read(await cashier.PostAsync("/api/retail/sales", Json(new { heldSaleId = id, lines = Line(soap, 5m), cash = 200m })));
            Assert.Equal(JsonValueKind.Null, paid.GetProperty("discountId").ValueKind);
            Assert.Equal(175m, paid.GetProperty("total").GetDecimal());

            // A quote carries the discount id it priced with.
            var quote = await Read(await cashier.PostAsync("/api/retail/sales/quote", Json(new { lines = Line(soap), discountId = senior })));
            Assert.Equal(senior, quote.GetProperty("discountId").GetInt32());
        }

        [Fact]
        public async Task A_discount_switched_off_while_the_bill_is_held_is_not_given_when_it_is_paid()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await SoapAsync(owner);
            var staff = (await Read(await owner.PostAsync("/api/retail/discounts", Json(new { name = "Staff", percent = 10m })))).GetProperty("id").GetInt32();
            var cashier = As(f, "cashier");
            var held = await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = Line(soap), discountId = staff, hold = true })));
            var id = held.GetProperty("id").GetInt32();

            await Read(await owner.PutAsync($"/api/retail/discounts/{staff}", Json(new { name = "Staff", percent = 10m, isActive = false })));
            // The held bill still says which discount it had, so the counter can tell the cashier it is gone (negative).
            Assert.Equal(staff, (await Read(await cashier.GetAsync($"/api/retail/sales/{id}"))).GetProperty("discountId").GetInt32());
            Assert.Equal("This discount is not available. Ask the owner.", await Message(
                await cashier.PostAsync("/api/retail/sales", Json(new { heldSaleId = id, lines = Line(soap), discountId = staff, cash = 100m })), HttpStatusCode.BadRequest));
            Assert.Equal("This discount is not available. Ask the owner.", await Message(
                await cashier.PostAsync("/api/retail/sales/quote", Json(new { lines = Line(soap), discountId = staff })), HttpStatusCode.BadRequest));
            var paid = await Read(await cashier.PostAsync("/api/retail/sales", Json(new { heldSaleId = id, lines = Line(soap), cash = 100m })));
            Assert.Equal(70m, paid.GetProperty("total").GetDecimal());
        }

        [Fact]
        public async Task Held_bills_never_share_a_name()
        {
            using var f = Build();
            var soap = await SoapAsync(As(f, "admin"));
            var cashier = As(f, "cashier");
            async Task<JsonElement> Hold(string? name = null) =>
                await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = Line(soap), hold = true, holdName = name })));

            var first = await Hold();
            await Hold();
            Assert.Equal(new[] { "Held bill 1", "Held bill 2" }, await HeldNames(cashier));

            // Held bill 1 is removed: there is one held bill, but the next one must not be a second "Held bill 2".
            Assert.Equal(HttpStatusCode.NoContent, (await cashier.DeleteAsync($"/api/retail/sales/{first.GetProperty("id").GetInt32()}")).StatusCode);
            Assert.Equal("Held bill 3", (await Hold()).GetProperty("holdName").GetString());

            // A typed name in use is refused, whatever its capitals and spaces (negative); nothing is held.
            Assert.Equal("Another held bill is already called held bill 3. Pick another name.", await Message(
                await cashier.PostAsync("/api/retail/sales", Json(new { lines = Line(soap), hold = true, holdName = "  held bill 3 " })), HttpStatusCode.BadRequest));
            Assert.Equal(2, (await HeldNames(cashier)).Length);

            // A typed name is trimmed and kept to 40 letters; a name taken by a paid bill is free again.
            var lady = await Hold("  Lady in red saree  ");
            Assert.Equal("Lady in red saree", lady.GetProperty("holdName").GetString());
            Assert.Equal(new string('A', 40), (await Hold(new string('A', 45))).GetProperty("holdName").GetString());
            await Read(await cashier.PostAsync("/api/retail/sales", Json(new { heldSaleId = lady.GetProperty("id").GetInt32(), lines = Line(soap), cash = 100m })));
            Assert.Equal("Lady in red saree", (await Hold("Lady in red saree")).GetProperty("holdName").GetString());

            // Re-holding a bill under its own name (other capitals) is not a clash: the typed name replaces it.
            var mine = await Hold("Counter 2 man");
            var mineId = mine.GetProperty("id").GetInt32();
            Assert.Equal("counter 2 MAN", (await Read(await cashier.PostAsync("/api/retail/sales",
                Json(new { heldSaleId = mineId, lines = Line(soap, 3m), hold = true, holdName = "counter 2 MAN" })))).GetProperty("holdName").GetString());
            var names = await HeldNames(cashier);
            Assert.Equal(names.Length, names.Distinct(StringComparer.OrdinalIgnoreCase).Count());
        }
    }
}
