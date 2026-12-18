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
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // TBL1d (Mahesh, 18 Dec 2026): with the kitchen screen on, a bill paid before the kitchen marked the food served left
    // the order open, so Table view still showed Running with the amount before tax. The tile now shows Paid with the order,
    // and Customer left closes that order (the guests have gone) and frees the table.
    public class TableBoardPaidTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public TableBoardPaidTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private (WebApplicationFactory<Program> Factory, int TableId, int TeaId) Build()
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
            settings.TaxMode = TaxMode.None;
            settings.KitchenScreenEnabled = true;   // payment alone does not complete the order
            outlet.Settings = settings.ToJson();
            outlet.BusinessDayStartHour = TestBusinessDay.SafeStartHour(outlet.TimeZone, DateTime.UtcNow);
            var category = new MenuCategory { Name = "Drinks", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var table = new RestaurantTable { TableNumber = "P1", QRCodeString = "t1-p1", SortOrder = 100 };
            db.RestaurantTables.Add(table);
            db.SaveChanges();
            var tea = new MenuItem { Name = "Masala Tea", Price = 20m, Category = "Drinks", CategoryId = category.Id, TaxRate = 5m };
            db.MenuItems.Add(tea);
            db.SaveChanges();
            return (f, table.Id, tea.Id);
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role)
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", "1");
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static async Task<JsonElement> Board(HttpClient c, int tableId) =>
            (await Read(await c.GetAsync("/api/tables"))).EnumerateArray().Single(t => t.GetProperty("id").GetInt32() == tableId);

        private static async Task<int> Place(HttpClient c, int tableId, int teaId) =>
            (await Read(await c.PostAsync("/api/orders", Json(new
            {
                orderType = "DineIn", table = tableId, clientOrderId = Guid.NewGuid().ToString(),
                items = new[] { new { menuItemId = teaId, quantity = 2 } }
            })))).GetProperty("orderId").GetInt32();

        private static async Task<JsonElement> MakeBill(HttpClient c, int orderId) =>
            await Read(await c.PostAsync($"/api/orders/{orderId}/bill", Json(new { })));

        private static async Task Pay(HttpClient c, JsonElement bill)
        {
            var paid = await c.PostAsync($"/api/bills/{bill.GetProperty("id").GetInt32()}/payments",
                Json(new { method = "cash", amount = bill.GetProperty("total").GetDecimal(), version = bill.GetProperty("version").GetInt32() }));
            Assert.Equal(HttpStatusCode.OK, paid.StatusCode);
        }

        private static OrderStatus StatusOf(WebApplicationFactory<Program> f, int orderId)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return db.KitchenOrders.IgnoreQueryFilters().AsNoTracking().Single(o => o.Id == orderId).Status;
        }

        [Fact]
        public async Task TBL1d_PaidBeforeServed_ShowsPaid_WithTheOrder()
        {
            var (f, tableId, teaId) = Build();
            using var _ = f;
            var cashier = As(f, "cashier");
            var order = await Place(cashier, tableId, teaId);
            var bill = await MakeBill(cashier, order);
            Assert.Equal("Billed", (await Board(cashier, tableId)).GetProperty("status").GetString());

            await Pay(cashier, bill);
            Assert.Equal(OrderStatus.Received, StatusOf(f, order));   // the kitchen has not marked it yet
            var tile = await Board(cashier, tableId);
            Assert.Equal("Paid", tile.GetProperty("status").GetString());
            Assert.Equal(order, tile.GetProperty("orderId").GetInt32());
            Assert.Equal(JsonValueKind.Null, tile.GetProperty("amount").ValueKind);
        }

        [Fact]
        public async Task TBL1d_CustomerLeft_ClosesThePaidOrder_AndFreesTheTable()
        {
            var (f, tableId, teaId) = Build();
            using var _ = f;
            var cashier = As(f, "cashier");
            var order = await Place(cashier, tableId, teaId);
            await Pay(cashier, await MakeBill(cashier, order));

            Assert.Equal(HttpStatusCode.OK, (await As(f, "waiter").PostAsync($"/api/tables/{tableId}/clear", null)).StatusCode);
            Assert.Equal(OrderStatus.Completed, StatusOf(f, order));
            Assert.Equal("Free", (await Board(cashier, tableId)).GetProperty("status").GetString());
        }

        [Fact]
        public async Task TBL1d_Negative_PrintedButUnpaid_StaysBilled_AndCustomerLeftIsRefused()
        {
            var (f, tableId, teaId) = Build();
            using var _ = f;
            var cashier = As(f, "cashier");
            var order = await Place(cashier, tableId, teaId);
            await MakeBill(cashier, order);

            Assert.Equal(HttpStatusCode.Conflict, (await cashier.PostAsync($"/api/tables/{tableId}/clear", null)).StatusCode);
            Assert.Equal("Billed", (await Board(cashier, tableId)).GetProperty("status").GetString());
            Assert.NotEqual(OrderStatus.Completed, StatusOf(f, order));
        }

        [Fact]
        public async Task TBL1d_Negative_RunningWithoutBill_StaysRunning_AndCustomerLeftIsRefused()
        {
            var (f, tableId, teaId) = Build();
            using var _ = f;
            var cashier = As(f, "cashier");
            var order = await Place(cashier, tableId, teaId);

            Assert.Equal(HttpStatusCode.Conflict, (await cashier.PostAsync($"/api/tables/{tableId}/clear", null)).StatusCode);
            Assert.Equal("Occupied", (await Board(cashier, tableId)).GetProperty("status").GetString());
            Assert.Equal(OrderStatus.Received, StatusOf(f, order));
        }
    }
}
