using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Orders;
using Xunit;

namespace RestaurantPOS.Tests
{
    // GUEST1a (billing gaps, spec 25): number of guests on a dine-in order and bill, the owner's setting, and the Guests report.
    public class GuestTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public GuestTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private record Setup(WebApplicationFactory<Program> F, int ThaliId, int TableId);

        // No GST, so the totals are easy to read: one Thali is 250.
        private Setup Build(string askGuests = "off")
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
            settings.DeliveryEnabled = true;
            settings.AskGuests = askGuests;
            outlet.Settings = settings.ToJson();
            var meals = new MenuCategory { Name = "Meals", SortOrder = 1 };
            db.MenuCategories.Add(meals);
            db.SaveChanges();
            var thali = new MenuItem { Name = "Gujarati Thali", Price = 250m, Category = "Meals", CategoryId = meals.Id, TaxRate = 0m };
            db.MenuItems.Add(thali);
            var table = new RestaurantTable { TableNumber = "G1", IsActive = true };
            db.RestaurantTables.Add(table);
            db.SaveChanges();
            return new Setup(f, thali.Id, table.Id);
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

        // Each dine-in order gets its own table, so a new order never joins a running one.
        private static int _tables = 100;
        private static async Task<int> NewTable(Setup s)
        {
            using var scope = s.F.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var table = new RestaurantTable { TableNumber = $"T{System.Threading.Interlocked.Increment(ref _tables)}", IsActive = true };
            db.RestaurantTables.Add(table);
            await db.SaveChangesAsync();
            return table.Id;
        }

        private static Task<HttpResponseMessage> Place(Setup s, string type, int? guests, int quantity = 1, int? table = null) =>
            As(s.F, "cashier").PostAsync("/api/orders", Json(new Dictionary<string, object?>
            {
                ["orderType"] = type,
                ["table"] = type == "DineIn" ? table ?? s.TableId : null,
                ["customerName"] = type == "DineIn" ? null : "Asha",
                ["customerPhone"] = type == "Delivery" ? "9876543210" : null,
                ["deliveryAddress"] = type == "Delivery" ? "12 Station Road, Anand" : null,
                ["guests"] = guests,
                ["items"] = new object[] { new { menuItemId = s.ThaliId, quantity } },
                ["clientOrderId"] = Guid.NewGuid(),
            }));

        private static async Task<JsonElement> Billed(Setup s, string type, int? guests, int quantity)
        {
            var orderId = (await Read(await Place(s, type, guests, quantity, type == "DineIn" ? await NewTable(s) : null))).GetProperty("orderId").GetInt32();
            return await Read(await As(s.F, "cashier").PostAsync($"/api/orders/{orderId}/bill", Json(new { })));
        }

        private static async Task SetAskGuests(Setup s, string value, HttpStatusCode expected = HttpStatusCode.OK, string role = "admin")
        {
            var current = JsonNode.Parse(await (await As(s.F, "admin").GetAsync("/api/admin/settings")).Content.ReadAsStringAsync())!.AsObject();
            current["askGuests"] = value;
            var saved = await As(s.F, role).PutAsync("/api/admin/settings",
                new StringContent(current.ToJsonString(), Encoding.UTF8, "application/json"));
            Assert.True(saved.StatusCode == expected, $"expected {(int)expected}, got {(int)saved.StatusCode}: {await saved.Content.ReadAsStringAsync()}");
        }

        [Fact]
        public async Task Guests_AreSavedOnTheOrderAndTheBill()
        {
            var s = Build();
            var placed = await Read(await Place(s, "DineIn", 4, quantity: 2));
            var orderId = placed.GetProperty("orderId").GetInt32();
            Assert.Equal(4, (await Read(await As(s.F, "cashier").GetAsync($"/api/orders/{orderId}"))).GetProperty("guests").GetInt32());
            var bill = await Read(await As(s.F, "cashier").PostAsync($"/api/orders/{orderId}/bill", Json(new { })));
            Assert.Equal(4, bill.GetProperty("guests").GetInt32());
        }

        [Fact]
        public async Task WhenOffOrOptional_ADineInOrderNeedsNoGuests()
        {
            foreach (var mode in new[] { "off", "optional" })
            {
                var s = Build(mode);
                var placed = await Read(await Place(s, "DineIn", null));
                var order = await Read(await As(s.F, "cashier").GetAsync($"/api/orders/{placed.GetProperty("orderId").GetInt32()}"));
                Assert.Equal(JsonValueKind.Null, order.GetProperty("guests").ValueKind);
            }
        }

        [Fact]
        public async Task WhenRequired_ADineInOrderWithoutGuestsIsRefused()
        {
            var s = Build("required");
            Assert.Equal(GuestRules.Needed, await Message(await Place(s, "DineIn", null), HttpStatusCode.BadRequest));
            Assert.True((await Place(s, "DineIn", 2)).IsSuccessStatusCode);
            // Takeaway never asks for guests, even when required.
            Assert.True((await Place(s, "Takeaway", null)).IsSuccessStatusCode);
        }

