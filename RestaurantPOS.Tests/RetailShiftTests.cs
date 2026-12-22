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
    // P6-01a (Mahesh, 15 Dec 2026): cashier shifts at the grocery counter. A cashier opens a shift with the float, bills,
    // and closes it by counting the drawer; the X and Z reports give the cash the drawer should hold and the difference.
    public class RetailShiftTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailShiftTests(WebApplicationFactory<Program> factory)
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

        private static Task<HttpResponseMessage> Open(HttpClient client, decimal? openingCash) =>
            client.PostAsync("/api/retail/shifts/open", Json(new { openingCash }));

        private static Task<HttpResponseMessage> Close(HttpClient client, Dictionary<string, int>? counts, string? note = null, int? id = null) =>
            client.PostAsync(id == null ? "/api/retail/shifts/current/close" : $"/api/retail/shifts/{id}/close", Json(new { counts, note }));

        private static decimal Money(JsonElement e, string name) => e.GetProperty(name).GetDecimal();

        [Fact]
        public async Task A_shift_counts_cash_bills_khata_payments_and_cash_refunds_and_closes_with_no_difference()
        {
            using var f = Build();
            var owner = As(f, "admin", "owner-1", "Owner");
            var cashier = As(f, "cashier", "cashier-1", "Asha");
            var atta = await AddProduct(owner, "Atta 5 kg", 289m);
            var salt = await AddProduct(owner, "Salt 1 kg", 25m);

            var opened = await Read(await Open(cashier, 1000m));
            Assert.Equal("X", opened.GetProperty("kind").GetString());
            Assert.Equal("Asha", opened.GetProperty("userName").GetString());
            Assert.Equal(1000m, Money(opened, "expectedCash"));

            // Cash 500 for 289 keeps 289 (change 211); a UPI bill adds no cash.
            await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = Lines(atta, 1), cash = 500m })));
            await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = Lines(salt, 2), upi = 50m })));
            // A khata payment in cash goes into this drawer; one by UPI does not.
            var customer = (await Read(await owner.PostAsync("/api/retail/khata/customers", Json(new { name = "Ramesh", phone = "9825011111", creditLimit = 2000m })),
                HttpStatusCode.Created)).GetProperty("id").GetInt32();
            await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = Lines(atta, 1), khata = 289m, customerId = customer })));
            await Read(await cashier.PostAsync($"/api/retail/khata/customers/{customer}/payments", Json(new { amount = 100m, mode = "cash" })));
            await Read(await cashier.PostAsync($"/api/retail/khata/customers/{customer}/payments", Json(new { amount = 50m, mode = "upi" })));

            var x = (await Read(await cashier.GetAsync("/api/retail/shifts/current"))).GetProperty("shift");
            Assert.Equal(3, x.GetProperty("bills").GetInt32());
            Assert.Equal(628m, Money(x, "sales"));
            Assert.Equal(289m, Money(x, "cashSales"));
            Assert.Equal(50m, Money(x, "upiSales"));
            Assert.Equal(289m, Money(x, "khataSales"));
            Assert.Equal(100m, Money(x, "khataCashIn"));
            Assert.Equal(50m, Money(x, "khataUpiIn"));
            Assert.Equal(1389m, Money(x, "expectedCash"));

            // 2 x 500 + 3 x 100 + 4 x 20 + 9 x 1 = 1389: no difference, no note needed.
            var z = await Read(await Close(cashier, new Dictionary<string, int> { ["500"] = 2, ["100"] = 3, ["20"] = 4, ["1"] = 9, ["10"] = 0 }));
            Assert.Equal("Z", z.GetProperty("kind").GetString());
            Assert.Equal(1389m, Money(z, "countedCash"));
            Assert.Equal(0m, Money(z, "difference"));
            Assert.Equal("Asha", z.GetProperty("closedBy").GetString());
            var counts = z.GetProperty("counts").EnumerateArray().Select(c => (c.GetProperty("value").GetInt32(), c.GetProperty("count").GetInt32())).ToList();
            Assert.Equal(new[] { (500, 2), (100, 3), (20, 4), (1, 9) }, counts);

            // Negative: nothing is left to close, and a bill after the shift is not in it.
            Assert.Equal("You have no open shift.", await Message(await Close(cashier, new Dictionary<string, int>()), HttpStatusCode.NotFound));
            await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = Lines(salt, 1), cash = 25m })));
            var after = await Read(await cashier.GetAsync($"/api/retail/shifts/{z.GetProperty("id").GetInt32()}/report"));
            Assert.Equal(3, after.GetProperty("bills").GetInt32());
            Assert.Equal(1389m, Money(after, "expectedCash"));
            Assert.Equal(JsonValueKind.Null, (await Read(await cashier.GetAsync("/api/retail/shifts/current"))).GetProperty("shift").ValueKind);
        }

        [Fact]
        public async Task Cash_given_back_on_a_return_leaves_the_drawer_of_the_manager_who_gave_it()
        {
            using var f = Build();
            var owner = As(f, "admin", "owner-1");
            var manager = As(f, "manager", "manager-1", "Meena");
            var cashier = As(f, "cashier", "cashier-1");
            var salt = await AddProduct(owner, "Salt 1 kg", 25m);
            await Read(await manager.PostAsync("/api/retail/shifts/open", Json(new { openingCash = 200m })));
            await Read(await Open(cashier, 500m));
            var bill = await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = Lines(salt, 4), cash = 100m })));

            await Read(await manager.PostAsync($"/api/retail/returns/bill/{bill.GetProperty("number").GetInt32()}",
                Json(new { lines = new[] { new { position = 1, quantity = 1m } }, refund = "cash", reason = "Damaged" })), HttpStatusCode.Created);

            var mine = (await Read(await manager.GetAsync("/api/retail/shifts/current"))).GetProperty("shift");
            Assert.Equal(1, mine.GetProperty("returns").GetInt32());
            Assert.Equal(25m, Money(mine, "cashRefunds"));
            Assert.Equal(175m, Money(mine, "expectedCash"));
            var theirs = (await Read(await cashier.GetAsync("/api/retail/shifts/current"))).GetProperty("shift");
            Assert.Equal(600m, Money(theirs, "expectedCash"));
            Assert.Equal(0, theirs.GetProperty("returns").GetInt32());
        }

        [Fact]
        public async Task Opening_cash_is_checked_and_a_cashier_has_one_open_shift()
        {
            using var f = Build();
            var cashier = As(f, "cashier", "cashier-1");
            Assert.Equal("Type the cash in the drawer at the start (0 if none).", await Message(await Open(cashier, null), HttpStatusCode.BadRequest));
            Assert.Equal("The opening cash must be between ₹0 and ₹1,00,000.", await Message(await Open(cashier, -1m), HttpStatusCode.BadRequest));
            Assert.Equal("The opening cash must be between ₹0 and ₹1,00,000.", await Message(await Open(cashier, 100_000.01m), HttpStatusCode.BadRequest));
            Assert.Equal("Use at most 2 decimals in the amount.", await Message(await Open(cashier, 2.555m), HttpStatusCode.BadRequest));
            await Read(await Open(cashier, 0m));
            Assert.Equal("Your shift is already open.", await Message(await Open(cashier, 100m), HttpStatusCode.Conflict));
            // Another cashier, and the same cashier at another outlet, open their own.
            await Read(await Open(As(f, "cashier", "cashier-2"), 100m));
            await Read(await Open(As(f, "cashier", "cashier-1", outlet: "2"), 100m));
        }

        [Fact]
        public async Task A_short_or_over_drawer_needs_a_note_and_bad_counts_are_refused()
        {
            using var f = Build();
            var cashier = As(f, "cashier", "cashier-1");
            await Read(await Open(cashier, 500m));

            Assert.Equal("Count the cash in the drawer, note by note.", await Message(await Close(cashier, null), HttpStatusCode.BadRequest));
            Assert.Equal("₹2000 is not a note or coin the drawer takes.",
                await Message(await Close(cashier, new Dictionary<string, int> { ["2000"] = 1 }), HttpStatusCode.BadRequest));
            Assert.Equal("₹abc is not a note or coin the drawer takes.",
                await Message(await Close(cashier, new Dictionary<string, int> { ["abc"] = 1 }), HttpStatusCode.BadRequest));
            Assert.Equal("Enter between 0 and 10000 pieces of ₹100.",
                await Message(await Close(cashier, new Dictionary<string, int> { ["100"] = -1 }), HttpStatusCode.BadRequest));
            Assert.Equal("The drawer is ₹10.00 short. Write a note for the manager.",
                await Message(await Close(cashier, new Dictionary<string, int> { ["100"] = 4, ["50"] = 1, ["20"] = 2 }), HttpStatusCode.BadRequest));
            Assert.Equal("The drawer has ₹5.00 more than expected. Write a note for the manager.",
                await Message(await Close(cashier, new Dictionary<string, int> { ["500"] = 1, ["5"] = 1 }, "  "), HttpStatusCode.BadRequest));
            Assert.Equal("Keep the note to 200 letters.",
                await Message(await Close(cashier, new Dictionary<string, int> { ["500"] = 1 }, new string('a', 201)), HttpStatusCode.BadRequest));
            // Refused counts leave the shift open.
            Assert.NotEqual(JsonValueKind.Null, (await Read(await cashier.GetAsync("/api/retail/shifts/current"))).GetProperty("shift").ValueKind);

            var z = await Read(await Close(cashier, new Dictionary<string, int> { ["100"] = 4, ["50"] = 1, ["20"] = 2 }, "Gave ₹10 extra change"));
            Assert.Equal(-10m, Money(z, "difference"));
            Assert.Equal("Gave ₹10 extra change", z.GetProperty("note").GetString());
        }

        [Fact]
        public async Task The_manager_sees_every_shift_and_closes_one_left_open_and_a_cashier_sees_only_their_own()
        {
            using var f = Build();
            var manager = As(f, "manager", "manager-1", "Meena");
            var asha = As(f, "cashier", "cashier-1", "Asha");
            var ravi = As(f, "cashier", "cashier-2", "Ravi");
            var ashaShift = (await Read(await Open(asha, 100m))).GetProperty("id").GetInt32();
            var raviShift = (await Read(await Open(ravi, 200m))).GetProperty("id").GetInt32();
            await Read(await As(f, "cashier", "cashier-3", outlet: "2").PostAsync("/api/retail/shifts/open", Json(new { openingCash = 50m })));

            Assert.Equal("You can see only your own shifts.", await Message(await asha.GetAsync($"/api/retail/shifts/{raviShift}/report"), HttpStatusCode.Forbidden));
            Assert.Equal(HttpStatusCode.Forbidden, (await asha.GetAsync("/api/retail/shifts")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await Close(asha, new Dictionary<string, int> { ["100"] = 2 }, id: raviShift)).StatusCode);

            // Ravi left without closing: the manager counts ₹200 and closes it.
            var z = await Read(await Close(manager, new Dictionary<string, int> { ["100"] = 2 }, id: raviShift));
            Assert.Equal("Ravi", z.GetProperty("userName").GetString());
            Assert.Equal("Meena", z.GetProperty("closedBy").GetString());
            Assert.Equal("This shift is already closed.", await Message(await Close(manager, new Dictionary<string, int> { ["100"] = 2 }, id: raviShift), HttpStatusCode.Conflict));
            Assert.Equal("This shift was not found.", await Message(await Close(manager, new Dictionary<string, int>(), id: 999), HttpStatusCode.NotFound));

            // This outlet only, newest first; the other outlet's shift is not listed or readable.
            var rows = (await Read(await manager.GetAsync("/api/retail/shifts"))).EnumerateArray().ToList();
            Assert.Equal(new[] { raviShift, ashaShift }, rows.Select(r => r.GetProperty("id").GetInt32()).ToArray());
            Assert.Equal(0m, Money(rows[0], "difference"));
            Assert.Equal(JsonValueKind.Null, rows[1].GetProperty("closedAt").ValueKind);
            Assert.Equal(HttpStatusCode.NotFound, (await manager.GetAsync($"/api/retail/shifts/{raviShift + 1}/report")).StatusCode);
        }

        [Fact]
        public async Task When_the_owner_asks_for_shifts_a_cashier_cannot_take_payment_without_one()
        {
            using var f = Build();
            var owner = As(f, "admin", "owner-1");
            var cashier = As(f, "cashier", "cashier-1");
            var salt = await AddProduct(owner, "Salt 1 kg", 25m);

            // Off by default: a bill is paid with no shift and belongs to none.
            Assert.False((await Read(await cashier.GetAsync("/api/retail/settings"))).GetProperty("shiftsRequired").GetBoolean());
            await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = Lines(salt, 1), cash = 25m })));

            Assert.Equal(HttpStatusCode.Forbidden, (await cashier.PutAsync("/api/retail/settings", Json(new { shiftsRequired = true }))).StatusCode);
            Assert.True((await Read(await owner.PutAsync("/api/retail/settings", Json(new { shiftsRequired = true })))).GetProperty("shiftsRequired").GetBoolean());
            // A field left out keeps its value.
            Assert.True((await Read(await owner.PutAsync("/api/retail/settings", Json(new { })))).GetProperty("shiftsRequired").GetBoolean());
            Assert.True((await Read(await cashier.GetAsync("/api/retail/shifts/current"))).GetProperty("shiftsRequired").GetBoolean());

            Assert.Equal("Open your shift before taking payment.", await Message(await cashier.PostAsync("/api/retail/sales",
                Json(new { lines = Lines(salt, 1), cash = 25m })), HttpStatusCode.BadRequest));
            // Holding a bill needs no shift.
            await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = Lines(salt, 1), hold = true })));

            await Read(await Open(cashier, 0m));
            await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = Lines(salt, 2), cash = 100m })));
            var x = (await Read(await cashier.GetAsync("/api/retail/shifts/current"))).GetProperty("shift");
            Assert.Equal(1, x.GetProperty("bills").GetInt32());
            Assert.Equal(50m, Money(x, "expectedCash"));

            // The setting is per outlet: outlet 2 still bills without a shift.
            await Read(await As(f, "cashier", "cashier-2", outlet: "2").PostAsync("/api/retail/sales", Json(new { lines = Lines(salt, 1), cash = 25m })));
        }

        [Fact]
        public void Counts_are_kept_as_short_text_and_read_back()
        {
            var (counts, problem) = RetailShifts.CheckCounts(new Dictionary<string, int> { ["10"] = 3, ["500"] = 1, ["2"] = 0 });
            Assert.Null(problem);
            Assert.Equal("500x1 10x3", RetailShifts.CountsText(counts!));
            Assert.Equal(530m, RetailShifts.ReadCounts("500x1 10x3").Sum(c => c.Amount));
            Assert.Empty(RetailShifts.ReadCounts(null));
            Assert.Empty(RetailShifts.ReadCounts("bad 5x"));
        }
    }
}
