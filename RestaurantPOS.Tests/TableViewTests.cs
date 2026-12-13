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
    // TBL1a (Mahesh, 13 Dec 2026): tables have an optional floor or section, and the table board shows each table's
    // section and the running amount of its open order (the bill total once the bill is printed).
    public class TableViewTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public TableViewTests(WebApplicationFactory<Program> factory)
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
            outlet.Settings = settings.ToJson();
            var category = new MenuCategory { Name = "Drinks", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var table = new RestaurantTable { TableNumber = "V1", QRCodeString = "t1-v1", SortOrder = 100 };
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

        private static async Task<JsonElement> BoardRow(WebApplicationFactory<Program> f, int tableId)
        {
            var response = await As(f, "cashier").GetAsync("/api/tables");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            return (await Read(response)).EnumerateArray().Single(t => t.GetProperty("id").GetInt32() == tableId);
        }

        private static async Task<JsonElement> AdminRow(WebApplicationFactory<Program> f, int tableId)
        {
            var response = await As(f, "admin").GetAsync("/api/admin/tables");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            return (await Read(response)).EnumerateArray().Single(t => t.GetProperty("id").GetInt32() == tableId);
        }

        private static async Task<int> AddTable(WebApplicationFactory<Program> f, string number, string? section)
        {
            var response = await As(f, "admin").PostAsync("/api/admin/tables", Json(new { tableNumber = number, isActive = true, sortOrder = 30, section }));
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            return (await Read(response)).GetProperty("id").GetInt32();
        }

        private static async Task<JsonElement> Place(WebApplicationFactory<Program> f, int tableId, int itemId, int quantity)
        {
            var response = await As(f, "cashier").PostAsync("/api/orders", Json(new
            {
                orderType = "DineIn", table = tableId, clientOrderId = Guid.NewGuid().ToString(),
                items = new[] { new { menuItemId = itemId, quantity } }
            }));
            Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync());
            return await Read(response);
        }

        [Fact]
        public async Task Section_IsSavedTrimmed_AndShowsOnTheAdminListAndTheBoard()
        {
            var (f, _, _) = Build();
            using var _f = f;
            var created = await As(f, "admin").PostAsync("/api/admin/tables", Json(new { tableNumber = "G7", isActive = true, sortOrder = 5, section = "  Ground Floor  " }));
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            var body = await Read(created);
            Assert.Equal("Ground Floor", body.GetProperty("section").GetString());
            var id = body.GetProperty("id").GetInt32();

            Assert.Equal("Ground Floor", (await AdminRow(f, id)).GetProperty("section").GetString());
            Assert.Equal("Ground Floor", (await BoardRow(f, id)).GetProperty("section").GetString());

            var moved = await As(f, "manager").PutAsync($"/api/admin/tables/{id}", Json(new { tableNumber = "G7", isActive = true, sortOrder = 5, section = "Party Hall" }));
            Assert.Equal(HttpStatusCode.OK, moved.StatusCode);
            Assert.Equal("Party Hall", (await Read(moved)).GetProperty("section").GetString());
            Assert.Equal("Party Hall", (await BoardRow(f, id)).GetProperty("section").GetString());
        }

        [Fact]
        public async Task Section_LongerThan40_IsRefused_40IsAccepted()
        {
            var (f, tableId, _) = Build();
            using var _f = f;
            var admin = As(f, "admin");
            var tooLong = await admin.PostAsync("/api/admin/tables", Json(new { tableNumber = "L1", isActive = true, sortOrder = 1, section = new string('a', 41) }));
            Assert.Equal(HttpStatusCode.BadRequest, tooLong.StatusCode);
            Assert.Contains("section", await tooLong.Content.ReadAsStringAsync());

            var renameTooLong = await admin.PutAsync($"/api/admin/tables/{tableId}", Json(new { tableNumber = "V1", isActive = true, sortOrder = 100, section = new string('b', 41) }));
            Assert.Equal(HttpStatusCode.BadRequest, renameTooLong.StatusCode);
            Assert.Equal(JsonValueKind.Null, (await AdminRow(f, tableId)).GetProperty("section").ValueKind);

            var exactly40 = await admin.PostAsync("/api/admin/tables", Json(new { tableNumber = "L2", isActive = true, sortOrder = 1, section = new string('c', 40) }));
            Assert.Equal(HttpStatusCode.Created, exactly40.StatusCode);
            Assert.Equal(new string('c', 40), (await Read(exactly40)).GetProperty("section").GetString());
        }

        [Fact]
        public async Task Section_EmptyOrSpaces_IsNoSection_AndLeavingItOutClearsIt()
        {
            var (f, _, _) = Build();
            using var _f = f;
            var blank = await AddTable(f, "B1", "   ");
            Assert.Equal(JsonValueKind.Null, (await AdminRow(f, blank)).GetProperty("section").ValueKind);
            Assert.Equal(JsonValueKind.Null, (await BoardRow(f, blank)).GetProperty("section").ValueKind);

            var id = await AddTable(f, "B2", "Terrace");
            var cleared = await As(f, "admin").PutAsync($"/api/admin/tables/{id}", Json(new { tableNumber = "B2", isActive = true, sortOrder = 30 }));
            Assert.Equal(HttpStatusCode.OK, cleared.StatusCode);
            Assert.Equal(JsonValueKind.Null, (await BoardRow(f, id)).GetProperty("section").ValueKind);
        }

        [Fact]
        public async Task OnlyOwnerAndManager_SetASection_AndAnotherBusinessCannot()
        {
            var (f, tableId, _) = Build();
            using var _f = f;
            var cashier = await As(f, "cashier").PutAsync($"/api/admin/tables/{tableId}", Json(new { tableNumber = "V1", isActive = true, sortOrder = 100, section = "Roof" }));
            var waiter = await As(f, "waiter").PostAsync("/api/admin/tables", Json(new { tableNumber = "W1", isActive = true, sortOrder = 1, section = "Roof" }));
            var otherBusiness = await As(f, "admin", "2").PutAsync($"/api/admin/tables/{tableId}", Json(new { tableNumber = "V1", isActive = true, sortOrder = 100, section = "Roof" }));
            Assert.Equal(HttpStatusCode.Forbidden, cashier.StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, waiter.StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, otherBusiness.StatusCode);
            Assert.Equal(JsonValueKind.Null, (await AdminRow(f, tableId)).GetProperty("section").ValueKind);
        }

        [Fact]
        public async Task Board_ShowsRunningAmount_ThenTheBillTotal_AndNoAmountWhenFreeOrPaid()
        {
            var (f, tableId, teaId) = Build();
            using var _f = f;
            var cashier = As(f, "cashier");

            var free = await BoardRow(f, tableId);
            Assert.Equal("Free", free.GetProperty("status").GetString());
            Assert.Equal(JsonValueKind.Null, free.GetProperty("amount").ValueKind);

            var placed = await Place(f, tableId, teaId, 2);
            var orderId = placed.GetProperty("orderId").GetInt32();
            var row = await BoardRow(f, tableId);
            Assert.Equal("Occupied", row.GetProperty("status").GetString());
            Assert.Equal(40m, row.GetProperty("amount").GetDecimal());

            // A second round on the same table adds to the amount.
            var added = await cashier.PostAsync($"/api/orders/{orderId}/add-items",
                Json(new { items = new[] { new { menuItemId = teaId, quantity = 1 } }, version = row.GetProperty("orderVersion").GetInt32() }));
            Assert.Equal(HttpStatusCode.OK, added.StatusCode);
            Assert.Equal(60m, (await BoardRow(f, tableId)).GetProperty("amount").GetDecimal());

            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").PutAsync($"/api/orders/{orderId}/status", Json(new { status = "Ready" }))).StatusCode);
            var billResponse = await cashier.PostAsync($"/api/orders/{orderId}/bill", Json(new { }));
            Assert.Equal(HttpStatusCode.Created, billResponse.StatusCode);
            var bill = await Read(billResponse);
            row = await BoardRow(f, tableId);
            Assert.Equal("Billed", row.GetProperty("status").GetString());
            Assert.Equal(bill.GetProperty("total").GetDecimal(), row.GetProperty("amount").GetDecimal());

            var paid = await cashier.PostAsync($"/api/bills/{bill.GetProperty("id").GetInt32()}/payments",
                Json(new { method = "cash", amount = bill.GetProperty("total").GetDecimal(), version = bill.GetProperty("version").GetInt32() }));
            Assert.Equal(HttpStatusCode.OK, paid.StatusCode);
            row = await BoardRow(f, tableId);
            Assert.Equal("Paid", row.GetProperty("status").GetString());
            Assert.Equal(JsonValueKind.Null, row.GetProperty("amount").ValueKind);
        }

        [Fact]
        public async Task Board_EachTableShowsOnlyItsOwnOrdersAmount()
        {
            var (f, tableId, teaId) = Build();
            using var _f = f;
            var other = await AddTable(f, "V2", "Basement");
            await Place(f, tableId, teaId, 1);
            await Place(f, other, teaId, 3);

            Assert.Equal(20m, (await BoardRow(f, tableId)).GetProperty("amount").GetDecimal());
            var second = await BoardRow(f, other);
            Assert.Equal(60m, second.GetProperty("amount").GetDecimal());
            Assert.Equal("Basement", second.GetProperty("section").GetString());
        }
    }
}
