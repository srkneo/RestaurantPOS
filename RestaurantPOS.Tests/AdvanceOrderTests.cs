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
using Xunit;

namespace RestaurantPOS.Tests
{
    // ADV1a (Mahesh, 13 Dec 2026): advance orders. Booked for later with an advance, kept out of the kitchen until the
    // lead time, then released as a normal order; the advance becomes a payment on its bill.
    public class AdvanceOrderTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public AdvanceOrderTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private record Setup(WebApplicationFactory<Program> F, int CakeId);

        // No GST, so totals are easy: 2 x Chocolate cake 500 = 1000.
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
            settings.DeliveryEnabled = true;
            outlet.Settings = settings.ToJson();
            var cakes = new MenuCategory { Name = "Cakes", SortOrder = 1 };
            db.MenuCategories.Add(cakes);
            db.SaveChanges();
            var cake = new MenuItem { Name = "Chocolate cake", Price = 500m, Category = "Cakes", CategoryId = cakes.Id, TaxRate = 0m };
            db.MenuItems.Add(cake);
            db.SaveChanges();
            return new Setup(f, cake.Id);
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

        private static async Task TurnOn(Setup s, int lead = 60)
        {
            var saved = await As(s.F, "admin").PutAsync("/api/advance-orders/settings", Json(new { advanceOrdersEnabled = true, advanceLeadMinutes = lead }));
            Assert.True(saved.IsSuccessStatusCode, await saved.Content.ReadAsStringAsync());
        }

        private static Task<HttpResponseMessage> Book(Setup s, DateTime when, decimal advance = 0m, string method = "cash",
            string type = "Takeaway", int quantity = 2, string? phone = "9876543210", object[]? items = null, string role = "cashier", string? address = null) =>
            As(s.F, role).PostAsync("/api/advance-orders", Json(new
            {
                orderType = type,
                customerName = "Riya",
                customerPhone = phone,
                deliveryAddress = address,
                scheduledFor = when,
                items = items ?? new object[] { new { menuItemId = s.CakeId, quantity, note = "Happy birthday Riya" } },
                advanceMethod = method,
                advanceAmount = advance,
                clientOrderId = Guid.NewGuid()
            }));

        private static async Task<JsonElement> Booked(Setup s, DateTime when, decimal advance = 0m)
        {
            var booked = await Book(s, when, advance);
            Assert.True(booked.StatusCode == HttpStatusCode.Created, await booked.Content.ReadAsStringAsync());
            return await Read(booked);
        }

