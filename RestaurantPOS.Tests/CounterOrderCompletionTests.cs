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
using POSSystem.Inventory;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // FIX10: simple counter businesses without kitchen screen and tokens complete paid orders at once and take stock once.
    public class CounterOrderCompletionTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public CounterOrderCompletionTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private record Setup(WebApplicationFactory<Program> Factory, int TenantId, int OutletId, int MenuItemId, int StockItemId);

        private WebApplicationFactory<Program> BuildFactory()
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

        private static Setup SeedBusiness(WebApplicationFactory<Program> f, string outletType, string? customCapabilities = null, bool? kitchenScreenSetting = null)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = new Tenant
            {
                Name = $"Fix10 {outletType}",
                IsActive = true,
                OutletType = customCapabilities == null ? outletType : OutletTypes.Custom,
                Capabilities = customCapabilities ?? TenantCapabilities.ForType(outletType),
            };
            db.Tenants.Add(tenant);
            db.SaveChanges();

            var settings = OutletTypes.ApplyPreset(outletType, OutletSettings.Parse("{}"));
            settings.TaxMode = TaxMode.None;
            if (kitchenScreenSetting.HasValue) settings.KitchenScreenEnabled = kitchenScreenSetting.Value;
            var outlet = new Outlet { TenantId = tenant.Id, Name = "Main", Settings = settings.ToJson() };
            db.Outlets.Add(outlet);
            db.SaveChanges();

            db.CurrentTenantId = tenant.Id;
            db.CurrentOutletId = outlet.Id;

            var category = new MenuCategory { Name = "Dairy", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var stock = new StockItem { Name = "Paneer", Unit = "kg", Quantity = 10m };
            db.StockItems.Add(stock);
            db.SaveChanges();

            var item = new MenuItem { Name = "Paneer", Price = 400m, Category = "Dairy", CategoryId = category.Id, SellUnit = "kg" };
            db.MenuItems.Add(item);
            db.SaveChanges();

            db.StockLinks.Add(new StockLink { MenuItemId = item.Id, StockItemId = stock.Id });
            db.SaveChanges();

            return new Setup(f, tenant.Id, outlet.Id, item.Id, stock.Id);
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, int tenantId, int outletId)
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenantId.ToString());
            client.DefaultRequestHeaders.Add("X-Test-Outlet", outletId.ToString());
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static async Task<(int OrderId, int BillId, decimal Total)> PlaceAndBill(HttpClient cashier, int menuItemId, decimal measure = 0.25m)
        {
            var orderRes = await cashier.PostAsync("/api/orders", Json(new
            {
                orderType = "Takeaway",
                clientOrderId = Guid.NewGuid(),
                items = new[] { new { menuItemId, quantity = 1, measure } },
            }));
            Assert.Equal(HttpStatusCode.OK, orderRes.StatusCode);
            var orderId = (await Read(orderRes)).GetProperty("orderId").GetInt32();

            var billRes = await cashier.PostAsync($"/api/orders/{orderId}/bill", Json(new { }));
            Assert.Equal(HttpStatusCode.Created, billRes.StatusCode);
            var bill = await Read(billRes);
            return (orderId, bill.GetProperty("id").GetInt32(), bill.GetProperty("total").GetDecimal());
        }

        private static decimal StockQty(WebApplicationFactory<Program> f, int stockId)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return db.StockItems.IgnoreQueryFilters().Single(s => s.Id == stockId).Quantity;
        }

        [Fact]
        public async Task CounterBusiness_FullPaymentCompletesOrderAndTakesStockOnce_PartPaymentDoesNot()
        {
            using var f = BuildFactory();
            var dairy = SeedBusiness(f, OutletTypes.Dairy);
            var other = SeedBusiness(f, OutletTypes.Dairy);
            var cashier = As(f, "cashier", dairy.TenantId, dairy.OutletId);

            var (orderId, billId, total) = await PlaceAndBill(cashier, dairy.MenuItemId, 0.25m);

            // Part payment leaves the order Received and takes no stock yet.
            var partRes = await cashier.PostAsync($"/api/bills/{billId}/payments", Json(new { method = "Cash", amount = 50m, version = 1 }));
            Assert.Equal(HttpStatusCode.OK, partRes.StatusCode);
            Assert.Equal("Received", (await Read(await cashier.GetAsync($"/api/orders/{orderId}"))).GetProperty("status").GetString());
            Assert.Equal(10m, StockQty(f, dairy.StockItemId));

            // Remaining payment completes the order and takes 0.25 kg once.
            var fullRes = await cashier.PostAsync($"/api/bills/{billId}/payments", Json(new { method = "Cash", amount = total - 50m, version = 2 }));
            Assert.Equal(HttpStatusCode.OK, fullRes.StatusCode);
            Assert.Equal("Completed", (await Read(await cashier.GetAsync($"/api/orders/{orderId}"))).GetProperty("status").GetString());
            Assert.Equal(9.75m, StockQty(f, dairy.StockItemId));
            Assert.Equal(10m, StockQty(f, other.StockItemId));

            // Voiding the paid bill on a completed order still works.
            var manager = As(f, "manager", dairy.TenantId, dairy.OutletId);
            var voidRes = await manager.PostAsync($"/api/bills/{billId}/void", Json(new { reason = "Wrong bill", version = 3 }));
            Assert.Equal(HttpStatusCode.OK, voidRes.StatusCode);
            Assert.Equal("Void", (await Read(voidRes)).GetProperty("status").GetString());
        }

        [Fact]
        public async Task CounterBusiness_CompletedOrder_SupportsCreditNoteOnEarlierDay()
        {
            using var f = BuildFactory();
            var dairy = SeedBusiness(f, OutletTypes.Dairy);
            var cashier = As(f, "cashier", dairy.TenantId, dairy.OutletId);
            var (orderId, billId, total) = await PlaceAndBill(cashier, dairy.MenuItemId, 0.25m);

            var paid = await cashier.PostAsync($"/api/bills/{billId}/payments", Json(new { method = "Cash", amount = total, version = 1 }));
            Assert.Equal(HttpStatusCode.OK, paid.StatusCode);
            Assert.Equal("Completed", (await Read(await cashier.GetAsync($"/api/orders/{orderId}"))).GetProperty("status").GetString());
            Assert.Equal(9.75m, StockQty(f, dairy.StockItemId));

            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var bill = db.Bills.IgnoreQueryFilters().Single(b => b.Id == billId);
                bill.BusinessDate = bill.BusinessDate.AddDays(-1);
                db.SaveChanges();
            }

            var manager = As(f, "manager", dairy.TenantId, dairy.OutletId);
            var creditRes = await manager.PostAsync($"/api/bills/{billId}/credit-note", Json(new { reason = "Returned", refundMethod = "Cash", version = 2 }));
            Assert.Equal(HttpStatusCode.Created, creditRes.StatusCode);
            Assert.Equal(10m, StockQty(f, dairy.StockItemId));
        }

        [Fact]
        public async Task KitchenOrTokensBusiness_FullPaymentDoesNotCompleteReceivedOrder()
        {
            using var f = BuildFactory();
            var kitchenBiz = SeedBusiness(f, OutletTypes.TakeawayCounter);
            var cashier = As(f, "cashier", kitchenBiz.TenantId, kitchenBiz.OutletId);

            var (orderId, billId, total) = await PlaceAndBill(cashier, kitchenBiz.MenuItemId, 1m);
            var paid = await cashier.PostAsync($"/api/bills/{billId}/payments", Json(new { method = "Cash", amount = total, version = 1 }));
            Assert.Equal(HttpStatusCode.OK, paid.StatusCode);
            Assert.Equal("Received", (await Read(await cashier.GetAsync($"/api/orders/{orderId}"))).GetProperty("status").GetString());
        }

        [Fact]
        public async Task CounterBusinessWithoutKitchenOrTokensCapabilities_CompletesEvenIfOldSettingWasTrue()
        {
            using var f = BuildFactory();
            var legacy = SeedBusiness(f, OutletTypes.Dairy, TenantCapabilities.ForType(OutletTypes.Dairy), kitchenScreenSetting: true);
            var cashier = As(f, "cashier", legacy.TenantId, legacy.OutletId);

            var (orderId, billId, total) = await PlaceAndBill(cashier, legacy.MenuItemId, 0.5m);
            var paid = await cashier.PostAsync($"/api/bills/{billId}/payments", Json(new { method = "Cash", amount = total, version = 1 }));
            Assert.Equal(HttpStatusCode.OK, paid.StatusCode);
            Assert.Equal("Completed", (await Read(await cashier.GetAsync($"/api/orders/{orderId}"))).GetProperty("status").GetString());
            Assert.Equal(9.5m, StockQty(f, legacy.StockItemId));
        }
    }
}
