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
    // COMP2 (Mahesh, 19 Dec 2026): a whole order on the house also drops the packing and delivery charge, so the guest
    // is not asked for Rs 21 (packing + GST) on a free order. A few free dishes keep the charge as before.
    public class ComplimentaryChargeTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string GoodPassword = "Staff#2026x";
        private readonly WebApplicationFactory<Program> _factory;

        public ComplimentaryChargeTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private record Setup(WebApplicationFactory<Program> Factory, int ThaliId, int JamunId);

        private Setup Build()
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
            outlet.Gstin = "24ABCDE1234F1Z5";
            var settings = outlet.GetSettings();
            settings.TaxMode = TaxMode.Regular;
            settings.PricesIncludeTax = false;
            settings.TakeawayNeedsName = false;
            settings.PackingCharge = 20m;
            outlet.Settings = settings.ToJson();
            var category = new MenuCategory { Name = "Meals", SortOrder = 1 };
            db.MenuCategories.Add(category);
            db.SaveChanges();
            var thali = new MenuItem { Name = "Gujarati Thali", Price = 200m, Category = "Meals", CategoryId = category.Id, TaxRate = 5m };
            var jamun = new MenuItem { Name = "Gulab Jamun", Price = 60m, Category = "Meals", CategoryId = category.Id, TaxRate = 5m };
            db.MenuItems.AddRange(thali, jamun);
            db.SaveChanges();
            return new Setup(f, thali.Id, jamun.Id);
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

        // Places a takeaway order of one thali and one gulab jamun; returns the order id and the jamun line id.
        private static async Task<(int OrderId, int JamunLine, int ThaliLine)> Place(Setup s)
        {
            var admin = As(s.Factory, "admin");
            var placed = await admin.PostAsync("/api/orders", Json(new
            {
                orderType = "Takeaway", clientOrderId = Guid.NewGuid(),
                items = new[] { new { menuItemId = s.ThaliId, quantity = 1 }, new { menuItemId = s.JamunId, quantity = 1 } }
            }));
            Assert.Equal(HttpStatusCode.OK, placed.StatusCode);
            var id = (await Read(placed)).GetProperty("orderId").GetInt32();
            var items = (await Read(await admin.GetAsync($"/api/orders/{id}"))).GetProperty("items").EnumerateArray().ToList();
            int Line(int menuId) => items.Single(i => i.GetProperty("menuItemId").GetInt32() == menuId).GetProperty("id").GetInt32();
            return (id, Line(s.JamunId), Line(s.ThaliId));
        }

        private static bool HasCharge(JsonElement bill) =>
            bill.GetProperty("lines").EnumerateArray().Any(l => l.TryGetProperty("chargeKind", out var k) && k.ValueKind == JsonValueKind.String);

        [Fact]
        public async Task WholeOrderFree_BeforeTheBill_HasNoPackingCharge_AndIsPaid()
        {
            var s = Build();
            var (orderId, _, _) = await Place(s);
            var admin = As(s.Factory, "admin");
            Assert.Equal(HttpStatusCode.OK, (await admin.PostAsync($"/api/orders/{orderId}/complimentary",
                Json(new { wholeOrder = true, reason = "Owner's family" }))).StatusCode);
            // Even a packing charge typed on the bill is not added to a free order.
            var bill = await Read(await admin.PostAsync($"/api/orders/{orderId}/bill", Json(new { packingCharge = 30m })));
            Assert.Equal(0m, bill.GetProperty("total").GetDecimal());
            Assert.Equal(0m, bill.GetProperty("packingCharge").GetDecimal());
            Assert.Equal(0m, bill.GetProperty("cgst").GetDecimal());
            Assert.False(HasCharge(bill));
            Assert.Equal("Paid", bill.GetProperty("status").GetString());
            Assert.Empty(bill.GetProperty("payments").EnumerateArray());
        }

        [Fact]
        public async Task WholeOrderFree_OnAnUnpaidBill_DropsThePackingCharge_AndIsPaid()
        {
            var s = Build();
            var (orderId, _, _) = await Place(s);
            var manager = As(s.Factory, "manager");
            var made = await Read(await manager.PostAsync($"/api/orders/{orderId}/bill", Json(new { })));
            Assert.Equal(294m, made.GetProperty("total").GetDecimal());
            Assert.Equal(20m, made.GetProperty("packingCharge").GetDecimal());
            var billId = made.GetProperty("id").GetInt32();

            Assert.Equal(HttpStatusCode.OK, (await manager.PostAsync($"/api/orders/{orderId}/complimentary",
                Json(new { wholeOrder = true, reason = "Owner's family" }))).StatusCode);
            var after = await Read(await manager.GetAsync($"/api/bills/{billId}"));
            Assert.Equal(0m, after.GetProperty("total").GetDecimal());
            Assert.Equal(0m, after.GetProperty("packingCharge").GetDecimal());
            Assert.False(HasCharge(after));
            Assert.Equal("Paid", after.GetProperty("status").GetString());
        }

        [Fact]
        public async Task Negative_OneDishFree_KeepsThePackingChargeAndItsTax()
        {
            var s = Build();
            var (orderId, jamun, _) = await Place(s);
            var manager = As(s.Factory, "manager");
            Assert.Equal(HttpStatusCode.OK, (await manager.PostAsync($"/api/orders/{orderId}/complimentary",
                Json(new { itemIds = new[] { jamun }, reason = "Birthday guest" }))).StatusCode);
            var bill = await Read(await manager.PostAsync($"/api/orders/{orderId}/bill", Json(new { })));
            Assert.Equal(20m, bill.GetProperty("packingCharge").GetDecimal());
            Assert.True(HasCharge(bill));
            Assert.Equal(231m, bill.GetProperty("total").GetDecimal());
            Assert.Equal("Unpaid", bill.GetProperty("status").GetString());
        }
    }
}
