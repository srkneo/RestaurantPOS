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
    // GCASH1 (owner, 24 Dec 2026): cash in and out of the grocery drawer, and an expense paid from the till of a grocery shop.
    public class GCash1Tests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public GCash1Tests(WebApplicationFactory<Program> factory)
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

        private static Task<HttpResponseMessage> Cash(HttpClient c, string? kind, decimal? amount, string? reason) =>
            c.PostAsync("/api/retail/shifts/current/cash", Json(new { kind, amount, reason }));

        private static Task<HttpResponseMessage> Spend(HttpClient c, decimal amount, string paidFrom, string? note = null) =>
            c.PostAsync("/api/expenses", Json(new { category = "Repairs", amount, paidFrom, note }));

        private static Task<HttpResponseMessage> Open(HttpClient c, decimal openingCash) => c.PostAsync("/api/retail/shifts/open", Json(new { openingCash }));

        private static decimal Money(JsonElement e, string name) => e.GetProperty(name).GetDecimal();

        [Fact]
        public async Task Cash_in_and_out_changes_the_cash_the_drawer_should_hold_and_stays_on_the_z_report()
        {
            using var f = Build();
            var cashier = As(f, "cashier", "cashier-1", "Asha");
            Assert.Equal("You have no open shift.", await Message(await Cash(cashier, "in", 100m, "Change"), HttpStatusCode.NotFound));
            await Read(await Open(cashier, 500m));

            await Read(await Cash(cashier, "in", 1000m, "  Change from the bank "));
            var x = await Read(await Cash(cashier, "out", 200.50m, "Tea"));
            Assert.Equal(1000m, Money(x, "cashIn"));
            Assert.Equal(200.50m, Money(x, "cashOut"));
            Assert.Equal(1299.50m, Money(x, "expectedCash"));
            var moves = x.GetProperty("moves").EnumerateArray().Select(m => (m.GetProperty("kind").GetString(), m.GetProperty("reason").GetString(), m.GetProperty("byName").GetString())).ToList();
            Assert.Equal(new[] { ("in", "Change from the bank", "Asha"), ("out", "Tea", "Asha") }, moves);

            // Another cashier's drawer does not change.
            var other = As(f, "cashier", "cashier-2", "Ravi");
            Assert.Equal(300m, Money(await Read(await Open(other, 300m)), "expectedCash"));

            await Read(await Cash(cashier, "in", 0.50m, "Coin found"));
            var z = await Read(await cashier.PostAsync("/api/retail/shifts/current/close", Json(new { counts = new Dictionary<string, int> { ["500"] = 2, ["200"] = 1, ["100"] = 1 }, note = (string?)null })));
            Assert.Equal(0m, Money(z, "difference"));
            Assert.Equal(1000.50m, Money(z, "cashIn"));
            Assert.Equal(1300m, Money(await Read(await cashier.GetAsync($"/api/retail/shifts/{z.GetProperty("id").GetInt32()}/report")), "expectedCash"));
        }

        [Fact]
        public async Task A_wrong_cash_move_is_refused()
        {
            using var f = Build();
            var cashier = As(f, "cashier", "cashier-1");
            await Read(await Open(cashier, 100m));
            Assert.Equal("Choose cash in or cash out.", await Message(await Cash(cashier, "both", 10m, "x"), HttpStatusCode.BadRequest));
            foreach (var amount in new decimal?[] { null, 0m, -5m, 1_000_001m })
                Assert.Equal("Enter an amount above 0, up to 10,00,000.", await Message(await Cash(cashier, "in", amount, "x"), HttpStatusCode.BadRequest));
            Assert.Equal("Use at most 2 decimals in the amount.", await Message(await Cash(cashier, "in", 1.005m, "x"), HttpStatusCode.BadRequest));
            Assert.StartsWith("Give a reason", await Message(await Cash(cashier, "in", 5m, "  "), HttpStatusCode.BadRequest));
            Assert.Equal("The reason can be at most 100 characters.", await Message(await Cash(cashier, "in", 5m, new string('a', 101)), HttpStatusCode.BadRequest));
            Assert.Equal("The drawer should hold only ₹100.00.", await Message(await Cash(cashier, "out", 100.01m, "Bank"), HttpStatusCode.BadRequest));
            Assert.Equal(100m, Money((await Read(await cashier.GetAsync("/api/retail/shifts/current"))).GetProperty("shift"), "expectedCash"));
            Assert.Equal(HttpStatusCode.Forbidden, (await Cash(As(f, "waiter", "w-1"), "in", 5m, "x")).StatusCode);
        }

        [Fact]
        public async Task An_expense_from_the_till_comes_out_of_the_own_grocery_shift()
        {
            using var f = Build();
            var cashier = As(f, "cashier", "cashier-1", "Asha");
            // Without a shift: refused, and nothing is kept.
            Assert.Equal("Open a till shift first, or choose paid from elsewhere.", await Message(await Spend(cashier, 50m, "Till"), HttpStatusCode.BadRequest));
            await Read(await Spend(cashier, 70m, "Other"), HttpStatusCode.Created);

            await Read(await Open(cashier, 500m));
            await Read(await Spend(cashier, 120m, "Till", "Fan"), HttpStatusCode.Created);
            var shift = (await Read(await cashier.GetAsync("/api/retail/shifts/current"))).GetProperty("shift");
            Assert.Equal(380m, Money(shift, "expectedCash"));
            Assert.Equal("Expense: Repairs - Fan", shift.GetProperty("moves")[0].GetProperty("reason").GetString());
            var day = await Read(await cashier.GetAsync("/api/expenses"));
            Assert.Equal(190m, Money(day, "total"));
            Assert.Equal(120m, Money(day, "fromTill"));

            // The shift of somebody else is not used.
            Assert.Equal(HttpStatusCode.BadRequest, (await Spend(As(f, "manager", "m-1"), 10m, "Till")).StatusCode);
        }

        // EXPFIX1: the manager corrects the cashier's expense: the money goes back into the cashier's drawer.
        [Fact]
        public async Task A_corrected_expense_changes_the_drawer_it_was_paid_from()
        {
            using var f = Build();
            var cashier = As(f, "cashier", "cashier-1", "Asha");
            var manager = As(f, "manager", "m-1", "Meena");
            await Read(await Open(cashier, 500m));
            await Read(await Open(manager, 100m));
            var id = (await Read(await Spend(cashier, 300m, "Till"), HttpStatusCode.Created)).GetProperty("id").GetInt32();
            await Read(await manager.PostAsync($"/api/expenses/{id}/correct", Json(new { reason = "30, not 300", expense = new { category = "Repairs", amount = 30m, paidFrom = "Till" } })));
            Assert.Equal(470m, Money((await Read(await cashier.GetAsync("/api/retail/shifts/current"))).GetProperty("shift"), "expectedCash"));
            Assert.Equal(100m, Money((await Read(await manager.GetAsync("/api/retail/shifts/current"))).GetProperty("shift"), "expectedCash"));
        }

        [Fact]
        public async Task An_open_food_till_is_used_first()
        {
            using var f = Build();
            var cashier = As(f, "cashier", "cashier-1", "Asha");
            await Read(await Open(cashier, 500m));
            Assert.True((await cashier.PostAsync("/api/shifts/open", Json(new { openingCash = 1000m }))).IsSuccessStatusCode);
            await Read(await Spend(cashier, 100m, "Till"), HttpStatusCode.Created);
            Assert.Equal(500m, Money((await Read(await cashier.GetAsync("/api/retail/shifts/current"))).GetProperty("shift"), "expectedCash"));
        }
    }
}
