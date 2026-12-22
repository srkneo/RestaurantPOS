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
    // P6-02a (Mahesh, 15 Dec 2026): items and bills taken off at the grocery counter. When the owner asks for it, a cashier
    // needs a manager PIN; every removal is written down with who allowed it, and the owner sees a report by cashier.
    public class RetailVoidTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string GoodPassword = "Staff#2026x";
        private readonly WebApplicationFactory<Program> _factory;

        public RetailVoidTests(WebApplicationFactory<Program> factory)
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

        private static async Task<int> AddProduct(HttpClient owner, string name, decimal price) =>
            (await Read(await owner.PostAsync("/api/retail/products",
                Json(new { name, gstRate = 5m, mrp = price, sellingPrice = price, unit = "pack" })), HttpStatusCode.Created)).GetProperty("id").GetInt32();

        private static object Lines(int productId, decimal quantity) => new[] { new { productId, quantity } };

        private static async Task<string> AddManager(WebApplicationFactory<Program> f, string email, string name, string? pin)
        {
            var owner = As(f, "admin", "owner-1", "Owner");
            var id = (await Read(await owner.PostAsync("/api/staff", Json(new { email, displayName = name, role = "manager", password = GoodPassword, isDevice = false })),
                HttpStatusCode.Created)).GetProperty("id").GetString()!;
            if (pin != null) Assert.Equal(HttpStatusCode.NoContent, (await owner.PutAsync($"/api/staff/{id}/pin", Json(new { pin }))).StatusCode);
            return id;
        }

        private static Task<HttpResponseMessage> PinRule(HttpClient owner, bool on) =>
            owner.PutAsync("/api/retail/settings", Json(new { voidPinRequired = on }));

        private static Task<HttpResponseMessage> TakeOff(HttpClient client, object body) => client.PostAsync("/api/retail/voids", Json(body));

        private static object Line(int productId, string? pin = null, string? reason = null) =>
            new { kind = "line", productId, quantity = 2m, amount = 50m, pin, reason };

        private static async Task<HttpResponseMessage> RemoveHeld(HttpClient client, int id, string? pin)
        {
            using var request = new HttpRequestMessage(HttpMethod.Delete, $"/api/retail/sales/{id}");
            if (pin != null) request.Headers.Add("X-Manager-Pin", pin);
            return await client.SendAsync(request);
        }

        private static async Task<string?> Code(HttpResponseMessage response, HttpStatusCode expected) =>
            (await Read(response, expected)).GetProperty("code").GetString();

        [Fact]
        public async Task With_the_rule_on_a_cashier_needs_a_manager_pin_and_the_removal_names_who_allowed_it()
        {
            using var f = Build();
            var owner = As(f, "admin", "owner-1", "Owner");
            var cashier = As(f, "cashier", "cashier-1", "Asha");
            var salt = await AddProduct(owner, "Salt 1 kg", 25m);
            await AddManager(f, "meena@test.local", "Meena", "1234");
            await AddManager(f, "ravi@test.local", "Ravi", null);

            // Rule off (the default): no PIN, written down with no approver.
            var free = await Read(await TakeOff(cashier, Line(salt)), HttpStatusCode.Created);
            Assert.Equal(JsonValueKind.Null, free.GetProperty("approvedBy").ValueKind);
            Assert.Equal("Salt 1 kg", free.GetProperty("name").GetString());

            Assert.False((await Read(await owner.GetAsync("/api/retail/settings"))).GetProperty("voidPinRequired").GetBoolean());
            Assert.True((await Read(await PinRule(owner, true))).GetProperty("voidPinRequired").GetBoolean());
            // Changing one setting keeps the other.
            var both = await Read(await owner.PutAsync("/api/retail/settings", Json(new { shiftsRequired = true })));
            Assert.True(both.GetProperty("voidPinRequired").GetBoolean());

            Assert.Equal("pin-required", await Code(await TakeOff(cashier, Line(salt)), HttpStatusCode.Forbidden));
            Assert.Equal("wrong-pin", await Code(await TakeOff(cashier, Line(salt, "9999")), HttpStatusCode.Forbidden));
            Assert.Equal("wrong-pin", await Code(await TakeOff(cashier, Line(salt, "12ab")), HttpStatusCode.Forbidden));
            var allowed = await Read(await TakeOff(cashier, Line(salt, " 1234 ", "Customer changed mind")), HttpStatusCode.Created);
            Assert.Equal("Meena", allowed.GetProperty("approvedBy").GetString());
            Assert.Equal("Asha", allowed.GetProperty("userName").GetString());
            Assert.Equal("Customer changed mind", allowed.GetProperty("reason").GetString());

            // The owner or a manager never types a PIN for their own removal.
            var own = await Read(await TakeOff(As(f, "manager", "manager-9", "Mohan"), new { kind = "bill", amount = 120m, lines = 3 }), HttpStatusCode.Created);
            Assert.Equal("Mohan", own.GetProperty("approvedBy").GetString());

            var list = await Read(await owner.GetAsync("/api/retail/voids"));
            Assert.Equal(new[] { "bill", "line", "line" }, list.EnumerateArray().Select(v => v.GetProperty("kind").GetString()).ToArray());
            // A cashier can't read the list or change the rule (negative).
            Assert.Equal(HttpStatusCode.Forbidden, (await cashier.GetAsync("/api/retail/voids")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await PinRule(cashier, false)).StatusCode);
        }

        [Fact]
        public async Task Five_wrong_pins_lock_the_counter_pin_for_the_business()
        {
            using var f = Build();
            var owner = As(f, "admin", "owner-1");
            var cashier = As(f, "cashier", "cashier-1");
            var salt = await AddProduct(owner, "Salt 1 kg", 25m);
            await AddManager(f, "meena@test.local", "Meena", "1234");
            await Read(await PinRule(owner, true));
            for (var i = 0; i < RetailApprovals.MaxWrongTries; i++)
                Assert.Equal("wrong-pin", await Code(await TakeOff(cashier, Line(salt, "0000")), HttpStatusCode.Forbidden));
            var locked = await Read(await TakeOff(cashier, Line(salt, "1234")), (HttpStatusCode)429);
            Assert.Equal("Too many wrong PINs. Wait 15 minutes and try again.", locked.GetProperty("message").GetString());
            Assert.Empty((await Read(await owner.GetAsync("/api/retail/voids"))).EnumerateArray());
        }

        [Fact]
        public async Task A_removed_held_bill_is_written_down_and_needs_the_pin_when_asked()
        {
            using var f = Build();
            var owner = As(f, "admin", "owner-1");
            var cashier = As(f, "cashier", "cashier-1", "Asha");
            var salt = await AddProduct(owner, "Salt 1 kg", 25m);
            await AddManager(f, "meena@test.local", "Meena", "1234");

            var first = await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = Lines(salt, 2), hold = true, holdName = "Table lady" })));
            Assert.Equal(HttpStatusCode.NoContent, (await RemoveHeld(cashier, first.GetProperty("id").GetInt32(), null)).StatusCode);

            await Read(await PinRule(owner, true));
            var second = await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = Lines(salt, 3), hold = true })));
            var id = second.GetProperty("id").GetInt32();
            Assert.Equal("pin-required", await Code(await RemoveHeld(cashier, id, null), HttpStatusCode.Forbidden));
            Assert.Equal("wrong-pin", await Code(await RemoveHeld(cashier, id, "4321"), HttpStatusCode.Forbidden));
            // Refused: the held bill is still there.
            Assert.Single((await Read(await cashier.GetAsync("/api/retail/sales/held"))).EnumerateArray());
            Assert.Equal(HttpStatusCode.NoContent, (await RemoveHeld(cashier, id, "1234")).StatusCode);

            var rows = (await Read(await owner.GetAsync("/api/retail/voids"))).EnumerateArray().ToList();
            Assert.Equal(2, rows.Count);
            Assert.All(rows, r => Assert.Equal("held", r.GetProperty("kind").GetString()));
            Assert.Equal("Meena", rows[0].GetProperty("approvedBy").GetString());
            Assert.Equal(75m, rows[0].GetProperty("amount").GetDecimal());
            Assert.Equal("Table lady", rows[1].GetProperty("name").GetString());
            Assert.Equal(JsonValueKind.Null, rows[1].GetProperty("approvedBy").ValueKind);
        }

        [Fact]
        public async Task Bad_removals_are_refused()
        {
            using var f = Build();
            var owner = As(f, "admin", "owner-1");
            var cashier = As(f, "cashier", "cashier-1");
            var salt = await AddProduct(owner, "Salt 1 kg", 25m);
            async Task<string> Bad(object body) => await Message(await TakeOff(cashier, body), HttpStatusCode.BadRequest);

            Assert.Equal("Say what was removed: one item or the whole bill.", await Bad(new { kind = "all", amount = 10m }));
            Assert.Equal("Send the amount of what was removed (₹0 to ₹10,00,000).", await Bad(new { kind = "bill", lines = 1 }));
            Assert.Equal("Send the amount of what was removed (₹0 to ₹10,00,000).", await Bad(new { kind = "bill", amount = -1m, lines = 1 }));
            Assert.Equal("Use at most 2 decimals in the amount.", await Bad(new { kind = "bill", amount = 1.005m, lines = 1 }));
            Assert.Equal("Send how many items the bill had (1 to 500).", await Bad(new { kind = "bill", amount = 10m, lines = 0 }));
            Assert.Equal("Say which item was taken off.", await Bad(new { kind = "line", quantity = 1m, amount = 10m }));
            Assert.Equal("Send the quantity taken off (more than 0, at most 9999).", await Bad(new { kind = "line", productId = salt, quantity = 0m, amount = 10m }));
            Assert.Equal("Keep the reason to 100 letters.", await Bad(new { kind = "bill", amount = 10m, lines = 1, reason = new string('a', 101) }));
            Assert.Equal("This item was not found.", await Message(await TakeOff(cashier, Line(salt + 99)), HttpStatusCode.NotFound));
            Assert.Empty((await Read(await owner.GetAsync("/api/retail/voids"))).EnumerateArray());
        }

        [Fact]
        public async Task The_report_by_cashier_counts_bills_discounts_returns_and_removals()
        {
            using var f = Build();
            var owner = As(f, "admin", "owner-1", "Owner");
            var asha = As(f, "cashier", "cashier-1", "Asha");
            var kiran = As(f, "cashier", "cashier-2", "Kiran");
            var salt = await AddProduct(owner, "Salt 1 kg", 25m);
            var discount = (await Read(await owner.PostAsync("/api/retail/discounts", Json(new { name = "Staff", percent = 10m, isActive = true })),
                HttpStatusCode.Created)).GetProperty("id").GetInt32();

            await Read(await asha.PostAsync("/api/retail/sales", Json(new { lines = Lines(salt, 4), cash = 100m })));
            var bill = await Read(await asha.PostAsync("/api/retail/sales", Json(new { lines = Lines(salt, 4), discountId = discount, cash = 90m })));
            await Read(await kiran.PostAsync("/api/retail/sales", Json(new { lines = Lines(salt, 2), upi = 50m })));
            await Read(await kiran.PostAsync($"/api/retail/returns/bill/{bill.GetProperty("number").GetInt32()}",
                Json(new { lines = new[] { new { position = 1, quantity = 1m } }, refund = "cash", reason = "Damaged" })), HttpStatusCode.Forbidden);
            await Read(await owner.PostAsync($"/api/retail/returns/bill/{bill.GetProperty("number").GetInt32()}",
                Json(new { lines = new[] { new { position = 1, quantity = 1m } }, refund = "cash", reason = "Damaged" })), HttpStatusCode.Created);
            await Read(await TakeOff(asha, Line(salt)), HttpStatusCode.Created);

            var rows = (await Read(await owner.GetAsync("/api/retail/reports/cashiers"))).EnumerateArray().ToList();
            var a = rows.Single(r => r.GetProperty("name").GetString() == "Asha");
            Assert.Equal(2, a.GetProperty("bills").GetInt32());
            Assert.Equal(190m, a.GetProperty("sales").GetDecimal());
            Assert.Equal(1, a.GetProperty("discounts").GetInt32());
            Assert.Equal(10m, a.GetProperty("discountAmount").GetDecimal());
            Assert.Equal(1, a.GetProperty("voids").GetInt32());
            Assert.Equal(50m, a.GetProperty("voidAmount").GetDecimal());
            var k = rows.Single(r => r.GetProperty("name").GetString() == "Kiran");
            Assert.Equal(1, k.GetProperty("bills").GetInt32());
            Assert.Equal(0, k.GetProperty("returns").GetInt32());
            var o = rows.Single(r => r.GetProperty("userId").GetString() == "owner-1");
            Assert.Equal(1, o.GetProperty("returns").GetInt32());
            Assert.Equal(0, o.GetProperty("bills").GetInt32());
            Assert.Equal("Asha", rows[0].GetProperty("name").GetString());

            // Negative: a cashier can't see it, and bad dates are refused.
            Assert.Equal(HttpStatusCode.Forbidden, (await asha.GetAsync("/api/retail/reports/cashiers")).StatusCode);
            Assert.Equal("Use dates like 2026-12-15.", await Message(await owner.GetAsync("/api/retail/reports/cashiers?from=15-12-2026"), HttpStatusCode.BadRequest));
        }
    }
}