        [Theory]
        [InlineData(0)]
        [InlineData(-1)]
        [InlineData(100)]
        public async Task GuestsOutsideOneTo99_AreRefused(int guests)
        {
            var s = Build("optional");
            Assert.Equal(GuestRules.OutOfRange, await Message(await Place(s, "DineIn", guests), HttpStatusCode.BadRequest));
        }

        [Fact]
        public async Task GuestsOnTakeawayOrDelivery_AreRefused()
        {
            var s = Build("optional");
            Assert.Equal(GuestRules.OnlyDineIn, await Message(await Place(s, "Takeaway", 2), HttpStatusCode.BadRequest));
            Assert.Equal(GuestRules.OnlyDineIn, await Message(await Place(s, "Delivery", 2), HttpStatusCode.BadRequest));
        }

        [Fact]
        public void QrOrdersAndSimpleCounters_AreNeverRefusedForMissingGuests()
        {
            var required = new OutletSettings { AskGuests = GuestRules.Required };
            Assert.Null(GuestRules.Check(OrderType.DineIn, null, required, fromQr: true));
            Assert.Throws<ArgumentException>(() => GuestRules.Check(OrderType.DineIn, null, required, fromQr: false));
            Assert.Null(GuestRules.Check(OrderType.DineIn, null, new OutletSettings { AskGuests = GuestRules.Required, SimpleCounter = true }, fromQr: false));
            Assert.Equal(GuestRules.Off, GuestRules.Mode(new OutletSettings { AskGuests = "sometimes" }));
        }

        [Fact]
        public async Task Setting_IsOffByDefault_AndOnlyTheOwnerChangesIt()
        {
            var s = Build();
            Assert.Equal("off", (await Read(await As(s.F, "cashier").GetAsync("/api/store/settings"))).GetProperty("askGuests").GetString());
            await SetAskGuests(s, "sometimes", HttpStatusCode.BadRequest);
            await SetAskGuests(s, "required", HttpStatusCode.Forbidden, role: "manager");
            Assert.Equal("off", (await Read(await As(s.F, "cashier").GetAsync("/api/store/settings"))).GetProperty("askGuests").GetString());
            await SetAskGuests(s, "required");
            Assert.Equal("required", (await Read(await As(s.F, "cashier").GetAsync("/api/store/settings"))).GetProperty("askGuests").GetString());
            Assert.Equal(GuestRules.Needed, await Message(await Place(s, "DineIn", null), HttpStatusCode.BadRequest));
        }

        [Fact]
        public async Task GuestReport_CountsGuestsAndSpendPerGuest()
        {
            var s = Build("optional");
            await Billed(s, "DineIn", 4, 4);   // 1000 for 4 guests
            await Billed(s, "DineIn", 3, 3);   // 750 for 3 guests
            await Billed(s, "DineIn", null, 1); // dine-in, no number given: counted as a bill, not in the average
            await Billed(s, "Takeaway", null, 1);
            var voided = await Billed(s, "DineIn", 2, 2);
            Assert.True((await As(s.F, "manager").PostAsync($"/api/bills/{voided.GetProperty("id").GetInt32()}/void",
                Json(new { reason = "Wrong table", version = voided.GetProperty("version").GetInt32() }))).IsSuccessStatusCode);

            var report = await Read(await As(s.F, "manager").GetAsync("/api/reports/guests"));
            Assert.Equal(7, report.GetProperty("guests").GetInt32());
            Assert.Equal(3, report.GetProperty("dineInBills").GetInt32());
            Assert.Equal(2, report.GetProperty("billsWithGuests").GetInt32());
            Assert.Equal(1750m, report.GetProperty("total").GetDecimal());
            Assert.Equal(250m, report.GetProperty("averagePerGuest").GetDecimal());
            var day = Assert.Single(report.GetProperty("days").EnumerateArray());
            Assert.Equal(7, day.GetProperty("guests").GetInt32());
            Assert.Equal(2, day.GetProperty("bills").GetInt32());
        }

        [Fact]
        public async Task GuestReport_IsForManagers_AndShowsOnlyThisBusiness()
        {
            var s = Build("optional");
            await Billed(s, "DineIn", 5, 2);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(s.F, "cashier").GetAsync("/api/reports/guests")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(s.F, "waiter").GetAsync("/api/reports/guests")).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await As(s.F, "manager").GetAsync("/api/reports/guests?from=2026-13-01")).StatusCode);

            var other = await As(s.F, "admin", "2").GetAsync("/api/reports/guests");
            if (other.IsSuccessStatusCode) Assert.Equal(0, (await Read(other)).GetProperty("guests").GetInt32());
        }
    }
}
