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
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // C7d: the table endpoints (/api/tables, clear, move an order, /api/admin/tables) answer 403 with the C6 message when the
    // caller's business does not have tables (own list C3 or plan C4). Takeaway and counter orders keep working.
    public class TableCapabilityTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string TablesOff = "Tables is not in your plan. Ask your provider to switch it on.";
        private readonly WebApplicationFactory<Program> _factory;

        public TableCapabilityTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private record Setup(WebApplicationFactory<Program> Factory, int T1, int T2, int Thali);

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
            // The test database has no menu items (lesson C7c) but Program.cs seeds tables 1-10 at startup (lesson C7d):
            // remove those so the test works with its own two tables only.
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.RestaurantTables.RemoveRange(db.RestaurantTables.IgnoreQueryFilters().ToList());
            db.SaveChanges();
            var category = new MenuCategory { Name = "Thali", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var t1 = new RestaurantTable { TableNumber = "1", QRCodeString = "cap-t1", SortOrder = 1 };
            var t2 = new RestaurantTable { TableNumber = "2", QRCodeString = "cap-t2", SortOrder = 2 };
            db.RestaurantTables.AddRange(t1, t2);
            db.SaveChanges();
            var thali = new MenuItem { Name = "Gujarati Thali", Price = 199m, Category = "Thali", CategoryId = category.Id };
            db.MenuItems.Add(thali);
            db.SaveChanges();
            return new Setup(f, t1.Id, t2.Id, thali.Id);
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

        private static List<RestaurantTable> Tables(WebApplicationFactory<Program> f)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return db.RestaurantTables.IgnoreQueryFilters().AsNoTracking().OrderBy(t => t.Id).ToList();
        }

        private static int? TableOf(WebApplicationFactory<Program> f, int orderId)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return db.KitchenOrders.IgnoreQueryFilters().AsNoTracking().Single(o => o.Id == orderId).TableId;
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<(int Id, int Version)> Place(HttpClient client, int? table, int itemId)
        {
            var res = await client.PostAsync("/api/orders", Json(new
            {
                orderType = table == null ? "Takeaway" : "DineIn", table, customerName = table == null ? "Ravi" : null,
                clientOrderId = Guid.NewGuid(), items = new[] { new { menuItemId = itemId, quantity = 1 } }
            }));
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync());
            return (doc.RootElement.GetProperty("orderId").GetInt32(), doc.RootElement.GetProperty("version").GetInt32());
        }

        private static async Task AssertTablesOff(HttpResponseMessage response)
        {
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            Assert.Equal(TablesOff, doc.RootElement.GetProperty("message").GetString());
            Assert.Equal("tables", doc.RootElement.GetProperty("capability").GetString());
        }

        private static async Task<int> Count(HttpResponseMessage response)
        {
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.GetArrayLength();
        }

        [Fact]
        public async Task FeatureOn_TablesWork()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, TenantCapabilities.ForType(OutletTypes.Restaurant));
            foreach (var role in new[] { "cashier", "waiter", "manager", "admin" })
                Assert.Equal(2, await Count(await As(f, role).GetAsync("/api/tables")));
            Assert.Equal(2, await Count(await As(f, "manager").GetAsync("/api/admin/tables")));
            Assert.Equal(HttpStatusCode.Created, (await As(f, "admin").PostAsync("/api/admin/tables", Json(new { tableNumber = "3", isActive = true, sortOrder = 3 }))).StatusCode);
            var order = await Place(As(f, "waiter"), s.T1, s.Thali);
            Assert.Equal(HttpStatusCode.OK, (await As(f, "cashier").PostAsync($"/api/orders/{order.Id}/move", Json(new { tableId = s.T2, version = order.Version }))).StatusCode);
            Assert.Equal(s.T2, TableOf(f, order.Id));
            Assert.Equal(3, Tables(f).Count);
        }

        [Fact]
        public async Task OldBusinessWithoutAList_KeepsTables()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, null);
            Assert.Equal(2, await Count(await As(f, "cashier").GetAsync("/api/tables")));
            Assert.Equal(HttpStatusCode.Created, (await As(f, "manager").PostAsync("/api/admin/tables", Json(new { tableNumber = "Terrace", isActive = true, sortOrder = 3 }))).StatusCode);
        }

        [Fact]
        public async Task TablesOff_EveryTableEndpoint_Gets403WithTheMessage_AndNothingChanges()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, null);
            var order = await Place(As(f, "cashier"), s.T1, s.Thali);
            SetTenant(f, 1, "[]");
            foreach (var role in new[] { "cashier", "waiter", "manager", "admin" })
            {
                await AssertTablesOff(await As(f, role).GetAsync("/api/tables"));
                await AssertTablesOff(await As(f, role).PostAsync($"/api/orders/{order.Id}/move", Json(new { tableId = s.T2, version = order.Version })));
            }
            foreach (var role in new[] { "manager", "admin" })
            {
                var client = As(f, role);
                await AssertTablesOff(await client.GetAsync("/api/admin/tables"));
                await AssertTablesOff(await client.PostAsync("/api/admin/tables", Json(new { tableNumber = "9", isActive = true, sortOrder = 9 })));
                await AssertTablesOff(await client.PutAsync($"/api/admin/tables/{s.T1}", Json(new { tableNumber = "Changed", isActive = false, sortOrder = 1 })));
                await AssertTablesOff(await client.DeleteAsync($"/api/admin/tables/{s.T2}"));
            }
            await AssertTablesOff(await As(f, "cashier").PostAsync($"/api/tables/{s.T1}/clear", Json(new { })));
            var tables = Tables(f);
            Assert.Equal(new[] { "1", "2" }, tables.Select(t => t.TableNumber).ToArray());
            Assert.True(tables[0].IsActive);
            Assert.Equal(s.T1, TableOf(f, order.Id));
        }

        [Fact]
        public async Task TablesOff_TakeawayOrdersStillWork()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, "[]");
            var order = await Place(As(f, "cashier"), null, s.Thali);
            Assert.Null(TableOf(f, order.Id));
            Assert.Equal(1, await Count(await As(f, "cashier").GetAsync("/api/orders")));
        }

        [Fact]
        public async Task FeatureOff_WrongInput_StillGets403_Not400Or404()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, "[]");
            var admin = As(f, "admin");
            await AssertTablesOff(await admin.PostAsync("/api/admin/tables", Json(new { })));
            await AssertTablesOff(await admin.PostAsync("/api/admin/tables", Json(new { tableNumber = new string('x', 500), sortOrder = -5 })));
            await AssertTablesOff(await admin.PostAsync("/api/admin/tables", Json(new { tableNumber = "1", isActive = true, sortOrder = 1 })));
            await AssertTablesOff(await admin.PutAsync("/api/admin/tables/999999", Json(new { tableNumber = "" })));
            await AssertTablesOff(await admin.DeleteAsync("/api/admin/tables/999999"));
            await AssertTablesOff(await admin.PostAsync("/api/orders/999999/move", Json(new { tableId = 999999, version = -1 })));
            await AssertTablesOff(await admin.PostAsync("/api/tables/999999/clear", Json(new { })));
            Assert.Equal(2, Tables(f).Count);
        }

        [Fact]
        public async Task WrongRole_StillGetsThePlainRole403_WhetherOnOrOff()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, null);
            var order = await Place(As(f, "cashier"), s.T1, s.Thali);
            foreach (var capabilities in new[] { TenantCapabilities.ForType(OutletTypes.Restaurant), "[]" })
            {
                SetTenant(f, 1, capabilities);
                var cashier = await As(f, "cashier").GetAsync("/api/admin/tables");
                Assert.Equal(HttpStatusCode.Forbidden, cashier.StatusCode);
                Assert.DoesNotContain("not in your plan", await cashier.Content.ReadAsStringAsync());
                var waiter = await As(f, "waiter").PostAsync("/api/admin/tables", Json(new { tableNumber = "9", isActive = true, sortOrder = 9 }));
                Assert.Equal(HttpStatusCode.Forbidden, waiter.StatusCode);
                Assert.DoesNotContain("not in your plan", await waiter.Content.ReadAsStringAsync());
                var kitchen = await As(f, "kitchen").PostAsync($"/api/orders/{order.Id}/move", Json(new { tableId = s.T2, version = order.Version }));
                Assert.Equal(HttpStatusCode.Forbidden, kitchen.StatusCode);
                Assert.DoesNotContain("not in your plan", await kitchen.Content.ReadAsStringAsync());
            }
            Assert.Equal(2, Tables(f).Count);
            Assert.Equal(s.T1, TableOf(f, order.Id));
        }

        [Fact]
        public async Task AnotherBusinessSwitchedOff_DoesNotChangeThisOne()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, null);
            var other = AddTenant(f, "Night Kitchen", "[]").ToString(CultureInfo.InvariantCulture);
            await AssertTablesOff(await As(f, "admin", other).GetAsync("/api/tables"));
            await AssertTablesOff(await As(f, "admin", other).GetAsync("/api/admin/tables"));
            await AssertTablesOff(await As(f, "admin", other).PostAsync("/api/admin/tables", Json(new { tableNumber = "7", isActive = true, sortOrder = 7 })));
            await AssertTablesOff(await As(f, "admin", other).PutAsync($"/api/admin/tables/{s.T1}", Json(new { tableNumber = "Stolen", isActive = true, sortOrder = 1 })));
            Assert.Equal(new[] { "1", "2" }, Tables(f).Select(t => t.TableNumber).ToArray());
            Assert.Equal(2, await Count(await As(f, "cashier").GetAsync("/api/tables")));
        }

        [Fact]
        public async Task PlanWithoutTables_AndAPlanWithTables()
        {
            var s = Build(new Dictionary<string, string?>
            {
                ["Plans:monthly:Capabilities"] = "stock,loyalty",
                ["Plans:yearly:Capabilities"] = "tables,reservations"
            });
            using var f = s.Factory;
            SetTenant(f, 1, null, "monthly");
            await AssertTablesOff(await As(f, "cashier").GetAsync("/api/tables"));
            await AssertTablesOff(await As(f, "admin").GetAsync("/api/admin/tables"));
            SetTenant(f, 1, null, "yearly");
            Assert.Equal(2, await Count(await As(f, "cashier").GetAsync("/api/tables")));
            Assert.Equal(2, await Count(await As(f, "admin").GetAsync("/api/admin/tables")));
        }

        [Fact]
        public async Task SwitchedBackOn_TheTablesAndTheOrderAreStillThere()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, null);
            var order = await Place(As(f, "cashier"), s.T1, s.Thali);
            SetTenant(f, 1, "[]");
            await AssertTablesOff(await As(f, "admin").GetAsync("/api/admin/tables"));
            SetTenant(f, 1, TenantCapabilities.ForType(OutletTypes.Restaurant));
            var list = await As(f, "admin").GetAsync("/api/admin/tables");
            Assert.Equal(HttpStatusCode.OK, list.StatusCode);
            using var doc = JsonDocument.Parse(await list.Content.ReadAsStringAsync());
            Assert.Equal(new[] { "1", "2" }, doc.RootElement.EnumerateArray().Select(e => e.GetProperty("tableNumber").GetString()).ToArray());
            Assert.Equal(HttpStatusCode.OK, (await As(f, "cashier").PostAsync($"/api/orders/{order.Id}/move", Json(new { tableId = s.T2, version = order.Version }))).StatusCode);
            Assert.Equal(s.T2, TableOf(f, order.Id));
        }
    }
}
