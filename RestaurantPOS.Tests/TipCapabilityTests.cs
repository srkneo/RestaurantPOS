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
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // FIX9: saving a tip needs the tips feature (own list C3 or plan C4). Without it POST /api/bills/{id}/tips answers 403 with the
    // C6 message and saves nothing. Roles are checked first (plain 403); another business never reaches this business's bill.
    public class TipCapabilityTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string TipsOff = "Tips is not in your plan. Ask your provider to switch it on.";
        private const string WithTips = "[\"tables\",\"tips\"]";
        private const string NoTips = "[\"tables\",\"tokens\"]";
        private readonly WebApplicationFactory<Program> _factory;

        public TipCapabilityTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private record Setup(WebApplicationFactory<Program> Factory, int TableId, int TeaId);

        // The test adds its own table and menu item (lesson C7c: startup seeds no menu items).
        private Setup Build(Dictionary<string, string?>? settings = null)
        {
            var dbName = Guid.NewGuid().ToString();
            var f = _factory.WithWebHostBuilder(builder =>
            {
                if (settings != null) builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(settings));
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
            var drinks = new MenuCategory { Name = "Drinks", SortOrder = 1 };
            db.MenuCategories.Add(drinks);
            var table = new RestaurantTable { TableNumber = "F9", QRCodeString = "fix9-f9", SortOrder = 99 };
            db.RestaurantTables.Add(table);
            db.SaveChanges();
            var tea = new MenuItem { Name = "Tea", Price = 20m, Category = "Drinks", CategoryId = drinks.Id, TaxRate = 5m };
            db.MenuItems.Add(tea);
            db.SaveChanges();
            return new Setup(f, table.Id, tea.Id);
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

        private static int TipCount(WebApplicationFactory<Program> f)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return db.Tips.IgnoreQueryFilters().Count();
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
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static async Task<int> BillId(Setup s)
        {
            var cashier = As(s.Factory, "cashier");
            var placed = await Read(await cashier.PostAsync("/api/orders", Json(new
            {
                table = s.TableId, clientOrderId = Guid.NewGuid(), items = new[] { new { menuItemId = s.TeaId, quantity = 2 } }
            })));
            var bill = await cashier.PostAsync($"/api/orders/{placed.GetProperty("orderId").GetInt32()}/bill", Json(new { }));
            Assert.Equal(HttpStatusCode.Created, bill.StatusCode);
            using var doc = JsonDocument.Parse(await bill.Content.ReadAsStringAsync());
            return doc.RootElement.GetProperty("id").GetInt32();
        }

        private static Task<HttpResponseMessage> PostTip(HttpClient client, int billId, decimal amount = 50m) =>
            client.PostAsync($"/api/bills/{billId}/tips", Json(new { method = "Upi", amount, waiterName = "Ravi" }));

        private static async Task AssertTipsOff(HttpResponseMessage response)
        {
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            Assert.Equal(TipsOff, doc.RootElement.GetProperty("message").GetString());
            Assert.Equal("tips", doc.RootElement.GetProperty("capability").GetString());
        }

        private static async Task AssertRoleRefused(HttpResponseMessage response)
        {
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            Assert.True(string.IsNullOrEmpty(await response.Content.ReadAsStringAsync()));
        }

        [Fact]
        public async Task FeatureOn_CashierSavesATip()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, WithTips);
            var billId = await BillId(s);
            Assert.Equal(HttpStatusCode.Created, (await PostTip(As(f, "cashier"), billId)).StatusCode);
            Assert.Equal(1, TipCount(f));
        }

        [Fact]
        public async Task OldBusinessWithoutAList_KeepsTips()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, null);
            var billId = await BillId(s);
            Assert.Equal(HttpStatusCode.Created, (await PostTip(As(f, "cashier"), billId)).StatusCode);
            Assert.Equal(1, TipCount(f));
        }

        [Fact]
        public async Task FeatureOff_EveryTillRoleGetsThePlanMessage_AndNothingIsSaved()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, NoTips);
            var billId = await BillId(s);
            await AssertTipsOff(await PostTip(As(f, "cashier"), billId));
            await AssertTipsOff(await PostTip(As(f, "manager"), billId));
            await AssertTipsOff(await PostTip(As(f, "admin"), billId));
            Assert.Equal(0, TipCount(f));
        }

        [Fact]
        public async Task PlanWithoutTips_GetsThePlanMessage()
        {
            var s = Build(new Dictionary<string, string?> { ["Plans:monthly:Capabilities"] = "tables,tokens" });
            using var f = s.Factory;
            SetTenant(f, 1, null, "monthly");
            var billId = await BillId(s);
            await AssertTipsOff(await PostTip(As(f, "cashier"), billId));
            Assert.Equal(0, TipCount(f));
        }

        [Fact]
        public async Task SwitchedOffLater_RefusedButTheOldTipStays_AndWorksAgainWhenSwitchedOn()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, WithTips);
            var billId = await BillId(s);
            var cashier = As(f, "cashier");
            Assert.Equal(HttpStatusCode.Created, (await PostTip(cashier, billId)).StatusCode);
            SetTenant(f, 1, NoTips);
            await AssertTipsOff(await PostTip(cashier, billId, 30m));
            Assert.Equal(1, TipCount(f));
            SetTenant(f, 1, WithTips);
            Assert.Equal(HttpStatusCode.Created, (await PostTip(cashier, billId, 30m)).StatusCode);
            Assert.Equal(2, TipCount(f));
        }

        [Fact]
        public async Task WrongRole_GetsThePlainRole403First()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, WithTips);
            var billId = await BillId(s);
            await AssertRoleRefused(await PostTip(As(f, "waiter"), billId));
            await AssertRoleRefused(await PostTip(As(f, "kitchen"), billId));
            SetTenant(f, 1, NoTips);
            await AssertRoleRefused(await PostTip(As(f, "waiter"), billId));
            await AssertRoleRefused(await PostTip(As(f, "kitchen"), billId));
            Assert.Equal(0, TipCount(f));
        }

        [Fact]
        public async Task AnotherBusiness_CannotTipThisBusinessesBill()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, WithTips);
            var billId = await BillId(s);
            var withTips = AddTenant(f, "Fix9 other with tips", WithTips);
            var withoutTips = AddTenant(f, "Fix9 other without tips", NoTips);
            Assert.Equal(HttpStatusCode.NotFound, (await PostTip(As(f, "cashier", withTips.ToString()), billId)).StatusCode);
            await AssertTipsOff(await PostTip(As(f, "cashier", withoutTips.ToString()), billId));
            Assert.Equal(0, TipCount(f));
        }

        [Fact]
        public async Task FeatureOn_ZeroAmount_StillRefused()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, WithTips);
            var billId = await BillId(s);
            Assert.Equal(HttpStatusCode.BadRequest, (await PostTip(As(f, "cashier"), billId, 0m)).StatusCode);
            Assert.Equal(0, TipCount(f));
        }
    }
}
