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
    // P7-03a (Mahesh, 15 Dec 2026): wastage. Write-offs carry a reason and their cost on the day, and the report adds
    // them up by reason and product for a range of business days.
    public class RetailWastageTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailWastageTests(WebApplicationFactory<Program> factory)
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

        private static async Task<int> AddProduct(HttpClient owner, string name, string unit = "pack", decimal? costPrice = 30m)
        {
            var added = await Read(await owner.PostAsync("/api/retail/products",
                Json(new { name, gstRate = 5m, mrp = 60m, sellingPrice = 60m, costPrice, unit })), HttpStatusCode.Created);
            return added.GetProperty("id").GetInt32();
        }

        private static Task<HttpResponseMessage> WriteOff(HttpClient client, int productId, decimal quantity, string? reason, string? note = null) =>
            client.PostAsync($"/api/retail/stock/{productId}/damage", Json(new { quantity, note, reason }));

        [Fact]
        public async Task Write_offs_carry_a_reason_and_their_cost_on_the_day()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var milk = await AddProduct(owner, "Amul Milk 500 ml", "pack", 25m);
            var sugar = await AddProduct(owner, "Sugar loose", "kg", 40m);
            await Read(await owner.PostAsync($"/api/retail/stock/{milk}/count", Json(new { counted = 20m })));

            await Read(await WriteOff(owner, milk, 4m, "Expired"));
            await Read(await WriteOff(owner, sugar, 1.5m, "damaged", "Bag torn"));
            await Read(await WriteOff(owner, milk, 1m, "own", "Tea for staff"));
            // A note alone (older screens) still works and counts as other.
            await Read(await WriteOff(owner, milk, 1m, null, "Rat bite"));
            // The cost price goes up later; the report keeps the cost of the day.
            await Read(await owner.PutAsync($"/api/retail/products/{milk}",
                Json(new { name = "Amul Milk 500 ml", gstRate = 5m, mrp = 60m, sellingPrice = 60m, costPrice = 28m, unit = "pack" })));

            var moves = await Read(await owner.GetAsync($"/api/retail/stock/{milk}/moves"));
            var expired = moves.EnumerateArray().Single(m => m.GetProperty("reason").GetString() == "expired");
            Assert.Equal(-4m, expired.GetProperty("quantity").GetDecimal());
            Assert.Equal(100m, expired.GetProperty("costValue").GetDecimal());
            Assert.Equal(14m, (await Read(await owner.GetAsync("/api/retail/stock"))).EnumerateArray()
                .Single(r => r.GetProperty("productId").GetInt32() == milk).GetProperty("onHand").GetDecimal());

            var report = await Read(await owner.GetAsync("/api/retail/wastage"));
            Assert.Equal(4, report.GetProperty("count").GetInt32());
            // 4 x 25 + 1.5 x 40 + 25 + 25.
            Assert.Equal(210m, report.GetProperty("value").GetDecimal());
            var reasons = report.GetProperty("byReason").EnumerateArray().ToDictionary(r => r.GetProperty("reason").GetString()!, r => r.GetProperty("value").GetDecimal());
            Assert.Equal(new Dictionary<string, decimal> { ["expired"] = 100m, ["damaged"] = 60m, ["own"] = 25m, ["other"] = 25m }, reasons);
            var top = report.GetProperty("topProducts")[0];
            Assert.Equal(milk, top.GetProperty("productId").GetInt32());
            Assert.Equal(6m, top.GetProperty("quantity").GetDecimal());
            Assert.Equal(150m, top.GetProperty("value").GetDecimal());
            Assert.Equal("Rat bite", report.GetProperty("rows")[0].GetProperty("note").GetString());

            var onlyExpired = await Read(await owner.GetAsync("/api/retail/wastage?reason=expired"));
            Assert.Equal(1, onlyExpired.GetProperty("count").GetInt32());
        }

        [Fact]
        public async Task The_csv_lists_each_write_off_with_a_total()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var oil = await AddProduct(owner, "Oil, Fortune 1 l", "pack", 150m);
            var papad = await AddProduct(owner, "Papad local", "pack", null);
            await Read(await WriteOff(owner, oil, 2m, "damaged", "Leaking \"cap\""));
            await Read(await WriteOff(owner, papad, 3m, "lost"));
            var response = await owner.GetAsync("/api/retail/wastage/csv");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal("text/csv", response.Content.Headers.ContentType!.MediaType);
            var lines = (await response.Content.ReadAsStringAsync()).Split('\n', StringSplitOptions.RemoveEmptyEntries);
            Assert.Equal("Date,Product,Quantity,Unit,Reason,Note,Value at cost,By", lines[0]);
            Assert.EndsWith(",\"Oil, Fortune 1 l\",2,pack,Damaged,\"Leaking \"\"cap\"\"\",300.00,", lines[1]);
            // No cost price: the value is 0.
            Assert.EndsWith(",Papad local,3,pack,Lost or stolen,,0.00,", lines[2]);
            Assert.Equal("Total,,,,,,300.00,", lines[3]);
        }

        [Fact]
        public async Task Wrong_reasons_dates_and_roles_are_refused()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var milk = await AddProduct(owner, "Amul Milk 500 ml");
            Assert.Equal(RetailWastage.PickReason, await Message(await WriteOff(owner, milk, 1m, "gift"), HttpStatusCode.BadRequest));
            Assert.Equal("Say what happened when the reason is Other.", await Message(await WriteOff(owner, milk, 1m, "other"), HttpStatusCode.BadRequest));
            Assert.Equal("Say why, for example expired or broken pack.", await Message(await WriteOff(owner, milk, 1m, null), HttpStatusCode.BadRequest));
            Assert.Equal("The quantity must be more than 0, up to 1,00,000.", await Message(await WriteOff(owner, milk, 0m, "expired"), HttpStatusCode.BadRequest));
            Assert.Equal(RetailWastage.PickReason, await Message(await owner.GetAsync("/api/retail/wastage?reason=gift"), HttpStatusCode.BadRequest));
            Assert.Equal(HttpStatusCode.BadRequest, (await owner.GetAsync("/api/retail/wastage?from=15-12-2026")).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await owner.GetAsync("/api/retail/wastage?from=2026-01-01&to=2026-12-31")).StatusCode);
            Assert.Empty((await Read(await owner.GetAsync("/api/retail/wastage"))).GetProperty("rows").EnumerateArray());

            var cashier = As(f, "cashier");
            Assert.Equal(HttpStatusCode.Forbidden, (await cashier.GetAsync("/api/retail/wastage")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await cashier.GetAsync("/api/retail/wastage/csv")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await WriteOff(cashier, milk, 1m, "expired")).StatusCode);
        }

        [Fact]
        public async Task Wastage_stays_with_its_outlet()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var milk = await AddProduct(owner, "Amul Milk 500 ml");
            await Read(await WriteOff(owner, milk, 2m, "expired"));
            Assert.Equal(1, (await Read(await owner.GetAsync("/api/retail/wastage"))).GetProperty("count").GetInt32());
            Assert.Equal(0, (await Read(await As(f, "admin", outlet: "2").GetAsync("/api/retail/wastage"))).GetProperty("count").GetInt32());
            Assert.Equal(new[] { "expired", "damaged", "lost", "own", "other" }, RetailWastage.Reasons);
            Assert.Equal("Own use", RetailWastage.Label("own"));
        }
    }
}