        private static async Task<JsonElement> Find(Setup s, int id)
        {
            var today = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-1);
            var list = await Read(await As(s.F, "cashier").GetAsync($"/api/advance-orders?from={today:yyyy-MM-dd}&to={today.AddDays(62):yyyy-MM-dd}"));
            return list.EnumerateArray().Single(a => a.GetProperty("id").GetInt32() == id);
        }

        private static async Task<int> Release(Setup s, DateTime now) =>
            await AdvanceService.ReleaseDue(s.F.Services.GetRequiredService<IServiceScopeFactory>(), now);

        private static async Task<bool> InKitchen(Setup s) =>
            (await Read(await As(s.F, "cashier").GetAsync("/api/orders"))).EnumerateArray()
                .Any(o => o.GetProperty("customerName").GetString() == "Riya");

        [Fact]
        public async Task AdvanceOrder_ReachesKitchenAtLeadTime_AndAdvanceIsPaidOnTheBill()
        {
            var s = Build();
            await TurnOn(s);
            var opened = await As(s.F, "cashier").PostAsync("/api/shifts/open", Json(new { openingCash = 1000m }));
            Assert.True(opened.IsSuccessStatusCode, await opened.Content.ReadAsStringAsync());

            var when = DateTime.UtcNow.AddDays(1);
            var booked = await Booked(s, when, 300m);
            var id = booked.GetProperty("id").GetInt32();
            Assert.Equal("Booked", booked.GetProperty("status").GetString());
            Assert.Equal(1000m, booked.GetProperty("orderValue").GetDecimal());
            Assert.Equal(300m, booked.GetProperty("advancePaid").GetDecimal());
            Assert.Equal("2 x Chocolate cake", booked.GetProperty("itemsText").GetString());

            // The cash advance is in the drawer.
            var shift = (await Read(await As(s.F, "cashier").GetAsync("/api/shifts/current"))).GetProperty("shift");
            Assert.Equal(300m, shift.GetProperty("cashIn").GetDecimal());

            // Not in the kitchen before the lead time; in it after.
            Assert.False(await InKitchen(s));
            Assert.Equal(0, await Release(s, when.AddMinutes(-61)));
            Assert.False(await InKitchen(s));
            Assert.Equal(1, await Release(s, when.AddMinutes(-59)));
            Assert.True(await InKitchen(s));
            Assert.Equal(0, await Release(s, when.AddMinutes(-58)));

            var released = await Find(s, id);
            Assert.Equal("Released", released.GetProperty("status").GetString());
            var orderId = released.GetProperty("kitchenOrderId").GetInt32();
            Assert.True(released.GetProperty("tokenNumber").GetInt32() > 0);

            // The bill takes the advance as a payment; the rest is paid as usual.
            var billResponse = await As(s.F, "cashier").PostAsync($"/api/orders/{orderId}/bill", Json(new { }));
            Assert.True(billResponse.StatusCode == HttpStatusCode.Created, await billResponse.Content.ReadAsStringAsync());
            var bill = await Read(billResponse);
            Assert.Equal(1000m, bill.GetProperty("total").GetDecimal());
            Assert.Equal(700m, bill.GetProperty("amountDue").GetDecimal());
            var payment = bill.GetProperty("payments").EnumerateArray().Single();
            Assert.Equal("Advance", payment.GetProperty("method").GetString());
            Assert.Equal(300m, payment.GetProperty("amount").GetDecimal());

            var paid = await As(s.F, "cashier").PostAsync($"/api/bills/{bill.GetProperty("id").GetInt32()}/payments",
                Json(new { method = "cash", amount = 700m, version = bill.GetProperty("version").GetInt32() }));
            Assert.True(paid.IsSuccessStatusCode, await paid.Content.ReadAsStringAsync());
            Assert.Equal("Paid", (await Read(paid)).GetProperty("status").GetString());

            var after = await Find(s, id);
            Assert.Equal(300m, after.GetProperty("advanceUsed").GetDecimal());
            Assert.Equal(0m, after.GetProperty("toReturn").GetDecimal());

            // The day report counts the advance taken today.
            using var scope = s.F.Services.CreateScope();
            var date = BusinessClock.BusinessDate(DateTime.UtcNow, BusinessClock.DefaultTimeZone, BusinessClock.DefaultDayStartHour);
            var report = await scope.ServiceProvider.GetRequiredService<DayCloseService>().DayReport(date);
            Assert.Equal(300m, report.AdvanceReceived);
        }

        // ADVN1: the kitchen ticket of an advance order said "By" and the id of the login, not the name of the person.
        [Theory]
        [InlineData("Meena", "Meena")]
        [InlineData(null, "meena@shop.example")]
        [InlineData("nobody", null)]
        public async Task TheKitchenTicket_NamesWhoBookedIt_NotTheIdOfTheLogin(string? displayName, string? expected)
        {
            var s = Build();
            await TurnOn(s);
            var when = DateTime.UtcNow.AddDays(1);
            var id = (await Booked(s, when)).GetProperty("id").GetInt32();
            using (var scope = s.F.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                if (displayName != "nobody")
                    db.Users.Add(new AppUser { Id = "login-7", UserName = "meena@shop.example", Email = "meena@shop.example", DisplayName = displayName!, TenantId = 1, OutletId = 1 });
                (await db.AdvanceOrders.IgnoreQueryFilters().SingleAsync(a => a.Id == id)).BookedBy = "login-7";
                await db.SaveChangesAsync();
            }

            Assert.Equal(1, await Release(s, when.AddMinutes(-59)));

            using var after = s.F.Services.CreateScope();
            var kitchen = await after.ServiceProvider.GetRequiredService<AppDbContext>().KitchenOrders.IgnoreQueryFilters().SingleAsync(o => o.CustomerName == "Riya");
            Assert.Equal(expected, kitchen.TakenBy);
        }

        [Fact]
        public async Task Booking_IsRefused_WhenTurnedOffOrWrong()
        {
            var s = Build();
            Assert.Equal(AdvanceRules.TurnedOff, await Message(await Book(s, DateTime.UtcNow.AddDays(1)), HttpStatusCode.BadRequest));
            await TurnOn(s);

            var tomorrow = DateTime.UtcNow.AddDays(1);
            Assert.Equal(AdvanceRules.BadTime, await Message(await Book(s, DateTime.UtcNow.AddHours(-1)), HttpStatusCode.BadRequest));
            Assert.Equal(AdvanceRules.BadTime, await Message(await Book(s, DateTime.UtcNow.AddMinutes(10)), HttpStatusCode.BadRequest));
            Assert.Equal(AdvanceRules.BadTime, await Message(await Book(s, DateTime.UtcNow.AddDays(61)), HttpStatusCode.BadRequest));
            Assert.Equal(AdvanceRules.NoDineIn, await Message(await Book(s, tomorrow, type: "DineIn"), HttpStatusCode.BadRequest));
            Assert.Equal(AdvanceRules.TooMuch, await Message(await Book(s, tomorrow, 1001m), HttpStatusCode.BadRequest));
            Assert.Equal(AdvanceRules.CashOrUpi, await Message(await Book(s, tomorrow, 100m, method: "card"), HttpStatusCode.BadRequest));
            Assert.Equal(AdvanceRules.CashOrUpi, await Message(await Book(s, tomorrow, 100m, method: "advance"), HttpStatusCode.BadRequest));
            Assert.Equal(AdvanceRules.NeedsMobile, await Message(await Book(s, tomorrow, phone: "12345"), HttpStatusCode.BadRequest));
            Assert.Equal(AdvanceRules.NoOpenItems, await Message(await Book(s, tomorrow,
                items: new object[] { new { menuItemId = 0, quantity = 1, openName = "Custom cake", openPrice = 900m } }), HttpStatusCode.BadRequest));
            await Message(await Book(s, tomorrow, items: Array.Empty<object>()), HttpStatusCode.BadRequest);
            await Message(await Book(s, tomorrow, items: new object[] { new { menuItemId = 99999, quantity = 1 } }), HttpStatusCode.BadRequest);
            await Message(await Book(s, tomorrow, type: "Delivery"), HttpStatusCode.BadRequest);
            Assert.Equal(HttpStatusCode.Created, (await Book(s, tomorrow, type: "Delivery", address: "12 Station Road, Anand")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await Book(s, tomorrow, role: "waiter")).StatusCode);

            var bad = await As(s.F, "admin").PutAsync("/api/advance-orders/settings", Json(new { advanceOrdersEnabled = true, advanceLeadMinutes = 10 }));
            Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
            var notOwner = await As(s.F, "cashier").PutAsync("/api/advance-orders/settings", Json(new { advanceOrdersEnabled = false, advanceLeadMinutes = 60 }));
            Assert.Equal(HttpStatusCode.Forbidden, notOwner.StatusCode);
        }

        [Fact]
        public async Task MoreAdvance_UpToTheOrderValue_AndNeverAsABillPayment()
        {
            var s = Build();
            await TurnOn(s);
            var booked = await Booked(s, DateTime.UtcNow.AddDays(2), 200m);
            var id = booked.GetProperty("id").GetInt32();
            var version = booked.GetProperty("version").GetInt32();

            var more = await As(s.F, "cashier").PostAsync($"/api/advance-orders/{id}/payments", Json(new { method = "upi", amount = 300m, reference = "UPI123", version }));
            Assert.True(more.IsSuccessStatusCode, await more.Content.ReadAsStringAsync());
            var after = await Read(more);
            Assert.Equal(500m, after.GetProperty("advancePaid").GetDecimal());
            Assert.Equal(2, after.GetProperty("payments").GetArrayLength());

            await Message(await As(s.F, "cashier").PostAsync($"/api/advance-orders/{id}/payments", Json(new { method = "cash", amount = 10m, version })), HttpStatusCode.Conflict);
            Assert.Equal(AdvanceRules.TooMuch, await Message(await As(s.F, "cashier").PostAsync($"/api/advance-orders/{id}/payments",
                Json(new { method = "cash", amount = 501m, version = after.GetProperty("version").GetInt32() })), HttpStatusCode.BadRequest));
            await Message(await As(s.F, "cashier").PostAsync($"/api/advance-orders/{id}/payments",
                Json(new { method = "cash", amount = 0m, version = after.GetProperty("version").GetInt32() })), HttpStatusCode.BadRequest);

            // Staff can never pick "Advance" on a bill themselves.
            var order = await As(s.F, "cashier").PostAsync("/api/orders", Json(new
            {
                orderType = "Takeaway", customerName = "Walk-in",
                items = new object[] { new { menuItemId = s.CakeId, quantity = 1 } }, clientOrderId = Guid.NewGuid()
            }));
            var orderId = (await Read(order)).GetProperty("orderId").GetInt32();
            var bill = await Read(await As(s.F, "cashier").PostAsync($"/api/orders/{orderId}/bill", Json(new { })));
            Assert.Equal("Choose Cash or UPI.", await Message(await As(s.F, "cashier").PostAsync($"/api/bills/{bill.GetProperty("id").GetInt32()}/payments",
                Json(new { method = "advance", amount = 100m, version = bill.GetProperty("version").GetInt32() })), HttpStatusCode.BadRequest));
        }

        [Fact]
        public async Task Cancel_NeedsAReason_AndShowsTheAdvanceToReturn()
        {
            var s = Build();
            await TurnOn(s);
            var when = DateTime.UtcNow.AddDays(1);
            var booked = await Booked(s, when, 250m);
            var id = booked.GetProperty("id").GetInt32();
            var version = booked.GetProperty("version").GetInt32();

            Assert.Equal(AdvanceRules.NeedsReason, await Message(await As(s.F, "cashier").PostAsync($"/api/advance-orders/{id}/cancel",
                Json(new { reason = "", version })), HttpStatusCode.BadRequest));
            var cancelled = await As(s.F, "cashier").PostAsync($"/api/advance-orders/{id}/cancel", Json(new { reason = "Party called off", version }));
            Assert.True(cancelled.IsSuccessStatusCode, await cancelled.Content.ReadAsStringAsync());
            var body = await Read(cancelled);
            Assert.Equal("Cancelled", body.GetProperty("status").GetString());
            Assert.Equal(250m, body.GetProperty("toReturn").GetDecimal());

            await Message(await As(s.F, "cashier").PostAsync($"/api/advance-orders/{id}/cancel",
                Json(new { reason = "Again", version = body.GetProperty("version").GetInt32() })), HttpStatusCode.Conflict);
            Assert.Equal(0, await Release(s, when));
            Assert.False(await InKitchen(s));
        }

        [Fact]
        public async Task SoldOutAtRelease_IsShown_AndCanBeSentAgain()
        {
            var s = Build();
            await TurnOn(s);
            var when = DateTime.UtcNow.AddDays(1);
            var id = (await Booked(s, when)).GetProperty("id").GetInt32();

            using (var scope = s.F.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.MenuItems.Single(m => m.Id == s.CakeId).IsAvailable = false;
                db.SaveChanges();
            }
            Assert.Equal(0, await Release(s, when));
            var stuck = await Find(s, id);
            Assert.Equal("Booked", stuck.GetProperty("status").GetString());
            Assert.Contains("sold out", stuck.GetProperty("releaseProblem").GetString());

            using (var scope = s.F.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.MenuItems.Single(m => m.Id == s.CakeId).IsAvailable = true;
                db.SaveChanges();
            }
            var sent = await As(s.F, "cashier").PostAsync($"/api/advance-orders/{id}/release", Json(new { version = stuck.GetProperty("version").GetInt32() }));
            Assert.True(sent.IsSuccessStatusCode, await sent.Content.ReadAsStringAsync());
            var body = await Read(sent);
            Assert.Equal("Released", body.GetProperty("status").GetString());
            Assert.True(body.GetProperty("releaseProblem").ValueKind == JsonValueKind.Null);
            Assert.True(await InKitchen(s));
            await Message(await As(s.F, "cashier").PostAsync($"/api/advance-orders/{id}/release",
                Json(new { version = body.GetProperty("version").GetInt32() })), HttpStatusCode.Conflict);
        }

        [Fact]
        public async Task AnotherBusiness_NeverSeesIt()
        {
            var s = Build();
            await TurnOn(s);
            var id = (await Booked(s, DateTime.UtcNow.AddDays(1), 100m)).GetProperty("id").GetInt32();
            var other = await As(s.F, "cashier", "2").PostAsync($"/api/advance-orders/{id}/cancel", Json(new { reason = "Not mine", version = 1 }));
            Assert.Equal(HttpStatusCode.NotFound, other.StatusCode);
            var release = await As(s.F, "cashier", "2").PostAsync($"/api/advance-orders/{id}/release", Json(new { version = 1 }));
            Assert.Equal(HttpStatusCode.NotFound, release.StatusCode);
            Assert.Equal("Booked", (await Find(s, id)).GetProperty("status").GetString());
        }
    }
}
