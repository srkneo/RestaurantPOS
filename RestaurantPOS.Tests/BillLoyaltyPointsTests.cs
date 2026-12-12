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
using POSSystem.Loyalty;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // BILL1a3: a paid bill of a loyalty guest keeps the points it earned and the guest's balance after it, so the printed
    // bill (and a reprint) shows "Points earned: N, balance: M". No guest, not a loyalty guest or loyalty off: no points.
    public class BillLoyaltyPointsTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public BillLoyaltyPointsTests(WebApplicationFactory<Program> factory) => _factory = factory;

        // Restaurant 1 (No GST), loyalty on or off at 100 rupees a point, a table, Gujarati Thali 199 and guest Asha with 50 points.
        private (WebApplicationFactory<Program> Factory, int TableId, int ThaliId) Build(bool loyaltyOn = true)
        {
            var dbName = Guid.NewGuid().ToString();
            var f = _factory.WithWebHostBuilder(builder =>
            {
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                    services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                    services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
                });
            });
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var outlet = db.Outlets.Single(o => o.Id == 1);
            var settings = outlet.GetSettings();
            settings.TaxMode = TaxMode.None;
            settings.LoyaltyEnabled = loyaltyOn;
            settings.LoyaltyRupeesPerPoint = 100m;
            settings.LoyaltyPointValue = 1m;
            outlet.Settings = settings.ToJson();
            outlet.BusinessDayStartHour = TestBusinessDay.SafeStartHour(outlet.TimeZone, DateTime.UtcNow);
            var category = new MenuCategory { Name = "Thali", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var table = new RestaurantTable { TableNumber = "1", QRCodeString = "t1-1", SortOrder = 1 };
            db.RestaurantTables.Add(table);
            db.SaveChanges();
            var thali = new MenuItem { Name = "Gujarati Thali", Price = 199m, Category = "Thali", CategoryId = category.Id, TaxRate = 5m };
            db.MenuItems.Add(thali);
            db.Customers.Add(new Customer { Name = "Asha", Phone = "9825012345", ConsentAt = DateTime.UtcNow, Points = 50 });
            db.SaveChanges();
            return (f, table.Id, thali.Id);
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

        // Two thalis (398) for the table, billed but not paid.
        private static async Task<JsonElement> Bill(HttpClient cashier, int tableId, int thaliId, string? phone)
        {
            var placed = await cashier.PostAsync("/api/orders", Json(new
            {
                table = tableId, clientOrderId = Guid.NewGuid(), customerPhone = phone, items = new[] { new { menuItemId = thaliId, quantity = 2 } }
            }));
            Assert.Equal(HttpStatusCode.OK, placed.StatusCode);
            var orderId = (await Read(placed)).GetProperty("orderId").GetInt32();
            var made = await cashier.PostAsync($"/api/orders/{orderId}/bill", Json(new { }));
            Assert.Equal(HttpStatusCode.Created, made.StatusCode);
            return await Read(made);
        }

        private static async Task<JsonElement> Pay(HttpClient cashier, JsonElement bill, string method, decimal amount)
        {
            var response = await cashier.PostAsync($"/api/bills/{bill.GetProperty("id").GetInt32()}/payments",
                Json(new { method, amount, version = bill.GetProperty("version").GetInt32() }));
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            return await Read(response);
        }

        private static int? Number(JsonElement bill, string property) =>
            bill.GetProperty(property).ValueKind == JsonValueKind.Null ? null : bill.GetProperty(property).GetInt32();

        private static int PointsOf(WebApplicationFactory<Program> f)
        {
            using var scope = f.Services.CreateScope();
            return scope.ServiceProvider.GetRequiredService<AppDbContext>().Customers.Single().Points;
        }

        [Fact]
        public async Task PaidBill_OfALoyaltyGuest_KeepsThePointsEarnedAndTheBalance()
        {
            var (f, tableId, thaliId) = Build();
            using var factory = f;
            var cashier = As(f, "cashier");
            var bill = await Bill(cashier, tableId, thaliId, "+91 98250 12345");
            Assert.Null(Number(bill, "pointsEarned"));
            Assert.Null(Number(bill, "pointsBalance"));

            var paid = await Pay(cashier, bill, "Cash", 398m);

            Assert.Equal("Paid", paid.GetProperty("status").GetString());
            Assert.Equal(3, Number(paid, "pointsEarned"));     // 398 rupees at 100 rupees a point
            Assert.Equal(53, Number(paid, "pointsBalance"));
            Assert.Equal(53, PointsOf(f));
            var again = await Read(await cashier.GetAsync($"/api/bills/{bill.GetProperty("id").GetInt32()}"));
            Assert.Equal(3, Number(again, "pointsEarned"));
            Assert.Equal(53, Number(again, "pointsBalance"));
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var saved = await db.Bills.AsNoTracking().SingleAsync(b => b.Id == bill.GetProperty("id").GetInt32());
            Assert.Equal(3, saved.PointsEarned);
            Assert.Equal(53, saved.PointsBalance);
        }

        [Fact]
        public async Task Reprint_AfterTheGuestEarnsMore_StillShowsTheBalanceOfThatBill()
        {
            var (f, tableId, thaliId) = Build();
            using var factory = f;
            var cashier = As(f, "cashier");
            var first = await Bill(cashier, tableId, thaliId, "9825012345");
            await Pay(cashier, first, "Cash", 398m);
            var second = await Bill(cashier, tableId, thaliId, "09825012345");
            var paidSecond = await Pay(cashier, second, "Cash", 398m);
            Assert.Equal(56, Number(paidSecond, "pointsBalance"));

            var reprint = await Read(await cashier.GetAsync($"/api/bills/{first.GetProperty("id").GetInt32()}"));

            Assert.Equal(3, Number(reprint, "pointsEarned"));
            Assert.Equal(53, Number(reprint, "pointsBalance"));
        }

        [Fact]
        public async Task PartPaidWithPoints_EarnsOnlyOnTheMoney_AndTheBalanceIsAfterBoth()
        {
            var (f, tableId, thaliId) = Build();
            using var factory = f;
            var cashier = As(f, "cashier");
            var bill = await Bill(cashier, tableId, thaliId, "+91 98250 12345");

            bill = await Pay(cashier, bill, "Points", 50m);
            Assert.Null(Number(bill, "pointsBalance"));   // not paid yet: nothing to print
            var paid = await Pay(cashier, bill, "Cash", 348m);

            Assert.Equal(3, Number(paid, "pointsEarned"));
            Assert.Equal(3, Number(paid, "pointsBalance"));
            Assert.Equal(3, PointsOf(f));
        }

        [Fact]
        public async Task NoGuestPhone_OrNotALoyaltyGuest_GetsNoPointsOnTheBill()
        {
            var (f, tableId, thaliId) = Build();
            using var factory = f;
            var cashier = As(f, "cashier");

            var noPhone = await Pay(cashier, await Bill(cashier, tableId, thaliId, null), "Cash", 398m);
            Assert.Equal("Paid", noPhone.GetProperty("status").GetString());
            Assert.Null(Number(noPhone, "pointsEarned"));
            Assert.Null(Number(noPhone, "pointsBalance"));

            var stranger = await Pay(cashier, await Bill(cashier, tableId, thaliId, "+91 90000 00001"), "Cash", 398m);
            Assert.Null(Number(stranger, "pointsEarned"));
            Assert.Null(Number(stranger, "pointsBalance"));
            Assert.Equal(50, PointsOf(f));
        }

        [Fact]
        public async Task LoyaltyTurnedOff_PrintsNoPoints_AndTheGuestKeepsTheirPoints()
        {
            var (f, tableId, thaliId) = Build(loyaltyOn: false);
            using var factory = f;
            var cashier = As(f, "cashier");

            var paid = await Pay(cashier, await Bill(cashier, tableId, thaliId, "+91 98250 12345"), "Cash", 398m);

            Assert.Null(Number(paid, "pointsEarned"));
            Assert.Null(Number(paid, "pointsBalance"));
            Assert.Equal(50, PointsOf(f));
        }

        [Fact]
        public async Task AnotherBusiness_CannotReadTheBillOrItsPoints()
        {
            var (f, tableId, thaliId) = Build();
            using var factory = f;
            var cashier = As(f, "cashier");
            var paid = await Pay(cashier, await Bill(cashier, tableId, thaliId, "+91 98250 12345"), "Cash", 398m);

            var other = await As(f, "manager", "2").GetAsync($"/api/bills/{paid.GetProperty("id").GetInt32()}");

            Assert.Equal(HttpStatusCode.NotFound, other.StatusCode);
            Assert.DoesNotContain("pointsBalance", await other.Content.ReadAsStringAsync());
        }
    }
}
