using System;
using System.Collections.Generic;
using System.Globalization;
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
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Loyalty;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // C7b2: points on bills follow the loyalty capability. Without it a paid bill earns nothing and a Points payment is refused
    // with the C6 message before any other rule; void and credit note still reverse the points of older bills.
    public class LoyaltyOnBillsCapabilityTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string Off = "Loyalty is not in your plan. Ask your provider to switch it on.";
        private const string WithLoyalty = "[\"tables\",\"loyalty\"]";
        private const string NoLoyalty = "[\"tables\",\"tokens\"]";
        private const string Phone = "9825012345";
        private readonly WebApplicationFactory<Program> _factory;

        public LoyaltyOnBillsCapabilityTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private (WebApplicationFactory<Program> Factory, int TableId, int ThaliId) Build(Dictionary<string, string?>? config = null)
        {
            var dbName = Guid.NewGuid().ToString();
            var f = _factory.WithWebHostBuilder(builder =>
            {
                if (config != null) builder.ConfigureAppConfiguration((_, c) => c.AddInMemoryCollection(config));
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
            settings.LoyaltyEnabled = true;
            outlet.Settings = settings.ToJson();
            outlet.BusinessDayStartHour = TestBusinessDay.SafeStartHour(outlet.TimeZone, DateTime.UtcNow);
            var category = new MenuCategory { Name = "Thali", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var table = new RestaurantTable { TableNumber = "1", QRCodeString = "t1-1", SortOrder = 1 };
            db.RestaurantTables.Add(table);
            db.SaveChanges();
            var thali = new MenuItem { Name = "Gujarati Thali", Price = 199m, Category = "Thali", CategoryId = category.Id, TaxRate = 5m };
            db.MenuItems.Add(thali);
            db.Customers.Add(new Customer { Name = "Asha", Phone = Phone, ConsentAt = DateTime.UtcNow, Points = 50 });
            db.SaveChanges();
            return (f, table.Id, thali.Id);
        }

        private static void SetTenant(WebApplicationFactory<Program> f, int id, string? capabilities, string? plan = null)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = db.Tenants.IgnoreQueryFilters().Single(t => t.Id == id);
            tenant.Capabilities = capabilities;
            tenant.Plan = plan;
            db.SaveChanges();
        }

        private static int AddTenant(WebApplicationFactory<Program> f, string name, string? capabilities)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = new Tenant { Name = name, IsActive = true, Capabilities = capabilities };
            db.Tenants.Add(tenant);
            db.SaveChanges();
            return tenant.Id;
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

        private static Task<HttpResponseMessage> Pay(HttpClient cashier, JsonElement bill, string method, decimal amount) =>
            cashier.PostAsync($"/api/bills/{bill.GetProperty("id").GetInt32()}/payments",
                Json(new { method, amount, version = bill.GetProperty("version").GetInt32() }));

        private static Customer Guest(WebApplicationFactory<Program> f)
        {
            using var scope = f.Services.CreateScope();
            return scope.ServiceProvider.GetRequiredService<AppDbContext>().Customers.IgnoreQueryFilters().AsNoTracking().Single(c => c.Phone == Phone);
        }

        private static List<LoyaltyKind> Moves(WebApplicationFactory<Program> f)
        {
            using var scope = f.Services.CreateScope();
            return scope.ServiceProvider.GetRequiredService<AppDbContext>().LoyaltyMoves.IgnoreQueryFilters().AsNoTracking()
                .OrderBy(m => m.Id).Select(m => m.Kind).ToList();
        }

        private static int PaymentsOn(WebApplicationFactory<Program> f, JsonElement bill)
        {
            var id = bill.GetProperty("id").GetInt32();
            using var scope = f.Services.CreateScope();
            return scope.ServiceProvider.GetRequiredService<AppDbContext>().Bills.IgnoreQueryFilters().Include(b => b.Payments).AsNoTracking()
                .Single(b => b.Id == id).Payments.Count;
        }

        private static async Task AssertOff(HttpResponseMessage response)
        {
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Equal(Off, (await Read(response)).GetProperty("message").GetString());
        }

        [Fact]
        public async Task On_PointsPayPartOfTheBill_AndThePaidBillEarnsPoints()
        {
            var (f, tableId, thaliId) = Build();
            using var factory = f;
            SetTenant(f, 1, WithLoyalty);
            var cashier = As(f, "cashier");
            var bill = await Bill(cashier, tableId, thaliId, Phone);
            var used = await Pay(cashier, bill, "Points", 20m);
            Assert.Equal(HttpStatusCode.OK, used.StatusCode);
            Assert.Equal(30, Guest(f).Points);
            var cash = await Pay(cashier, await Read(used), "Cash", 378m);
            Assert.Equal(HttpStatusCode.OK, cash.StatusCode);
            Assert.Equal("Paid", (await Read(cash)).GetProperty("status").GetString());
            var guest = Guest(f);
            Assert.Equal(33, guest.Points);   // 378 rupees of money at 100 rupees a point
            Assert.Equal(1, guest.Visits);
            Assert.Equal(new[] { LoyaltyKind.Redeem, LoyaltyKind.Earn }, Moves(f).ToArray());
        }

        [Fact]
        public async Task OldBusinessWithoutAList_StillEarnsPoints()
        {
            var (f, tableId, thaliId) = Build();
            using var factory = f;
            SetTenant(f, 1, null);
            var cashier = As(f, "cashier");
            var bill = await Bill(cashier, tableId, thaliId, Phone);
            Assert.Equal(HttpStatusCode.OK, (await Pay(cashier, bill, "Cash", 398m)).StatusCode);
            Assert.Equal(53, Guest(f).Points);
        }

        [Fact]
        public async Task Off_PaidBillEarnsNoPointsAndNoVisit()
        {
            var (f, tableId, thaliId) = Build();
            using var factory = f;
            SetTenant(f, 1, NoLoyalty);
            var cashier = As(f, "cashier");
            var bill = await Bill(cashier, tableId, thaliId, Phone);
            var cash = await Pay(cashier, bill, "Cash", 398m);
            Assert.Equal(HttpStatusCode.OK, cash.StatusCode);
            Assert.Equal("Paid", (await Read(cash)).GetProperty("status").GetString());
            var guest = Guest(f);
            Assert.Equal(50, guest.Points);
            Assert.Equal(0, guest.Visits);
            Assert.Equal(0m, guest.Spent);
            Assert.Empty(Moves(f));
        }

        [Fact]
        public async Task Off_PointsPaymentIsRefusedWithThePlanMessage_AndNothingIsStored()
        {
            var (f, tableId, thaliId) = Build();
            using var factory = f;
            SetTenant(f, 1, NoLoyalty);
            var cashier = As(f, "cashier");
            var bill = await Bill(cashier, tableId, thaliId, Phone);
            await AssertOff(await Pay(cashier, bill, "Points", 20m));
            await AssertOff(await Pay(cashier, bill, "points", 50m));
            Assert.Equal(50, Guest(f).Points);
            Assert.Equal(0, PaymentsOn(f, bill));
            Assert.Empty(Moves(f));

            // The bill was not touched (same version), so money still pays it.
            var cash = await Pay(cashier, bill, "Cash", 398m);
            Assert.Equal(HttpStatusCode.OK, cash.StatusCode);
            Assert.Equal("Paid", (await Read(cash)).GetProperty("status").GetString());
            Assert.Equal(50, Guest(f).Points);
        }

        [Fact]
        public async Task Off_WrongPointsInput_GetsThePlanMessage_BeforeAnyOtherRule()
        {
            var (f, tableId, thaliId) = Build();
            using var factory = f;
            SetTenant(f, 1, "[]");
            var manager = As(f, "manager");
            var bill = await Bill(manager, tableId, thaliId, Phone);
            await AssertOff(await Pay(manager, bill, "Points", 10.5m));
            await AssertOff(await Pay(manager, bill, "Points", 999m));
            await AssertOff(await Pay(manager, bill, "Points", 0m));
            await AssertOff(await Pay(manager, bill, "Points", -5m));
            Assert.Equal(50, Guest(f).Points);
            Assert.Equal(0, PaymentsOn(f, bill));

            // Other methods keep their own rules.
            var zero = await Pay(manager, bill, "Cash", 0m);
            Assert.Equal(HttpStatusCode.BadRequest, zero.StatusCode);
            Assert.Equal("Enter an amount above 0.", (await Read(zero)).GetProperty("message").GetString());
        }

        [Fact]
        public async Task Off_BillWithoutAGuest_PointsStillGetThePlanMessage()
        {
            var (f, tableId, thaliId) = Build();
            using var factory = f;
            SetTenant(f, 1, NoLoyalty);
            var cashier = As(f, "cashier");
            var bill = await Bill(cashier, tableId, thaliId, null);
            await AssertOff(await Pay(cashier, bill, "Points", 10m));
            Assert.Equal(0, PaymentsOn(f, bill));
        }

        [Fact]
        public async Task PlanWithoutLoyalty_EarnsNothingAndRefusesPoints()
        {
            var (f, tableId, thaliId) = Build(new Dictionary<string, string?> { ["Plans:monthly:Capabilities"] = "tables,stock" });
            using var factory = f;
            SetTenant(f, 1, null, "monthly");
            var cashier = As(f, "cashier");
            var bill = await Bill(cashier, tableId, thaliId, Phone);
            await AssertOff(await Pay(cashier, bill, "Points", 20m));
            Assert.Equal(HttpStatusCode.OK, (await Pay(cashier, bill, "Cash", 398m)).StatusCode);
            Assert.Equal(50, Guest(f).Points);
            Assert.Empty(Moves(f));
        }

        [Fact]
        public async Task PlanWithLoyalty_EarnsPoints()
        {
            var (f, tableId, thaliId) = Build(new Dictionary<string, string?> { ["Plans:yearly:Capabilities"] = "tables,loyalty" });
            using var factory = f;
            SetTenant(f, 1, null, "yearly");
            var cashier = As(f, "cashier");
            var bill = await Bill(cashier, tableId, thaliId, Phone);
            Assert.Equal(HttpStatusCode.OK, (await Pay(cashier, bill, "Cash", 398m)).StatusCode);
            Assert.Equal(53, Guest(f).Points);
        }

        [Fact]
        public async Task Void_AfterSwitchOff_StillGivesSpentPointsBack()
        {
            var (f, tableId, thaliId) = Build();
            using var factory = f;
            SetTenant(f, 1, WithLoyalty);
            var cashier = As(f, "cashier");
            var bill = await Bill(cashier, tableId, thaliId, Phone);
            var used = await Pay(cashier, bill, "Points", 20m);
            Assert.Equal(HttpStatusCode.OK, used.StatusCode);
            Assert.Equal(30, Guest(f).Points);

            SetTenant(f, 1, NoLoyalty);
            var after = await Read(used);
            var voided = await As(f, "manager").PostAsync($"/api/bills/{after.GetProperty("id").GetInt32()}/void",
                Json(new { reason = "Wrong table", version = after.GetProperty("version").GetInt32() }));
            Assert.Equal(HttpStatusCode.OK, voided.StatusCode);
            Assert.Equal(50, Guest(f).Points);
            Assert.Equal(new[] { LoyaltyKind.Redeem, LoyaltyKind.Reverse }, Moves(f).ToArray());
        }

        [Fact]
        public async Task CreditNote_AfterSwitchOff_StillReversesTheOldPoints()
        {
            var (f, tableId, thaliId) = Build();
            using var factory = f;
            SetTenant(f, 1, WithLoyalty);
            var cashier = As(f, "cashier");
            var bill = await Bill(cashier, tableId, thaliId, Phone);
            var used = await Pay(cashier, bill, "Points", 20m);
            Assert.Equal(HttpStatusCode.OK, used.StatusCode);
            var cash = await Pay(cashier, await Read(used), "Cash", 378m);
            Assert.Equal(HttpStatusCode.OK, cash.StatusCode);
            var paid = await Read(cash);
            Assert.Equal(33, Guest(f).Points);

            SetTenant(f, 1, "[\"tables\",\"tokens\",\"credit-notes\"]");   // QA2b: loyalty off, credit notes still on
            var billId = paid.GetProperty("id").GetInt32();
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var stored = db.Bills.IgnoreQueryFilters().Single(b => b.Id == billId);
                stored.BusinessDate = stored.BusinessDate.AddDays(-1);
                db.SaveChanges();
            }
            var note = await As(f, "manager").PostAsync($"/api/bills/{billId}/credit-note",
                Json(new { reason = "Food was cold", refundMethod = "upi", version = paid.GetProperty("version").GetInt32() }));
            Assert.True(note.IsSuccessStatusCode, await note.Content.ReadAsStringAsync());
            Assert.Equal(50, Guest(f).Points);   // -20 spent and +3 earned are both reversed
            Assert.Equal(new[] { LoyaltyKind.Redeem, LoyaltyKind.Earn, LoyaltyKind.Reverse }, Moves(f).ToArray());
        }

        [Fact]
        public async Task AnotherBusinessSwitchedOff_DoesNotChangeThisOne()
        {
            var (f, tableId, thaliId) = Build();
            using var factory = f;
            SetTenant(f, 1, WithLoyalty);
            var other = AddTenant(f, "Night Kitchen", NoLoyalty);
            Assert.True(other > 1, other.ToString(CultureInfo.InvariantCulture));
            var cashier = As(f, "cashier");
            var bill = await Bill(cashier, tableId, thaliId, Phone);
            var used = await Pay(cashier, bill, "Points", 50m);
            Assert.Equal(HttpStatusCode.OK, used.StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await Pay(cashier, await Read(used), "Cash", 348m)).StatusCode);
            Assert.Equal(3, Guest(f).Points);
        }
    }
}
