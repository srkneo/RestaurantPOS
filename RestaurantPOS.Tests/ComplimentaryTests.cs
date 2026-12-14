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
    // COMP1a (Mahesh, 13 Dec 2026): dishes on the house, with a reason and a manager's say-so.
    public class ComplimentaryTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string GoodPassword = "Staff#2026x";
        private readonly WebApplicationFactory<Program> _factory;

        public ComplimentaryTests(WebApplicationFactory<Program> factory) => _factory = factory;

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

        private static object Free(int line, string? reason = "Birthday guest", string? pin = null) =>
            new { itemIds = new[] { line }, reason, approverPin = pin };

        [Fact]
        public async Task OneDishFree_RestIsChargedWithItsTax()
        {
            var s = Build();
            var (orderId, jamun, _) = await Place(s);
            var manager = As(s.Factory, "manager");
            var marked = await manager.PostAsync($"/api/orders/{orderId}/complimentary", Json(Free(jamun)));
            Assert.Equal(HttpStatusCode.OK, marked.StatusCode);
            var result = await Read(marked);
            Assert.Equal(60m, result.GetProperty("complimentaryValue").GetDecimal());
            Assert.Contains(result.GetProperty("order").GetProperty("items").EnumerateArray(),
                i => i.GetProperty("id").GetInt32() == jamun && i.GetProperty("complimentary").GetBoolean());

            var bill = await Read(await manager.PostAsync($"/api/orders/{orderId}/bill", Json(new { })));
            var free = bill.GetProperty("lines").EnumerateArray().Single(l => l.GetProperty("itemName").GetString() == "Gulab Jamun");
            Assert.True(free.GetProperty("complimentary").GetBoolean());
            Assert.Equal(0m, free.GetProperty("amount").GetDecimal());
            Assert.Equal(0m, free.GetProperty("cgst").GetDecimal());
            Assert.Equal(200m, bill.GetProperty("taxableValue").GetDecimal());
            Assert.Equal(5m, bill.GetProperty("cgst").GetDecimal());
            Assert.Equal(5m, bill.GetProperty("sgst").GetDecimal());
            Assert.Equal(210m, bill.GetProperty("total").GetDecimal());
            Assert.Equal(60m, bill.GetProperty("complimentaryValue").GetDecimal());
            Assert.Equal("Birthday guest", bill.GetProperty("complimentaryReason").GetString());
            Assert.Equal("Unpaid", bill.GetProperty("status").GetString());
        }

        [Fact]
        public async Task WholeOrderFree_GivesAPaidBillOfZero()
        {
            var s = Build();
            var (orderId, _, _) = await Place(s);
            var admin = As(s.Factory, "admin");
            Assert.Equal(HttpStatusCode.OK, (await admin.PostAsync($"/api/orders/{orderId}/complimentary",
                Json(new { wholeOrder = true, reason = "Owner's family" }))).StatusCode);
            var bill = await Read(await admin.PostAsync($"/api/orders/{orderId}/bill", Json(new { })));
            Assert.Equal(0m, bill.GetProperty("total").GetDecimal());
            Assert.Equal("Paid", bill.GetProperty("status").GetString());
            Assert.Empty(bill.GetProperty("payments").EnumerateArray());
            Assert.Equal(260m, bill.GetProperty("complimentaryValue").GetDecimal());
        }

        [Fact]
        public async Task UnpaidBill_IsWorkedOutAgain_AndFreeCanBeTakenOff()
        {
            var s = Build();
            var (orderId, jamun, _) = await Place(s);
            var manager = As(s.Factory, "manager");
            var made = await Read(await manager.PostAsync($"/api/orders/{orderId}/bill", Json(new { })));
            Assert.Equal(273m, made.GetProperty("total").GetDecimal());
            var billId = made.GetProperty("id").GetInt32();

            Assert.Equal(HttpStatusCode.OK, (await manager.PostAsync($"/api/orders/{orderId}/complimentary", Json(Free(jamun)))).StatusCode);
            var after = await Read(await manager.GetAsync($"/api/bills/{billId}"));
            Assert.Equal(210m, after.GetProperty("total").GetDecimal());
            Assert.True(after.GetProperty("version").GetInt32() > made.GetProperty("version").GetInt32());

            Assert.Equal(HttpStatusCode.OK, (await manager.PostAsync($"/api/orders/{orderId}/complimentary",
                Json(new { itemIds = new[] { jamun }, free = false }))).StatusCode);
            var back = await Read(await manager.GetAsync($"/api/bills/{billId}"));
            Assert.Equal(273m, back.GetProperty("total").GetDecimal());
            Assert.Equal(0m, back.GetProperty("complimentaryValue").GetDecimal());
        }

        [Theory]
        [InlineData(null)]
        [InlineData("")]
        [InlineData("ab")]
        [InlineData("   ab   ")]
        public async Task MissingOrShortReason_IsRefused(string? reason)
        {
            var s = Build();
            var (orderId, jamun, _) = await Place(s);
            var response = await As(s.Factory, "admin").PostAsync($"/api/orders/{orderId}/complimentary", Json(Free(jamun, reason)));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Equal(Complimentary.ReasonMessage, (await Read(response)).GetProperty("message").GetString());
        }

        [Fact]
        public async Task LongReason_NoLines_AndALineOfAnotherOrder_AreRefused()
        {
            var s = Build();
            var (orderId, jamun, _) = await Place(s);
            var (_, otherJamun, _) = await Place(s);
            var admin = As(s.Factory, "admin");
            Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsync($"/api/orders/{orderId}/complimentary", Json(Free(jamun, new string('r', 101))))).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await admin.PostAsync($"/api/orders/{orderId}/complimentary", Json(Free(jamun, new string('r', 100))))).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsync($"/api/orders/{orderId}/complimentary", Json(new { itemIds = Array.Empty<int>(), reason = "Regular guest" }))).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsync($"/api/orders/{orderId}/complimentary", Json(Free(otherJamun)))).StatusCode);
        }

        [Fact]
        public async Task Cashier_NeedsAManagerPin_WaiterNever()
        {
            var s = Build();
            var (orderId, jamun, _) = await Place(s);
            var meena = await AddStaff(s.Factory, "meena@test.local", "Meena", "manager");
            Assert.Equal(HttpStatusCode.NoContent, (await As(s.Factory, "admin").PutAsync($"/api/staff/{meena}/pin", Json(new { pin = "4321" }))).StatusCode);

            var cashier = As(s.Factory, "cashier");
            var noPin = await cashier.PostAsync($"/api/orders/{orderId}/complimentary", Json(Free(jamun)));
            Assert.Equal(HttpStatusCode.Forbidden, noPin.StatusCode);
            Assert.Equal("pin-required", (await Read(noPin)).GetProperty("code").GetString());
            Assert.Equal(HttpStatusCode.Forbidden, (await As(s.Factory, "waiter").PostAsync($"/api/orders/{orderId}/complimentary", Json(Free(jamun, pin: "4321")))).StatusCode);
            using (var scope = s.Factory.Services.CreateScope())
                Assert.False(scope.ServiceProvider.GetRequiredService<AppDbContext>().KitchenOrders.Include(o => o.Items).Single(o => o.Id == orderId).Items.Any(i => i.Complimentary));

            Assert.Equal(HttpStatusCode.OK, (await cashier.PostAsync($"/api/orders/{orderId}/complimentary", Json(Free(jamun, pin: "4321")))).StatusCode);
        }

        [Fact]
        public async Task PaidBill_Gives409_AndAnotherBusinessGets404()
        {
            var s = Build();
            var (orderId, jamun, _) = await Place(s);
            var admin = As(s.Factory, "admin");
            var billId = (await Read(await admin.PostAsync($"/api/orders/{orderId}/bill", Json(new { })))).GetProperty("id").GetInt32();
            using (var scope = s.Factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.Bills.Single(b => b.Id == billId).Status = BillStatus.Paid;
                db.SaveChanges();
            }
            var paid = await admin.PostAsync($"/api/orders/{orderId}/complimentary", Json(Free(jamun)));
            Assert.Equal(HttpStatusCode.Conflict, paid.StatusCode);
            Assert.Equal("paid", (await Read(paid)).GetProperty("code").GetString());

            var (other, otherJamun, _) = await Place(s);
            Assert.Equal(HttpStatusCode.NotFound, (await As(s.Factory, "admin", tenant: 2).PostAsync($"/api/orders/{other}/complimentary", Json(Free(otherJamun)))).StatusCode);
        }

        [Fact]
        public async Task DayReport_CountsTheFreeDish_AndShowsTheComplimentaryValue()
        {
            var s = Build();
            var (orderId, jamun, _) = await Place(s);
            var manager = As(s.Factory, "manager");
            Assert.Equal(HttpStatusCode.OK, (await manager.PostAsync($"/api/orders/{orderId}/complimentary", Json(Free(jamun)))).StatusCode);
            var bill = await Read(await manager.PostAsync($"/api/orders/{orderId}/bill", Json(new { })));
            var day = await Read(await manager.GetAsync($"/api/reports/day?date={bill.GetProperty("businessDate").GetString()}"));
            Assert.Equal(60m, day.GetProperty("complimentaryValue").GetDecimal());
            var row = day.GetProperty("items").EnumerateArray().Single(i => i.GetProperty("itemName").GetString() == "Gulab Jamun");
            Assert.Equal(1, row.GetProperty("quantity").GetInt32());
            Assert.Equal(0m, row.GetProperty("amount").GetDecimal());
        }

        private static async Task<string> AddStaff(WebApplicationFactory<Program> f, string email, string name, string role)
        {
            var response = await As(f, "admin").PostAsync("/api/staff", Json(new { email, displayName = name, role, password = GoodPassword, isDevice = false }));
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            return (await Read(response)).GetProperty("id").GetString()!;
        }
    }
}
