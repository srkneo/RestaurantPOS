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
using POSSystem.Billing;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // DUE1a (Mahesh, 13 Dec 2026): pay later (due) for regular guests. Off by default; a manager PIN is needed above
    // the limit; the guest pays later with the normal payments; the day report shows given and collected.
    public class DueTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public DueTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private record Setup(WebApplicationFactory<Program> F, int ThaliId);

        // No GST, so the totals are easy to read: 2 x Thali 250 = 500.
        private Setup Build()
        {
            var dbName = Guid.NewGuid().ToString();
            var f = _factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
            }));
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var outlet = db.Outlets.Single(o => o.Id == 1);
            var settings = outlet.GetSettings();
            settings.TaxMode = TaxMode.None;
            settings.PricesIncludeTax = false;
            outlet.Settings = settings.ToJson();
            var meals = new MenuCategory { Name = "Meals", SortOrder = 1 };
            db.MenuCategories.Add(meals);
            db.SaveChanges();
            var thali = new MenuItem { Name = "Gujarati Thali", Price = 250m, Category = "Meals", CategoryId = meals.Id, TaxRate = 0m };
            db.MenuItems.Add(thali);
            db.SaveChanges();
            return new Setup(f, thali.Id);
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static async Task<string> Message(HttpResponseMessage response, HttpStatusCode expected)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.StatusCode == expected, $"expected {(int)expected}, got {(int)response.StatusCode}: {body}");
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.GetProperty("message").GetString()!;
        }

        private static async Task TurnOn(Setup s, decimal max = 5000m)
        {
            var saved = await As(s.F, "admin").PutAsync("/api/dues/settings", Json(new { dueEnabled = true, maxDuePerGuest = max }));
            Assert.True(saved.IsSuccessStatusCode, await saved.Content.ReadAsStringAsync());
        }

        private static async Task<int> Guest(Setup s, string phone = "9876543210", string name = "Asha")
        {
            var guest = await As(s.F, "cashier").PostAsync("/api/customers", Json(new { name, phone, consent = true }));
            Assert.Equal(HttpStatusCode.Created, guest.StatusCode);
            return (await Read(guest)).GetProperty("id").GetInt32();
        }

        private static async Task<JsonElement> Bill(Setup s)
        {
            var order = await As(s.F, "cashier").PostAsync("/api/orders", Json(new
            {
                orderType = "Takeaway",
                customerName = "Asha",
                items = new object[] { new { menuItemId = s.ThaliId, quantity = 2 } },
                clientOrderId = Guid.NewGuid()
            }));
            Assert.Equal(HttpStatusCode.OK, order.StatusCode);
            var orderId = (await Read(order)).GetProperty("orderId").GetInt32();
            var bill = await As(s.F, "cashier").PostAsync($"/api/orders/{orderId}/bill", Json(new { }));
            Assert.True(bill.StatusCode == HttpStatusCode.Created, await bill.Content.ReadAsStringAsync());
            return await Read(bill);
        }

        private static int Id(JsonElement bill) => bill.GetProperty("id").GetInt32();
        private static int Version(JsonElement bill) => bill.GetProperty("version").GetInt32();

        private static Task<HttpResponseMessage> OnDue(Setup s, JsonElement bill, int? customerId, string role = "cashier",
            string? pin = null, int? version = null, string tenant = "1") =>
            As(s.F, role, tenant).PostAsync($"/api/bills/{Id(bill)}/due", Json(new { customerId, version = version ?? Version(bill), approverPin = pin }));

        private static Task<HttpResponseMessage> Pay(Setup s, int billId, decimal amount, int version, string method = "cash") =>
            As(s.F, "cashier").PostAsync($"/api/bills/{billId}/payments", Json(new { method, amount, version }));

        private static async Task ManagerWithPin(Setup s, string pin)
        {
            var staff = await As(s.F, "admin").PostAsync("/api/staff",
                Json(new { email = "meena.manager@test.local", displayName = "Meena", role = "manager", password = "Staff#2026x", isDevice = false }));
            Assert.Equal(HttpStatusCode.Created, staff.StatusCode);
            var id = (await Read(staff)).GetProperty("id").GetString();
            Assert.True((await As(s.F, "admin").PutAsync($"/api/staff/{id}/pin", Json(new { pin }))).IsSuccessStatusCode);
        }

        [Fact]
        public async Task BillOnDue_IsCollectedLaterInParts()
        {
            var s = Build();
            await TurnOn(s);
            var guestId = await Guest(s);
            var bill = await Bill(s);

            var put = await OnDue(s, bill, guestId);
            Assert.True(put.IsSuccessStatusCode, await put.Content.ReadAsStringAsync());
            var onDue = await Read(put);
            Assert.Equal(guestId, onDue.GetProperty("dueCustomerId").GetInt32());
            Assert.Equal("Unpaid", onDue.GetProperty("status").GetString());

            var dues = await Read(await As(s.F, "cashier").GetAsync("/api/dues"));
            Assert.Equal(1, dues.GetArrayLength());
            Assert.Equal("Asha", dues[0].GetProperty("name").GetString());
            Assert.Equal(500m, dues[0].GetProperty("total").GetDecimal());
            Assert.Equal(1, dues[0].GetProperty("bills").GetInt32());

            var part = await Pay(s, Id(bill), 200m, Version(onDue));
            Assert.True(part.IsSuccessStatusCode, await part.Content.ReadAsStringAsync());
            var afterPart = await Read(part);
            Assert.Equal("Unpaid", afterPart.GetProperty("status").GetString());
            var guestDues = await Read(await As(s.F, "cashier").GetAsync($"/api/dues/{guestId}"));
            Assert.Equal(300m, guestDues.GetProperty("total").GetDecimal());
            Assert.Equal(300m, guestDues.GetProperty("bills")[0].GetProperty("due").GetDecimal());

            var rest = await Pay(s, Id(bill), 300m, Version(afterPart), "upi");
            Assert.True(rest.IsSuccessStatusCode, await rest.Content.ReadAsStringAsync());
            Assert.Equal("Paid", (await Read(rest)).GetProperty("status").GetString());
            Assert.Equal(0, (await Read(await As(s.F, "cashier").GetAsync("/api/dues"))).GetArrayLength());

            // The day report shows what was given on due and what came back, apart from sales.
            var report = await Read(await As(s.F, "manager").GetAsync($"/api/reports/day?date={bill.GetProperty("businessDate").GetString()}"));
            Assert.Equal(500m, report.GetProperty("dueGiven").GetDecimal());
            Assert.Equal(500m, report.GetProperty("dueCollected").GetDecimal());
            Assert.Equal(500m, report.GetProperty("total").GetDecimal());
        }

        [Fact]
        public async Task PuttingOnDue_IsRefusedWhenItCannotBeDone()
        {
            var s = Build();
            var guestId = await Guest(s);
            var bill = await Bill(s);

            Assert.Equal("Pay later (due) is turned off. The owner can turn it on in Billing settings.",
                await Message(await OnDue(s, bill, guestId), HttpStatusCode.BadRequest));
            await TurnOn(s);

            Assert.Equal("Choose the loyalty guest who will pay later.", await Message(await OnDue(s, bill, null), HttpStatusCode.BadRequest));
            Assert.Equal("Guest not found.", await Message(await OnDue(s, bill, 99999), HttpStatusCode.NotFound));
            Assert.Equal("This bill was changed on another screen.",
                await Message(await OnDue(s, bill, guestId, version: Version(bill) + 5), HttpStatusCode.Conflict));
            Assert.Equal(HttpStatusCode.NotFound, (await As(s.F, "cashier").PostAsync("/api/bills/99999/due",
                Json(new { customerId = guestId, version = 1 }))).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await OnDue(s, bill, guestId, role: "kitchen")).StatusCode);

            var onDue = await Read(await OnDue(s, bill, guestId));
            Assert.Equal("This bill is already on due.",
                await Message(await OnDue(s, onDue, guestId), HttpStatusCode.Conflict));

            var paid = await Bill(s);
            var paidBill = await Read(await Pay(s, Id(paid), 500m, Version(paid)));
            Assert.Equal("This bill is already paid.", await Message(await OnDue(s, paidBill, guestId), HttpStatusCode.Conflict));

            var voided = await Bill(s);
            var voidedBill = await Read(await As(s.F, "manager").PostAsync($"/api/bills/{Id(voided)}/void",
                Json(new { reason = "Guest left", version = Version(voided) })));
            Assert.Equal("This bill is void.", await Message(await OnDue(s, voidedBill, guestId), HttpStatusCode.Conflict));
        }

        [Fact]
        public async Task AboveTheLimit_NeedsAManagerPin()
        {
            var s = Build();
            await TurnOn(s, max: 600m);
            await ManagerWithPin(s, "4321");
            var guestId = await Guest(s);
            Assert.True((await OnDue(s, await Bill(s), guestId)).IsSuccessStatusCode);

            var second = await Bill(s);
            var noPin = await OnDue(s, second, guestId);
            Assert.Equal(HttpStatusCode.Forbidden, noPin.StatusCode);
            var refused = await Read(noPin);
            Assert.Equal("pin-required", refused.GetProperty("code").GetString());
            Assert.Contains("1000", refused.GetProperty("message").GetString());
            Assert.Contains("600", refused.GetProperty("message").GetString());

            var wrong = await OnDue(s, second, guestId, pin: "1111");
            Assert.Equal(HttpStatusCode.Forbidden, wrong.StatusCode);
            Assert.Equal("wrong-pin", (await Read(wrong)).GetProperty("code").GetString());

            var allowed = await OnDue(s, second, guestId, pin: "4321");
            Assert.True(allowed.IsSuccessStatusCode, await allowed.Content.ReadAsStringAsync());

            // A manager approves by themselves.
            Assert.True((await OnDue(s, await Bill(s), guestId, role: "manager")).IsSuccessStatusCode);
            Assert.Equal(1500m, (await Read(await As(s.F, "cashier").GetAsync("/api/dues")))[0].GetProperty("total").GetDecimal());
        }

        [Fact]
        public async Task VoidingADueBill_TakesItOffTheDues()
        {
            var s = Build();
            await TurnOn(s);
            var guestId = await Guest(s);
            var onDue = await Read(await OnDue(s, await Bill(s), guestId));
            var voided = await As(s.F, "manager").PostAsync($"/api/bills/{Id(onDue)}/void",
                Json(new { reason = "Wrong guest", version = Version(onDue) }));
            Assert.True(voided.IsSuccessStatusCode, await voided.Content.ReadAsStringAsync());
            Assert.Equal(0, (await Read(await As(s.F, "cashier").GetAsync("/api/dues"))).GetArrayLength());
            Assert.Equal(0m, (await Read(await As(s.F, "cashier").GetAsync($"/api/dues/{guestId}"))).GetProperty("total").GetDecimal());
        }

        [Fact]
        public async Task AnotherBusiness_SeesNoDues()
        {
            var s = Build();
            await TurnOn(s);
            var guestId = await Guest(s);
            var bill = await Bill(s);
            Assert.True((await OnDue(s, bill, guestId)).IsSuccessStatusCode);

            Assert.Equal(0, (await Read(await As(s.F, "cashier", "2").GetAsync("/api/dues"))).GetArrayLength());
            Assert.Equal(HttpStatusCode.NotFound, (await As(s.F, "cashier", "2").GetAsync($"/api/dues/{guestId}")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await OnDue(s, bill, guestId, tenant: "2")).StatusCode);
        }

        [Fact]
        public async Task Settings_AreOffByDefault_AndOnlyTheOwnerChangesThem()
        {
            var s = Build();
            var start = await Read(await As(s.F, "cashier").GetAsync("/api/dues/settings"));
            Assert.False(start.GetProperty("dueEnabled").GetBoolean());
            Assert.Equal(5000m, start.GetProperty("maxDuePerGuest").GetDecimal());

            Assert.Equal(HttpStatusCode.Forbidden, (await As(s.F, "manager").PutAsync("/api/dues/settings",
                Json(new { dueEnabled = true, maxDuePerGuest = 1000m }))).StatusCode);
            const string bad = "The most a guest can owe must be above 0 and at most 1000000 rupees.";
            Assert.Equal(bad, await Message(await As(s.F, "admin").PutAsync("/api/dues/settings",
                Json(new { dueEnabled = true, maxDuePerGuest = 0m })), HttpStatusCode.BadRequest));
            Assert.Equal(bad, await Message(await As(s.F, "admin").PutAsync("/api/dues/settings",
                Json(new { dueEnabled = true, maxDuePerGuest = 2000000m })), HttpStatusCode.BadRequest));

            await TurnOn(s, 2500.5m);
            var saved = await Read(await As(s.F, "cashier").GetAsync("/api/dues/settings"));
            Assert.True(saved.GetProperty("dueEnabled").GetBoolean());
            Assert.Equal(2500.5m, saved.GetProperty("maxDuePerGuest").GetDecimal());
        }

        [Fact]
        public async Task DueOff_InThePlan_RefusesEverything()
        {
            var s = Build();
            await TurnOn(s);
            var guestId = await Guest(s);
            var bill = await Bill(s);
            using (var scope = s.F.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.Tenants.IgnoreQueryFilters().Single(t => t.Id == 1).Capabilities =
                    TenantCapabilities.ToJson(Capabilities.Keys.Where(k => k != Capabilities.Due));
                db.SaveChanges();
            }
            Assert.Equal(CapabilityFilter.Message(Capabilities.Due),
                await Message(await As(s.F, "cashier").GetAsync("/api/dues"), HttpStatusCode.Forbidden));
            Assert.Equal(CapabilityFilter.Message(Capabilities.Due), await Message(await OnDue(s, bill, guestId), HttpStatusCode.Forbidden));
        }
    }
}
