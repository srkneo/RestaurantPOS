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
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // C7e: the owner's QR endpoints answer 403 with the C6 message when the business has no QR ordering (own list C3 or plan C4);
    // guests of such a business see the menu without ordering, and ordering or calling answers the qr-off 403.
    public class QrCapabilityTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string QrOff = "QR ordering is not in your plan. Ask your provider to switch it on.";
        private const string GuestOff = "Ordering by QR is off here. Please call the staff.";
        private const string WithQr = "[\"tables\",\"qr-ordering\"]";
        private const string NoQr = "[\"tables\",\"tokens\"]";
        private const string Token = "c7e-guest-token-0000000001";
        private readonly WebApplicationFactory<Program> _factory;

        public QrCapabilityTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private record Setup(WebApplicationFactory<Program> Factory, int TableId, int TeaId);

        // The test database has tenants, users and 10 seeded tables but no menu items (lessons C7c, C7d): the test adds its own
        // table with a known QR token and one menu item. QR ordering is switched on by the owner in every setup.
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
            var outlet = db.Outlets.Single(o => o.Id == 1);
            var outletSettings = outlet.GetSettings();
            outletSettings.TaxMode = TaxMode.None;
            outletSettings.QrOrderingEnabled = true;
            outlet.Settings = outletSettings.ToJson();
            var category = new MenuCategory { Name = "Drinks", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var table = new RestaurantTable { TableNumber = "Q7", QRCodeString = "c7e-q7", SortOrder = 100, IsActive = true, OrderToken = Token };
            db.RestaurantTables.Add(table);
            db.SaveChanges();
            var tea = new MenuItem { Name = "Masala Tea", Price = 20m, Category = "Drinks", CategoryId = category.Id };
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

        private static int OrderCount(WebApplicationFactory<Program> f)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return db.KitchenOrders.IgnoreQueryFilters().Count();
        }

        private static string? TokenOfTable(WebApplicationFactory<Program> f, int tableId)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return db.RestaurantTables.IgnoreQueryFilters().AsNoTracking().Single(t => t.Id == tableId).OrderToken;
        }

        private static bool QrSwitchOn(WebApplicationFactory<Program> f)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return db.Outlets.IgnoreQueryFilters().AsNoTracking().Single(o => o.Id == 1).GetSettings().QrOrderingEnabled;
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static Task<HttpResponseMessage> GuestOrder(Setup s, string token = Token) =>
            s.Factory.CreateClient().PostAsync($"/api/qr/{token}/order",
                Json(new { items = new[] { new { menuItemId = s.TeaId, quantity = 1 } }, clientOrderId = Guid.NewGuid() }));

        private static Task<HttpResponseMessage> GuestCall(Setup s) =>
            s.Factory.CreateClient().PostAsync($"/api/qr/{Token}/call", Json(new { kind = "waiter" }));

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static async Task AssertQrOff(HttpResponseMessage response)
        {
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            Assert.Equal(QrOff, doc.RootElement.GetProperty("message").GetString());
            Assert.Equal("qr-ordering", doc.RootElement.GetProperty("capability").GetString());
        }

        private static async Task AssertGuestOff(HttpResponseMessage response)
        {
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            Assert.Equal(GuestOff, doc.RootElement.GetProperty("message").GetString());
            Assert.Equal("qr-off", doc.RootElement.GetProperty("code").GetString());
        }

        private static async Task AssertRoleRefused(HttpResponseMessage response)
        {
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            Assert.True(string.IsNullOrEmpty(await response.Content.ReadAsStringAsync()));
        }

        [Fact]
        public async Task FeatureOn_GuestOrdersAndOwnerPrintsTheQrCodes()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, WithQr);
            var menu = await Read(await f.CreateClient().GetAsync($"/api/qr/{Token}"));
            Assert.True(menu.GetProperty("ordering").GetBoolean());
            Assert.Equal(HttpStatusCode.OK, (await GuestOrder(s)).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await GuestCall(s)).StatusCode);
            Assert.Equal(1, OrderCount(f));

            var codes = await Read(await As(f, "admin").GetAsync("/api/admin/tables/qr"));
            Assert.Contains(codes.EnumerateArray(), t => t.GetProperty("token").GetString() == Token);
            Assert.Equal(HttpStatusCode.OK, (await As(f, "manager").GetAsync($"/api/admin/tables/{s.TableId}/qr.svg?origin=https://pos.example.com")).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").PutAsync("/api/admin/tables/qr-setting", Json(new { enabled = true }))).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await As(f, "manager").PostAsync($"/api/admin/tables/{s.TableId}/qr", Json(new { }))).StatusCode);
            Assert.NotEqual(Token, TokenOfTable(f, s.TableId));
        }

        [Fact]
        public async Task OldBusinessWithoutAList_KeepsQrOrdering()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, null);
            Assert.Equal(HttpStatusCode.OK, (await GuestOrder(s)).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").GetAsync("/api/admin/tables/qr")).StatusCode);
        }

        [Fact]
        public async Task FeatureOff_OwnerQrEndpointsAnswerThePlanMessage_AndNothingChanges()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, NoQr);
            await AssertQrOff(await As(f, "admin").GetAsync("/api/admin/tables/qr"));
            await AssertQrOff(await As(f, "manager").PostAsync($"/api/admin/tables/{s.TableId}/qr", Json(new { })));
            Assert.Equal(Token, TokenOfTable(f, s.TableId));
            await AssertQrOff(await As(f, "admin").GetAsync($"/api/admin/tables/{s.TableId}/qr.svg?origin=https://pos.example.com"));
            await AssertQrOff(await As(f, "admin").PutAsync("/api/admin/tables/qr-setting", Json(new { enabled = false })));
            Assert.True(QrSwitchOn(f));
            // Reading the switch stays allowed (the Setup page reads it); C9c removes the owner switch.
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").GetAsync("/api/admin/tables/qr-setting")).StatusCode);
        }

        [Fact]
        public async Task FeatureOff_GuestSeesTheMenuButCannotOrderOrCall()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, NoQr);
            var menu = await Read(await f.CreateClient().GetAsync($"/api/qr/{Token}"));
            Assert.False(menu.GetProperty("ordering").GetBoolean());
            Assert.Contains(menu.GetProperty("items").EnumerateArray(), i => i.GetProperty("name").GetString() == "Masala Tea");
            await AssertGuestOff(await GuestOrder(s));
            await AssertGuestOff(await GuestCall(s));
            Assert.Equal(0, OrderCount(f));
        }

        [Fact]
        public async Task TablesOff_AlsoSwitchesQrOrderingOff()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, "[\"qr-ordering\",\"feedback\"]");
            await AssertQrOff(await As(f, "admin").GetAsync("/api/admin/tables/qr"));
            await AssertGuestOff(await GuestOrder(s));
            Assert.Equal(0, OrderCount(f));
        }

        [Fact]
        public async Task PlanWithoutQrOrdering_RefusesGuestsAndOwner()
        {
            var s = Build(new Dictionary<string, string?> { ["Plans:monthly:Capabilities"] = "tables,tokens" });
            using var f = s.Factory;
            SetTenant(f, 1, null, "monthly");
            await AssertGuestOff(await GuestOrder(s));
            await AssertQrOff(await As(f, "admin").GetAsync("/api/admin/tables/qr"));
            Assert.Equal(0, OrderCount(f));
        }

        [Fact]
        public async Task PlanWithQrOrdering_TakesGuestOrders()
        {
            var s = Build(new Dictionary<string, string?> { ["Plans:yearly:Capabilities"] = "tables,qr-ordering" });
            using var f = s.Factory;
            SetTenant(f, 1, null, "yearly");
            Assert.Equal(HttpStatusCode.OK, (await GuestOrder(s)).StatusCode);
            Assert.Equal(1, OrderCount(f));
        }

        [Fact]
        public async Task WrongRole_GetsThePlainRole403First()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, NoQr);
            await AssertRoleRefused(await As(f, "cashier").GetAsync("/api/admin/tables/qr"));
            await AssertRoleRefused(await As(f, "waiter").PutAsync("/api/admin/tables/qr-setting", Json(new { enabled = false })));
            await AssertRoleRefused(await As(f, "kitchen").PostAsync($"/api/admin/tables/{s.TableId}/qr", Json(new { })));
            SetTenant(f, 1, WithQr);
            await AssertRoleRefused(await As(f, "cashier").GetAsync("/api/admin/tables/qr"));
            Assert.Equal(Token, TokenOfTable(f, s.TableId));
        }

        [Fact]
        public async Task AnotherBusinessWithoutQr_DoesNotChangeThisOne()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, WithQr);
            var other = AddTenant(f, "Dairy two", NoQr);
            await AssertQrOff(await As(f, "admin", other.ToString()).GetAsync("/api/admin/tables/qr"));
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").GetAsync("/api/admin/tables/qr")).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await GuestOrder(s)).StatusCode);
        }

        [Fact]
        public async Task OwnerSwitchOff_StillRefusesOrdersWithTheFeatureOn()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, WithQr);
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").PutAsync("/api/admin/tables/qr-setting", Json(new { enabled = false }))).StatusCode);
            Assert.False((await Read(await f.CreateClient().GetAsync($"/api/qr/{Token}"))).GetProperty("ordering").GetBoolean());
            await AssertGuestOff(await GuestOrder(s));
            // Calling a waiter does not depend on the owner switch, only on the feature.
            Assert.Equal(HttpStatusCode.OK, (await GuestCall(s)).StatusCode);
        }

        [Fact]
        public async Task UnknownToken_StaysNotFound_WithTheFeatureOnOrOff()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, NoQr);
            Assert.Equal(HttpStatusCode.NotFound, (await f.CreateClient().GetAsync("/api/qr/no-such-token")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await GuestOrder(s, "no-such-token")).StatusCode);
            SetTenant(f, 1, WithQr);
            Assert.Equal(HttpStatusCode.NotFound, (await GuestOrder(s, "no-such-token")).StatusCode);
        }
    }
}
