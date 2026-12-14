using System;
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
using POSSystem.Billing;
using POSSystem.Data;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // CHG1a (Mahesh, 13 Dec 2026): a packing charge on takeaway and delivery bills and a delivery charge on delivery bills.
    // Off (0) until the owner sets them; the cashier can change or remove them on one bill; never on dine-in.
    public class BillChargeTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public BillChargeTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private record Setup(WebApplicationFactory<Program> Factory, int TableId, int ThaliId, int TeaId);

        private Setup Build(decimal packing = 15m, decimal delivery = 30m, TaxMode mode = TaxMode.None)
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
            settings.TaxMode = mode;
            settings.PricesIncludeTax = false;
            settings.DeliveryEnabled = true;
            settings.PackingCharge = packing;
            settings.DeliveryCharge = delivery;
            outlet.Settings = settings.ToJson();
            if (mode != TaxMode.None) outlet.Gstin = "24ABCDE1234F1Z5";
            var category = new MenuCategory { Name = "Thali", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var table = new RestaurantTable { TableNumber = "C1", QRCodeString = "t1-c1", SortOrder = 100 };
            db.RestaurantTables.Add(table);
            db.SaveChanges();
            var thali = new MenuItem { Name = "Gujarati Thali", Price = 199m, Category = "Thali", CategoryId = category.Id, TaxRate = 5m };
            var tea = new MenuItem { Name = "Masala Tea", Price = 100m, Category = "Thali", CategoryId = category.Id, TaxRate = 5m };
            db.MenuItems.AddRange(thali, tea);
            db.SaveChanges();
            return new Setup(f, table.Id, thali.Id, tea.Id);
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, int tenant = 1)
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant.ToString());
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static async Task<int> Place(HttpClient client, string type, int itemId, int quantity = 2, int? table = null)
        {
            var body = new
            {
                orderType = type,
                table,
                customerName = type == "DineIn" ? null : "Asha Patel",
                customerPhone = type == "Delivery" ? "9825012345" : null,
                deliveryAddress = type == "Delivery" ? "12 Station Road, Anand" : null,
                items = new[] { new { menuItemId = itemId, quantity } },
                clientOrderId = Guid.NewGuid()
            };
            var placed = await client.PostAsync("/api/orders", Json(body));
            Assert.Equal(HttpStatusCode.OK, placed.StatusCode);
            return (await Read(placed)).GetProperty("orderId").GetInt32();
        }

        private static JsonElement[] Charges(JsonElement bill) =>
            bill.GetProperty("lines").EnumerateArray().Where(l => l.TryGetProperty("chargeKind", out var k) && k.ValueKind == JsonValueKind.String).ToArray();

        [Fact]
        public async Task Takeaway_GetsThePackingCharge_Only()
        {
            var s = Build();
            var cashier = As(s.Factory, "cashier");
            var id = await Place(cashier, "Takeaway", s.ThaliId);
            var billed = await cashier.PostAsync($"/api/orders/{id}/bill", Json(new { }));
            Assert.Equal(HttpStatusCode.Created, billed.StatusCode);
            var bill = await Read(billed);
            Assert.Equal(15m, bill.GetProperty("packingCharge").GetDecimal());
            Assert.Equal(0m, bill.GetProperty("deliveryCharge").GetDecimal());
            Assert.Equal(398m, bill.GetProperty("itemsTotal").GetDecimal());
            Assert.Equal(413m, bill.GetProperty("total").GetDecimal());
            var line = Assert.Single(Charges(bill));
            Assert.Equal("Packing", line.GetProperty("chargeKind").GetString());
            Assert.Equal(BillService.PackingName, line.GetProperty("itemName").GetString());
        }

        [Fact]
        public async Task Delivery_GetsBothCharges()
        {
            var s = Build();
            var cashier = As(s.Factory, "cashier");
            var id = await Place(cashier, "Delivery", s.ThaliId);
            var bill = await Read(await cashier.PostAsync($"/api/orders/{id}/bill", Json(new { })));
            Assert.Equal(15m, bill.GetProperty("packingCharge").GetDecimal());
            Assert.Equal(30m, bill.GetProperty("deliveryCharge").GetDecimal());
            Assert.Equal(443m, bill.GetProperty("total").GetDecimal());
            Assert.Equal(new[] { "Packing", "Delivery" }, Charges(bill).Select(l => l.GetProperty("chargeKind").GetString()).ToArray());
        }

        [Fact]
        public async Task DineIn_HasNoCharges_AndRefusesThemWhenSent()
        {
            var s = Build();
            var cashier = As(s.Factory, "cashier");
            var id = await Place(cashier, "DineIn", s.ThaliId, table: s.TableId);
            var refused = await cashier.PostAsync($"/api/orders/{id}/bill", Json(new { packingCharge = 10m }));
            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
            Assert.Equal(BillService.ChargesDineInMessage, (await Read(refused)).GetProperty("message").GetString());

            var bill = await Read(await cashier.PostAsync($"/api/orders/{id}/bill", Json(new { })));
            Assert.Empty(Charges(bill));
            Assert.Equal(0m, bill.GetProperty("packingCharge").GetDecimal());
            Assert.Equal(398m, bill.GetProperty("total").GetDecimal());
        }

        [Fact]
        public async Task Takeaway_RefusesADeliveryCharge()
        {
            var s = Build();
            var cashier = As(s.Factory, "cashier");
            var id = await Place(cashier, "Takeaway", s.ThaliId);
            var refused = await cashier.PostAsync($"/api/orders/{id}/bill", Json(new { deliveryCharge = 20m }));
            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
            Assert.Equal(BillService.DeliveryChargeOnlyMessage, (await Read(refused)).GetProperty("message").GetString());
        }

        [Fact]
        public async Task Cashier_CanChangeOrRemoveTheChargesOnOneBill()
        {
            var s = Build();
            var cashier = As(s.Factory, "cashier");
            var id = await Place(cashier, "Delivery", s.ThaliId);
            var bill = await Read(await cashier.PostAsync($"/api/orders/{id}/bill", Json(new { packingCharge = 0m, deliveryCharge = 50m })));
            Assert.Equal(0m, bill.GetProperty("packingCharge").GetDecimal());
            Assert.Equal(50m, bill.GetProperty("deliveryCharge").GetDecimal());
            Assert.Equal(448m, bill.GetProperty("total").GetDecimal());
            Assert.Equal("Delivery", Assert.Single(Charges(bill)).GetProperty("chargeKind").GetString());
        }

        [Theory]
        [InlineData(-1, null)]
        [InlineData(501, null)]
        [InlineData(null, -5)]
        [InlineData(null, 1001)]
        public async Task ChargesOutOfRange_AreRefused(int? packing, int? delivery)
        {
            var s = Build();
            var cashier = As(s.Factory, "cashier");
            var id = await Place(cashier, "Delivery", s.ThaliId);
            var refused = await cashier.PostAsync($"/api/orders/{id}/bill", Json(new { packingCharge = (decimal?)packing, deliveryCharge = (decimal?)delivery }));
            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
            using var scope = s.Factory.Services.CreateScope();
            Assert.Equal(0, scope.ServiceProvider.GetRequiredService<AppDbContext>().Bills.Count());
        }

        [Fact]
        public async Task RegularGst_TaxesTheChargeAtTheDishRate()
        {
            var s = Build(packing: 10m, delivery: 0m, mode: TaxMode.Regular);
            var cashier = As(s.Factory, "cashier");
            var id = await Place(cashier, "Takeaway", s.TeaId, quantity: 1);
            var bill = await Read(await cashier.PostAsync($"/api/orders/{id}/bill", Json(new { })));
            Assert.Equal(110m, bill.GetProperty("taxableValue").GetDecimal());
            Assert.Equal(2.75m, bill.GetProperty("cgst").GetDecimal());
            Assert.Equal(2.75m, bill.GetProperty("sgst").GetDecimal());
            Assert.Equal(116m, bill.GetProperty("total").GetDecimal());
            var line = Assert.Single(Charges(bill));
            Assert.Equal(5m, line.GetProperty("taxRate").GetDecimal());
            Assert.Equal(0.25m, line.GetProperty("cgst").GetDecimal());
        }

        [Fact]
        public void Calculator_WithPricesIncludingTax_SplitsTheChargeInsteadOfAddingTax()
        {
            var totals = BillCalculator.Calculate(new[] { new BillLineInput("Tea", 1, 105m, 5m) }, TaxMode.Regular, true, 0m);
            var (charged, lines) = BillCalculator.AddCharges(totals, new[] { new ChargeInput("Packing", "Packing charge", 21m) }, TaxMode.Regular, true);
            Assert.Equal(126m, charged.Total);
            Assert.Equal(21m, lines[0].Amount);
            Assert.Equal(21m, lines[0].TaxableValue + lines[0].Cgst + lines[0].Sgst);
            Assert.Throws<ArgumentException>(() => BillCalculator.AddCharges(totals, new[] { new ChargeInput("Packing", "Packing charge", -1m) }, TaxMode.Regular, true));
        }

        [Fact]
        public async Task Discount_NeverReducesTheCharges()
        {
            var s = Build();
            var admin = As(s.Factory, "admin");
            var id = await Place(admin, "Takeaway", s.ThaliId);
            var bill = await Read(await admin.PostAsync($"/api/orders/{id}/bill", Json(new { discountPercent = 5m })));
            Assert.Equal(19.90m, bill.GetProperty("discount").GetDecimal());
            Assert.Equal(15m, Assert.Single(Charges(bill)).GetProperty("amount").GetDecimal());
            Assert.Equal(0m, Assert.Single(Charges(bill)).GetProperty("discount").GetDecimal());
            Assert.Equal(393m, bill.GetProperty("total").GetDecimal());
        }

        [Fact]
        public async Task Reprint_KeepsTheChargesAfterTheSettingChanges_AndNewItemsKeepThem()
        {
            var s = Build();
            var cashier = As(s.Factory, "cashier");
            var id = await Place(cashier, "Takeaway", s.ThaliId);
            var billId = (await Read(await cashier.PostAsync($"/api/orders/{id}/bill", Json(new { })))).GetProperty("id").GetInt32();
            using (var scope = s.Factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var outlet = db.Outlets.Single(o => o.Id == 1);
                var settings = outlet.GetSettings();
                settings.PackingCharge = 40m;
                outlet.Settings = settings.ToJson();
                var order = db.KitchenOrders.Include(o => o.Items).Single(o => o.Id == id);
                order.Items.Add(new OrderItem { MenuItemId = s.TeaId, ItemName = "Masala Tea", UnitPrice = 100m, Quantity = 1 });
                db.SaveChanges();
                var bill = db.Bills.Include(b => b.Lines).Single(b => b.Id == billId);
                await BillService.RefreshUnpaid(db, bill, order);
                db.SaveChanges();
            }
            var reprint = await Read(await cashier.GetAsync($"/api/bills/{billId}"));
            Assert.Equal(15m, reprint.GetProperty("packingCharge").GetDecimal());
            Assert.Equal(513m, reprint.GetProperty("total").GetDecimal());
            Assert.Single(Charges(reprint));
        }

        [Fact]
        public async Task Reports_LeaveChargesOutOfItemSales_AndShowTheirTotals()
        {
            var s = Build();
            var cashier = As(s.Factory, "cashier");
            var id = await Place(cashier, "Delivery", s.ThaliId);
            var bill = await Read(await cashier.PostAsync($"/api/orders/{id}/bill", Json(new { })));
            var date = bill.GetProperty("businessDate").GetString();
            var day = await Read(await As(s.Factory, "manager").GetAsync($"/api/reports/day?date={date}"));
            Assert.DoesNotContain(day.GetProperty("items").EnumerateArray(), i => i.GetProperty("itemName").GetString()!.EndsWith("charge"));
            Assert.Equal(15m, day.GetProperty("packingCharges").GetDecimal());
            Assert.Equal(30m, day.GetProperty("deliveryCharges").GetDecimal());
            Assert.Equal(443m, day.GetProperty("total").GetDecimal());
        }

        [Fact]
        public async Task Waiter_CannotBill_AndAnotherRestaurantCannotSeeTheBill()
        {
            var s = Build();
            var cashier = As(s.Factory, "cashier");
            var id = await Place(cashier, "Takeaway", s.ThaliId);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(s.Factory, "waiter").PostAsync($"/api/orders/{id}/bill", Json(new { packingCharge = 5m }))).StatusCode);
            var billId = (await Read(await cashier.PostAsync($"/api/orders/{id}/bill", Json(new { })))).GetProperty("id").GetInt32();
            Assert.Equal(HttpStatusCode.NotFound, (await As(s.Factory, "cashier", tenant: 2).GetAsync($"/api/bills/{billId}")).StatusCode);
        }

        [Fact]
        public async Task Settings_SaveTheCharges_AndRefuseOutOfRange_AndOlderScreensKeepThem()
        {
            var s = Build(packing: 0m, delivery: 0m);
            var admin = As(s.Factory, "admin");
            var current = JsonNode.Parse(await (await admin.GetAsync("/api/admin/settings")).Content.ReadAsStringAsync())!.AsObject();
            Assert.Equal(0m, current["packingCharge"]!.GetValue<decimal>());

            current["packingCharge"] = 600m;
            Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsync("/api/admin/settings", new StringContent(current.ToJsonString(), Encoding.UTF8, "application/json"))).StatusCode);
            current["packingCharge"] = 10m;
            current["deliveryCharge"] = 1001m;
            Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsync("/api/admin/settings", new StringContent(current.ToJsonString(), Encoding.UTF8, "application/json"))).StatusCode);

            current["deliveryCharge"] = 25m;
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync("/api/admin/settings", new StringContent(current.ToJsonString(), Encoding.UTF8, "application/json"))).StatusCode);
            var store = await Read(await As(s.Factory, "cashier").GetAsync("/api/store/settings"));
            Assert.Equal(10m, store.GetProperty("packingCharge").GetDecimal());
            Assert.Equal(25m, store.GetProperty("deliveryCharge").GetDecimal());

            current.Remove("packingCharge");
            current.Remove("deliveryCharge");
            var saved = await Read(await admin.PutAsync("/api/admin/settings", new StringContent(current.ToJsonString(), Encoding.UTF8, "application/json")));
            Assert.Equal(10m, saved.GetProperty("packingCharge").GetDecimal());
            Assert.Equal(HttpStatusCode.Forbidden, (await As(s.Factory, "cashier").PutAsync("/api/admin/settings", Json(new { packingCharge = 5m }))).StatusCode);
        }
    }
}
