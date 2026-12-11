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
    // GST1a3a: specified premises (hotel room tariff above Rs 7,500 a day) and dishes outside GST (alcohol, state VAT) on their own bill.
    public class BillOutsideGstTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public BillOutsideGstTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private record Setup(WebApplicationFactory<Program> Factory, int TableId, int Table2Id, int PaneerId, int ThaliId, int WhiskyId);

        // Restaurant 1 with a table and three dishes: Paneer Tikka 220 (5%), Room thali 500 (18%) and Whisky 300 (outside GST).
        private static Setup Build(WebApplicationFactory<Program> factory, TaxMode mode, bool specifiedPremises = false)
        {
            var dbName = Guid.NewGuid().ToString();
            var f = factory.WithWebHostBuilder(builder =>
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
            settings.TaxMode = mode;
            settings.SpecifiedPremises = specifiedPremises;
            outlet.Settings = settings.ToJson();
            outlet.Gstin = "24ABCDE1234F1Z5";
            var category = new MenuCategory { Name = "GST1a3 mains", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var table = new RestaurantTable { TableNumber = "7", QRCodeString = "t1-7", SortOrder = 7 };
            var table2 = new RestaurantTable { TableNumber = "8", QRCodeString = "t1-8", SortOrder = 8 };
            db.RestaurantTables.AddRange(table, table2);
            db.SaveChanges();
            var paneer = new MenuItem { Name = "Paneer Tikka", Price = 220m, Category = category.Name, CategoryId = category.Id, TaxRate = 5m };
            var thali = new MenuItem { Name = "Room thali", Price = 500m, Category = category.Name, CategoryId = category.Id, TaxRate = 18m };
            var whisky = new MenuItem { Name = "Whisky 60 ml", Price = 300m, Category = category.Name, CategoryId = category.Id, TaxRate = 0m, OutsideGst = true };
            db.MenuItems.AddRange(paneer, thali, whisky);
            db.SaveChanges();
            return new Setup(f, table.Id, table2.Id, paneer.Id, thali.Id, whisky.Id);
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

        private static async Task<int> PlaceOrder(Setup s, HttpClient client, int tableId, params int[] menuItemIds)
        {
            var response = await client.PostAsync("/api/orders", Json(new
            {
                table = tableId,
                items = menuItemIds.Select(id => (object)new { menuItemId = id, quantity = 1 }).ToArray(),
                clientOrderId = Guid.NewGuid()
            }));
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            return (await Read(response)).GetProperty("orderId").GetInt32();
        }

        private static object Settings(string taxMode, bool? specifiedPremises) => specifiedPremises is { } premises
            ? new { taxMode, pricesIncludeTax = false, billPrefix = "INV", paperWidth = 80, printLanguage = "en", specifiedPremises = premises }
            : new { taxMode, pricesIncludeTax = false, billPrefix = "INV", paperWidth = 80, printLanguage = "en" };

        [Fact]
        public async Task SpecifiedPremises_IsSaved_AndNotedOnTheBill()
        {
            var s = Build(_factory, TaxMode.Regular);
            using var f = s.Factory;
            var admin = As(f, "admin");
            var saved = await admin.PutAsync("/api/admin/billing-settings", Json(Settings("Regular", true)));
            Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
            Assert.True((await Read(saved)).GetProperty("specifiedPremises").GetBoolean());
            Assert.True((await Read(await admin.GetAsync("/api/admin/billing-settings"))).GetProperty("specifiedPremises").GetBoolean());

            var cashier = As(f, "cashier");
            var orderId = await PlaceOrder(s, cashier, s.TableId, s.ThaliId);
            var response = await cashier.PostAsync($"/api/orders/{orderId}/bill", Json(new { }));
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            var bill = await Read(response);
            Assert.Equal("Tax Invoice", bill.GetProperty("title").GetString());
            Assert.Equal(BillService.SpecifiedPremisesNote, bill.GetProperty("taxNote").GetString());
            Assert.Equal(45m, bill.GetProperty("cgst").GetDecimal());
            Assert.Equal(45m, bill.GetProperty("sgst").GetDecimal());
            Assert.Equal(590m, bill.GetProperty("total").GetDecimal());
        }

        [Fact]
        public async Task SpecifiedPremises_NeedsTheRegularTaxMode()
        {
            var s = Build(_factory, TaxMode.Regular);
            using var f = s.Factory;
            var response = await As(f, "admin").PutAsync("/api/admin/billing-settings", Json(Settings("Composition", true)));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Contains(BillService.SpecifiedPremisesModeMessage, await response.Content.ReadAsStringAsync());
        }

        [Fact]
        public async Task SpecifiedPremises_LeftOut_KeepsTheSavedValue_AndNoGstTurnsItOff()
        {
            var s = Build(_factory, TaxMode.Regular);
            using var f = s.Factory;
            var admin = As(f, "admin");
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync("/api/admin/billing-settings", Json(Settings("Regular", true)))).StatusCode);

            var older = await admin.PutAsync("/api/admin/billing-settings", Json(Settings("Regular", null)));
            Assert.Equal(HttpStatusCode.OK, older.StatusCode);
            Assert.True((await Read(older)).GetProperty("specifiedPremises").GetBoolean());

            var none = await admin.PutAsync("/api/admin/billing-settings", Json(Settings("None", null)));
            Assert.Equal(HttpStatusCode.OK, none.StatusCode);
            Assert.False((await Read(none)).GetProperty("specifiedPremises").GetBoolean());
        }

        [Fact]
        public async Task Cashier_CannotChangeSpecifiedPremises()
        {
            var s = Build(_factory, TaxMode.Regular);
            using var f = s.Factory;
            var response = await As(f, "cashier").PutAsync("/api/admin/billing-settings", Json(Settings("Regular", true)));
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(db.Outlets.AsNoTracking().Single(o => o.Id == 1).GetSettings().SpecifiedPremises);
        }

        [Fact]
        public async Task OutsideGst_IsSavedOnADish_AndKeptWhenLeftOut()
        {
            var s = Build(_factory, TaxMode.Regular);
            using var f = s.Factory;
            var admin = As(f, "admin");
            var category = await Read(await admin.PostAsync("/api/admin/menu/categories", Json(new { name = "Bar " + Guid.NewGuid().ToString("N")[..6], sortOrder = 2 })));
            var categoryId = category.GetProperty("id").GetInt32();
            var created = await admin.PostAsync("/api/admin/menu/items", Json(new
            {
                name = "Beer 650 ml", price = 250m, categoryId, description = (string?)null,
                isVeg = true, isAvailable = true, taxRate = 0m, sortOrder = 1, outsideGst = true
            }));
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            var dish = await Read(created);
            Assert.True(dish.GetProperty("outsideGst").GetBoolean());
            var id = dish.GetProperty("id").GetInt32();

            var older = await admin.PutAsync($"/api/admin/menu/items/{id}", Json(new
            {
                name = "Beer 650 ml", price = 260m, categoryId, description = (string?)null,
                isVeg = true, isAvailable = true, taxRate = 0m, sortOrder = 1
            }));
            Assert.True(older.IsSuccessStatusCode, await older.Content.ReadAsStringAsync());
            Assert.True(Saved(f, id).OutsideGst);

            var off = await admin.PutAsync($"/api/admin/menu/items/{id}", Json(new
            {
                name = "Beer 650 ml", price = 260m, categoryId, description = (string?)null,
                isVeg = true, isAvailable = true, taxRate = 0m, sortOrder = 1, outsideGst = false
            }));
            Assert.True(off.IsSuccessStatusCode, await off.Content.ReadAsStringAsync());
            Assert.False(Saved(f, id).OutsideGst);
        }

        [Fact]
        public async Task OutsideGstOnly_GetsAPlainBill_WithoutGstOrGstin()
        {
            var s = Build(_factory, TaxMode.Regular, specifiedPremises: true);
            using var f = s.Factory;
            var cashier = As(f, "cashier");
            var orderId = await PlaceOrder(s, cashier, s.TableId, s.WhiskyId, s.WhiskyId);

            var response = await cashier.PostAsync($"/api/orders/{orderId}/bill", Json(new { }));
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            var bill = await Read(response);
            Assert.Equal("Bill", bill.GetProperty("title").GetString());
            Assert.Equal("None", bill.GetProperty("taxMode").GetString());
            Assert.Equal(BillService.OutsideGstNote, bill.GetProperty("taxNote").GetString());
            Assert.Equal(0m, bill.GetProperty("cgst").GetDecimal());
            Assert.Equal(0m, bill.GetProperty("sgst").GetDecimal());
            Assert.Equal(600m, bill.GetProperty("total").GetDecimal());
            Assert.Equal(JsonValueKind.Null, bill.GetProperty("store").GetProperty("gstin").ValueKind);
        }

        [Fact]
        public async Task MixedOrder_OnAGstBill_IsRefused()
        {
            var s = Build(_factory, TaxMode.Regular);
            using var f = s.Factory;
            var cashier = As(f, "cashier");
            var orderId = await PlaceOrder(s, cashier, s.TableId, s.PaneerId, s.WhiskyId);

            var response = await cashier.PostAsync($"/api/orders/{orderId}/bill", Json(new { }));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Equal(BillService.MixedGstMessage, (await Read(response)).GetProperty("message").GetString());
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(db.Bills.IgnoreQueryFilters().Any(b => b.KitchenOrderId == orderId));
        }

        [Fact]
        public async Task MixedOrder_WithoutGst_IsBilledTogether()
        {
            var s = Build(_factory, TaxMode.None);
            using var f = s.Factory;
            var cashier = As(f, "cashier");
            var orderId = await PlaceOrder(s, cashier, s.TableId, s.PaneerId, s.WhiskyId);

            var response = await cashier.PostAsync($"/api/orders/{orderId}/bill", Json(new { }));
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            var bill = await Read(response);
            Assert.Equal("Bill", bill.GetProperty("title").GetString());
            Assert.Equal(JsonValueKind.Null, bill.GetProperty("taxNote").ValueKind);
            Assert.Equal(520m, bill.GetProperty("total").GetDecimal());
        }

        [Fact]
        public async Task MoreItems_CannotMixGstAndOutsideGst_OnAnUnpaidBill()
        {
            var s = Build(_factory, TaxMode.Regular);
            using var f = s.Factory;
            var cashier = As(f, "cashier");
            var gstOrder = await PlaceOrder(s, cashier, s.TableId, s.PaneerId);
            Assert.Equal(HttpStatusCode.Created, (await cashier.PostAsync($"/api/orders/{gstOrder}/bill", Json(new { }))).StatusCode);
            var barOrder = await PlaceOrder(s, cashier, s.Table2Id, s.WhiskyId);
            Assert.Equal(HttpStatusCode.Created, (await cashier.PostAsync($"/api/orders/{barOrder}/bill", Json(new { }))).StatusCode);

            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var gstBill = await db.Bills.Include(b => b.Lines).Include(b => b.Payments).SingleAsync(b => b.KitchenOrderId == gstOrder);
            var gstKitchenOrder = await db.KitchenOrders.Include(o => o.Items).SingleAsync(o => o.Id == gstOrder);
            gstKitchenOrder.Items.Add(new OrderItem { MenuItemId = s.WhiskyId, ItemName = "Whisky 60 ml", Quantity = 1, UnitPrice = 300m });
            var first = await Assert.ThrowsAsync<ArgumentException>(() => BillService.RefreshUnpaid(db, gstBill, gstKitchenOrder));
            Assert.Equal(BillService.MixedGstMessage, first.Message);

            var barBill = await db.Bills.Include(b => b.Lines).Include(b => b.Payments).SingleAsync(b => b.KitchenOrderId == barOrder);
            Assert.True(barBill.OutsideGst);
            var barKitchenOrder = await db.KitchenOrders.Include(o => o.Items).SingleAsync(o => o.Id == barOrder);
            barKitchenOrder.Items.Add(new OrderItem { MenuItemId = s.PaneerId, ItemName = "Paneer Tikka", Quantity = 1, UnitPrice = 220m });
            var second = await Assert.ThrowsAsync<ArgumentException>(() => BillService.RefreshUnpaid(db, barBill, barKitchenOrder));
            Assert.Equal(BillService.MixedGstMessage, second.Message);
        }

        private static MenuItem Saved(WebApplicationFactory<Program> f, int id)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return db.MenuItems.IgnoreQueryFilters().AsNoTracking().Single(m => m.Id == id);
        }
    }
}
