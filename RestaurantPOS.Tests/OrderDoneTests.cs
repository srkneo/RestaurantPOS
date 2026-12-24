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
    // DONE1 (Mahesh, 18 Dec 2026): after payment the cashier finishes the order from the bill window, printed or not:
    // POST /api/orders/{id}/done completes a paid order and frees its dine-in table.
    public class OrderDoneTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public OrderDoneTests(WebApplicationFactory<Program> factory)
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
            var table = new RestaurantTable { TableNumber = "D1", QRCodeString = "t1-d1", SortOrder = 100 };
            db.RestaurantTables.Add(table);
            db.SaveChanges();
            var tea = new MenuItem { Name = "Masala Tea", Price = 20m, Category = "Drinks", CategoryId = category.Id, TaxRate = 5m };
            db.MenuItems.Add(tea);
            db.SaveChanges();
            return (f, table.Id, tea.Id);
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

        private static async Task<int> Place(HttpClient c, int? tableId, int teaId) =>
            (await Read(await c.PostAsync("/api/orders", Json(tableId is { } t
                ? new { orderType = "DineIn", table = (int?)t, customerName = (string?)null, clientOrderId = Guid.NewGuid().ToString(), items = new[] { new { menuItemId = teaId, quantity = 2 } } }
                : new { orderType = "Takeaway", table = (int?)null, customerName = (string?)"Ravi", clientOrderId = Guid.NewGuid().ToString(), items = new[] { new { menuItemId = teaId, quantity = 2 } } }))))
            .GetProperty("orderId").GetInt32();

        private static async Task<JsonElement> MakeBill(HttpClient c, int orderId) =>
            await Read(await c.PostAsync($"/api/orders/{orderId}/bill", Json(new { })));

        private static async Task Pay(HttpClient c, JsonElement bill)
        {
            var paid = await c.PostAsync($"/api/bills/{bill.GetProperty("id").GetInt32()}/payments",
                Json(new { method = "cash", amount = bill.GetProperty("total").GetDecimal(), version = bill.GetProperty("version").GetInt32() }));
            Assert.Equal(HttpStatusCode.OK, paid.StatusCode);
        }

        private static (OrderStatus Status, DateTime? FreedAt) State(WebApplicationFactory<Program> f, int orderId)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var o = db.KitchenOrders.IgnoreQueryFilters().AsNoTracking().Single(x => x.Id == orderId);
            return (o.Status, o.TableFreedAt);
        }

        private static async Task<string?> TableStatus(HttpClient c, int tableId) =>
            (await Read(await c.GetAsync("/api/tables"))).EnumerateArray().Single(t => t.GetProperty("id").GetInt32() == tableId).GetProperty("status").GetString();

        [Fact]
        public async Task DONE1_PaidTakeaway_IsDone_WithoutPrinting()
        {
            var (f, _, teaId) = Build();
            using var __ = f;
            var cashier = As(f, "cashier");
            var order = await Place(cashier, null, teaId);
            await Pay(cashier, await MakeBill(cashier, order));
            Assert.Equal(OrderStatus.Received, State(f, order).Status);

            Assert.Equal(HttpStatusCode.OK, (await cashier.PostAsync($"/api/orders/{order}/done", null)).StatusCode);
            Assert.Equal(OrderStatus.Completed, State(f, order).Status);
            // Twice is fine (another till pressed it too).
            Assert.Equal(HttpStatusCode.OK, (await cashier.PostAsync($"/api/orders/{order}/done", null)).StatusCode);
        }

        [Fact]
        public async Task DONE1_PaidDineIn_IsDone_AndTheTableIsFree()
        {
            var (f, tableId, teaId) = Build();
            using var __ = f;
            var cashier = As(f, "cashier");
            var order = await Place(cashier, tableId, teaId);
            await Pay(cashier, await MakeBill(cashier, order));
            Assert.Equal("Paid", await TableStatus(cashier, tableId));

            Assert.Equal(HttpStatusCode.OK, (await As(f, "manager").PostAsync($"/api/orders/{order}/done", null)).StatusCode);
            var (status, freedAt) = State(f, order);
            Assert.Equal(OrderStatus.Completed, status);
            Assert.NotNull(freedAt);
            Assert.Equal("Free", await TableStatus(cashier, tableId));
        }

        // DUE2 (owner, 24 Dec 2026): a bill on due is not paid, but the guests leave: the table must become free.
        private static void PutOnDue(WebApplicationFactory<Program> f, JsonElement bill)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var saved = db.Bills.IgnoreQueryFilters().Single(b => b.Id == bill.GetProperty("id").GetInt32());
            saved.DueCustomerId = 4;
            saved.DueAt = DateTime.UtcNow;
            db.SaveChanges();
        }

        [Fact]
        public async Task DUE2_BillOnDue_TheGuestsLeave_AndTheTableIsFree()
        {
            var (f, tableId, teaId) = Build();
            using var __ = f;
            var cashier = As(f, "cashier");
            var order = await Place(cashier, tableId, teaId);
            var bill = await MakeBill(cashier, order);
            Assert.Equal("Billed", await TableStatus(cashier, tableId));
            PutOnDue(f, bill);
            Assert.Equal("Paid", await TableStatus(cashier, tableId));

            Assert.Equal(HttpStatusCode.OK, (await cashier.PostAsync($"/api/orders/{order}/done", null)).StatusCode);
            Assert.Equal(OrderStatus.Completed, State(f, order).Status);
            Assert.Equal("Free", await TableStatus(cashier, tableId));
            Assert.Equal(BillStatus.Unpaid, Bill(f, bill).Status); // still owed
        }

        [Fact]
        public async Task DUE2_CustomerLeftOnTheTableView_FreesTheTableOfABillOnDue()
        {
            var (f, tableId, teaId) = Build();
            using var __ = f;
            var cashier = As(f, "cashier");
            var order = await Place(cashier, tableId, teaId);
            PutOnDue(f, await MakeBill(cashier, order));
            Assert.Equal(HttpStatusCode.OK, (await cashier.PostAsync($"/api/tables/{tableId}/clear", null)).StatusCode);
            Assert.Equal(OrderStatus.Completed, State(f, order).Status);
            Assert.Equal("Free", await TableStatus(cashier, tableId));
        }

        private static Bill Bill(WebApplicationFactory<Program> f, JsonElement bill)
        {
            using var scope = f.Services.CreateScope();
            return scope.ServiceProvider.GetRequiredService<AppDbContext>().Bills.IgnoreQueryFilters().Single(b => b.Id == bill.GetProperty("id").GetInt32());
        }

        [Fact]
        public async Task DONE1_Negative_UnpaidOrNoBill_IsRefused()
        {
            var (f, tableId, teaId) = Build();
            using var __ = f;
            var cashier = As(f, "cashier");
            var noBill = await Place(cashier, tableId, teaId);
            var refused = await cashier.PostAsync($"/api/orders/{noBill}/done", null);
            Assert.Equal(HttpStatusCode.Conflict, refused.StatusCode);
            Assert.Equal("Take the payment first.", (await Read(refused)).GetProperty("message").GetString());

            await MakeBill(cashier, noBill);
            Assert.Equal(HttpStatusCode.Conflict, (await cashier.PostAsync($"/api/orders/{noBill}/done", null)).StatusCode);
            Assert.Equal(OrderStatus.Received, State(f, noBill).Status);
            Assert.Equal("Billed", await TableStatus(cashier, tableId));
        }

        [Fact]
        public async Task DONE1_Negative_WaiterKitchenUnknownAndOtherBusiness_AreRefused()
        {
            var (f, _, teaId) = Build();
            using var __ = f;
            var cashier = As(f, "cashier");
            var order = await Place(cashier, null, teaId);
            await Pay(cashier, await MakeBill(cashier, order));

            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "waiter").PostAsync($"/api/orders/{order}/done", null)).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "kitchen").PostAsync($"/api/orders/{order}/done", null)).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await cashier.PostAsync("/api/orders/999999/done", null)).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "cashier", "2").PostAsync($"/api/orders/{order}/done", null)).StatusCode);
            Assert.Equal(OrderStatus.Received, State(f, order).Status);
        }
    }
}
