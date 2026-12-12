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
    // BILL1a1: the bill keeps the cashier who made it, the waiter who took a dine-in order and each dish's options,
    // copied when the bill is made (a reprint after a rename shows the original name).
    public class BillStaffNamesTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public BillStaffNamesTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private record Setup(WebApplicationFactory<Program> Factory, int TableId, int PizzaId, int ColaId);

        // Restaurant 1 (No GST) with a table and two items: Pizza 300 and Cola 60.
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
            var category = new MenuCategory { Name = "Mains", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var table = new RestaurantTable { TableNumber = "7", QRCodeString = "t1-7", SortOrder = 7 };
            db.RestaurantTables.Add(table);
            db.SaveChanges();
            var pizza = new MenuItem { Name = "Pizza", Price = 300m, Category = "Mains", CategoryId = category.Id, TaxRate = 5m };
            var cola = new MenuItem { Name = "Cola", Price = 60m, Category = "Mains", CategoryId = category.Id, TaxRate = 18m };
            db.MenuItems.AddRange(pizza, cola);
            db.SaveChanges();
            return new Setup(f, table.Id, pizza.Id, cola.Id);
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1", string? name = null)
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            if (name != null) client.DefaultRequestHeaders.Add("X-Test-Name", name);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static async Task<int> PlaceOrder(Setup s, HttpClient client, bool dineIn = true)
        {
            object body = dineIn
                ? new { table = s.TableId, items = new object[] { new { menuItemId = s.PizzaId, quantity = 2 }, new { menuItemId = s.ColaId, quantity = 1 } }, clientOrderId = Guid.NewGuid() }
                : new { orderType = "Takeaway", customerName = "Ravi", items = new object[] { new { menuItemId = s.PizzaId, quantity = 1 } }, clientOrderId = Guid.NewGuid() };
            var response = await client.PostAsync("/api/orders", Json(body));
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            return (await Read(response)).GetProperty("orderId").GetInt32();
        }

        // An order saved straight into the database (dine-in at the table), with the given waiter and dish options.
        private static int SaveOrder(Setup s, string? takenBy, string? pizzaOptions)
        {
            using var scope = s.Factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var order = new KitchenOrder
            {
                OrderType = OrderType.DineIn, TableId = s.TableId, TokenNumber = 4321, BusinessDate = DateOnly.FromDateTime(DateTime.UtcNow),
                Status = OrderStatus.Received, TakenBy = takenBy
            };
            order.Items.Add(new OrderItem { MenuItemId = s.PizzaId, ItemName = "Pizza (Large)", UnitPrice = 360m, Quantity = 1, Options = pizzaOptions });
            order.Items.Add(new OrderItem { MenuItemId = s.ColaId, ItemName = "Cola", UnitPrice = 60m, Quantity = 1 });
            db.KitchenOrders.Add(order);
            db.SaveChanges();
            return order.Id;
        }

        private static string? Text(JsonElement bill, string property) =>
            bill.GetProperty(property).ValueKind == JsonValueKind.Null ? null : bill.GetProperty(property).GetString();

        [Fact]
        public async Task DineInBill_StoresTheCashierAndTheWaiterWhoTookTheOrder()
        {
            var s = Build();
            using var f = s.Factory;
            var orderId = await PlaceOrder(s, As(f, "cashier", name: "Ravi Kumar"));

            var response = await As(f, "manager", name: "Asha Shah").PostAsync($"/api/orders/{orderId}/bill", Json(new { }));
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            var bill = await Read(response);

            Assert.Equal("Asha Shah", Text(bill, "cashierName"));
            Assert.Equal("Ravi Kumar", Text(bill, "waiterName"));
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var saved = await db.Bills.AsNoTracking().SingleAsync(b => b.KitchenOrderId == orderId);
            Assert.Equal("Asha Shah", saved.CashierName);
            Assert.Equal("Ravi Kumar", saved.WaiterName);
        }

        [Fact]
        public async Task Reprint_AfterTheStaffMemberIsRenamed_ShowsTheOriginalName()
        {
            var s = Build();
            using var f = s.Factory;
            var orderId = await PlaceOrder(s, As(f, "cashier", name: "Ravi Kumar"));
            var created = await Read(await As(f, "cashier", name: "Asha Shah").PostAsync($"/api/orders/{orderId}/bill", Json(new { })));
            var id = created.GetProperty("id").GetInt32();

            // The same cashier now signs in under a new name and prints the bill again.
            var renamed = As(f, "cashier", name: "Asha Patel");
            var again = await Read(await renamed.GetAsync($"/api/bills/{id}"));
            Assert.Equal("Asha Shah", Text(again, "cashierName"));
            Assert.Equal("Ravi Kumar", Text(again, "waiterName"));
            var printed = await renamed.PostAsync($"/api/bills/{id}/printed", Json(new { }));
            Assert.Equal(HttpStatusCode.OK, printed.StatusCode);
            var third = await Read(await renamed.GetAsync($"/api/bills/{id}"));
            Assert.Equal("Asha Shah", Text(third, "cashierName"));
        }

        [Fact]
        public async Task TakeawayBill_HasNoWaiter_AndNoDisplayNameMeansNoCashierName()
        {
            var s = Build();
            using var f = s.Factory;
            var orderId = await PlaceOrder(s, As(f, "cashier", name: "Ravi Kumar"), dineIn: false);

            var bill = await Read(await As(f, "cashier").PostAsync($"/api/orders/{orderId}/bill", Json(new { })));

            Assert.Null(Text(bill, "waiterName"));
            Assert.Null(Text(bill, "cashierName"));
        }

        [Fact]
        public async Task BlankName_IsNotStored_AndALongNameIsCutTo100Characters()
        {
            var s = Build();
            using var f = s.Factory;
            var longName = new string('A', 150);
            var orderId = SaveOrder(s, "   ", null);

            var bill = await Read(await As(f, "cashier", name: longName).PostAsync($"/api/orders/{orderId}/bill", Json(new { })));

            Assert.Equal(new string('A', 100), Text(bill, "cashierName"));
            Assert.Null(Text(bill, "waiterName"));
            Assert.Null(BillService.StaffNameOnBill(" "));
            Assert.Equal("Asha", BillService.StaffNameOnBill("  Asha  "));
        }

        [Fact]
        public async Task QrGuestOrder_HasNoWaiterName()
        {
            var s = Build();
            using var f = s.Factory;
            var orderId = SaveOrder(s, BillService.QrGuestTakenBy, null);

            var bill = await Read(await As(f, "cashier", name: "Asha Shah").PostAsync($"/api/orders/{orderId}/bill", Json(new { })));

            Assert.Null(Text(bill, "waiterName"));
            Assert.Equal("Asha Shah", Text(bill, "cashierName"));
        }

        [Fact]
        public async Task DishOptions_AreStoredOnTheBillLine_AndTheItemNameIsUnchanged()
        {
            var s = Build();
            using var f = s.Factory;
            var orderId = SaveOrder(s, "Ravi Kumar", "Extra cheese, Crust: Thin");

            var bill = await Read(await As(f, "cashier").PostAsync($"/api/orders/{orderId}/bill", Json(new { })));

            var lines = bill.GetProperty("lines");
            Assert.Equal(2, lines.GetArrayLength());
            Assert.Equal("Pizza (Large) + Extra cheese, Crust: Thin", lines[0].GetProperty("itemName").GetString());
            Assert.Equal("Extra cheese, Crust: Thin", Text(lines[0], "options"));
            Assert.Equal("Cola", lines[1].GetProperty("itemName").GetString());
            Assert.Null(Text(lines[1], "options"));
            Assert.Equal("Ravi Kumar", Text(bill, "waiterName"));
        }

        [Fact]
        public async Task Waiter_CannotMakeABill_AndAnotherBusinessCannotBillOrReadIt()
        {
            var s = Build();
            using var f = s.Factory;
            var orderId = await PlaceOrder(s, As(f, "cashier", name: "Ravi Kumar"));

            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "waiter", name: "Ravi Kumar").PostAsync($"/api/orders/{orderId}/bill", Json(new { }))).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "manager", "2", "Other Owner").PostAsync($"/api/orders/{orderId}/bill", Json(new { }))).StatusCode);

            var bill = await Read(await As(f, "cashier", name: "Asha Shah").PostAsync($"/api/orders/{orderId}/bill", Json(new { })));
            var id = bill.GetProperty("id").GetInt32();
            var other = await As(f, "manager", "2", "Other Owner").GetAsync($"/api/bills/{id}");
            Assert.Equal(HttpStatusCode.NotFound, other.StatusCode);
            Assert.DoesNotContain("Asha Shah", await other.Content.ReadAsStringAsync());
        }
    }
}
