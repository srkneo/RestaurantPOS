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
    // SVC1 (Mahesh, 10 Dec 2026; CCPA guidelines 4 Jul 2022, Delhi High Court 28 Mar 2025): a bill never gets a service charge
    // by default, and no setting can add one automatically. The bill total is items - discount + GST + round off, nothing else.
    public class Svc1NoServiceChargeTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private static readonly string[] ChargeWords = { "servicecharge", "surcharge", "servicefee", "extracharge" };

        private readonly WebApplicationFactory<Program> _factory;

        public Svc1NoServiceChargeTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private record Setup(WebApplicationFactory<Program> Factory, int TableId, int PaneerId, int ColaId);

        // Restaurant 1 with a table and two items: Paneer Tikka 220 (5% GST) and Cola 60 (18% GST).
        private Setup Build(TaxMode mode, bool withGstin = true, bool pricesIncludeTax = false)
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
            settings.PricesIncludeTax = pricesIncludeTax;
            outlet.Settings = settings.ToJson();
            outlet.Gstin = withGstin ? "24ABCDE1234F1Z5" : null;
            outlet.Address = "Station Road, Anand";
            var category = new MenuCategory { Name = "Mains", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var table = new RestaurantTable { TableNumber = "5", QRCodeString = "t1-5", SortOrder = 5 };
            db.RestaurantTables.Add(table);
            db.SaveChanges();
            var paneer = new MenuItem { Name = "Paneer Tikka", Price = 220m, Category = "Mains", CategoryId = category.Id, TaxRate = 5m };
            var cola = new MenuItem { Name = "Cola", Price = 60m, Category = "Mains", CategoryId = category.Id, TaxRate = 18m };
            db.MenuItems.AddRange(paneer, cola);
            db.SaveChanges();
            return new Setup(f, table.Id, paneer.Id, cola.Id);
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

        private static async Task<int> PlaceOrder(Setup s, HttpClient client)
        {
            var response = await client.PostAsync("/api/orders", Json(new
            {
                table = s.TableId,
                items = new object[] { new { menuItemId = s.PaneerId, quantity = 2 }, new { menuItemId = s.ColaId, quantity = 1 } },
                clientOrderId = Guid.NewGuid()
            }));
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            return (await Read(response)).GetProperty("orderId").GetInt32();
        }

        private static bool LooksLikeACharge(string name)
        {
            var key = name.ToLowerInvariant().Replace("_", "").Replace("-", "");
            return ChargeWords.Any(w => key.Contains(w));
        }

        private static void AssertNoChargeKeys(JsonElement e, string path)
        {
            if (e.ValueKind == JsonValueKind.Object)
            {
                foreach (var p in e.EnumerateObject())
                {
                    Assert.False(LooksLikeACharge(p.Name), $"{path}.{p.Name} looks like a service charge");
                    AssertNoChargeKeys(p.Value, path + "." + p.Name);
                }
            }
            else if (e.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in e.EnumerateArray()) AssertNoChargeKeys(item, path + "[]");
            }
        }

        private static BillLineInput Line(string name, int qty, decimal price, decimal rate) => new(name, qty, price, rate);

        [Fact]
        public void Calculator_Total_IsItemsMinusDiscountPlusGstAndRoundOffOnly()
        {
            var plain = BillCalculator.Calculate(new[] { Line("Thali", 1, 152.76m, 5m) }, TaxMode.Regular, false, 0m);
            Assert.Equal(plain.ItemsTotal, plain.TaxableValue);
            Assert.Equal(plain.Total, plain.TaxableValue + plain.Cgst + plain.Sgst + plain.RoundOff);
            Assert.Equal(160m, plain.Total);

            var discounted = BillCalculator.Calculate(new[] { Line("Biryani", 1, 300m, 5m), Line("Raita", 2, 50m, 5m) }, TaxMode.Regular, false, 50m);
            Assert.Equal(discounted.ItemsTotal - discounted.Discount, discounted.TaxableValue);
            Assert.Equal(discounted.Total, discounted.TaxableValue + discounted.Cgst + discounted.Sgst + discounted.RoundOff);
            Assert.Equal(368m, discounted.Total);

            var withTax = BillCalculator.Calculate(new[] { Line("Thali", 1, 105m, 5m) }, TaxMode.Regular, true, 0m);
            Assert.Equal(withTax.ItemsTotal, withTax.TaxableValue + withTax.Cgst + withTax.Sgst);
            Assert.Equal(105m, withTax.Total);

            Assert.All(new[] { plain, discounted, withTax }, t => Assert.InRange(t.RoundOff, -0.50m, 0.50m));
        }

        [Fact]
        public void NoBillOrSettingsType_HasAServiceChargeField()
        {
            var types = new[]
            {
                typeof(Bill), typeof(BillLine), typeof(BillTotals), typeof(BillLineResult),
                typeof(OutletSettings), typeof(POSSystem.Platform.OutletSettingsDto)
            };
            foreach (var type in types)
            {
                var charges = type.GetProperties().Where(p => LooksLikeACharge(p.Name)).Select(p => p.Name).ToList();
                Assert.True(charges.Count == 0, $"{type.Name} has {string.Join(", ", charges)}");
            }
        }

        [Fact]
        public async Task NewBusiness_NewBill_HasNoServiceCharge()
        {
            var s = Build(TaxMode.Regular);
            using var f = s.Factory;
            var cashier = As(f, "cashier");
            var orderId = await PlaceOrder(s, cashier);

            var response = await cashier.PostAsync($"/api/orders/{orderId}/bill", Json(new { }));
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            var bill = await Read(response);

            // 2 x 220 + 60 = 500, GST 16.40 + 16.40, round off 0.20: nothing else is added.
            Assert.Equal(500m, bill.GetProperty("taxableValue").GetDecimal());
            Assert.Equal(533m, bill.GetProperty("total").GetDecimal());
            AssertNoChargeKeys(bill, "bill");

            var settings = await Read(await As(f, "admin").GetAsync("/api/admin/settings"));
            AssertNoChargeKeys(settings, "settings");
            AssertNoChargeKeys(await Read(await cashier.GetAsync("/api/store/settings")), "store");
        }

        [Fact]
        public async Task A_ServiceChargeSetting_CannotMakeItAutomatic()
        {
            var s = Build(TaxMode.Regular);
            using var f = s.Factory;
            var admin = As(f, "admin");
            var current = await Read(await admin.GetAsync("/api/admin/settings"));
            var map = JsonSerializer.Deserialize<System.Collections.Generic.Dictionary<string, object?>>(current.GetRawText())!;
            map["serviceCharge"] = true;
            map["serviceChargePercent"] = 10;
            map["autoServiceCharge"] = true;

            var put = await admin.PutAsync("/api/admin/settings", new StringContent(JsonSerializer.Serialize(map), Encoding.UTF8, "application/json"));
            Assert.NotEqual(HttpStatusCode.InternalServerError, put.StatusCode);

            AssertNoChargeKeys(await Read(await admin.GetAsync("/api/admin/settings")), "settings");

            var cashier = As(f, "cashier");
            var orderId = await PlaceOrder(s, cashier);
            var response = await cashier.PostAsync($"/api/orders/{orderId}/bill", Json(new { }));
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            var bill = await Read(response);
            Assert.Equal(533m, bill.GetProperty("total").GetDecimal());
            AssertNoChargeKeys(bill, "bill");
        }
    }
}
