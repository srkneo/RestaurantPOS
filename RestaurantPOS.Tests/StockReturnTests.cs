using System;
using System.Collections.Generic;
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
using Xunit;

namespace RestaurantPOS.Tests
{
    // ST5b: a credit note puts back exactly the stock its order's sale took (links and recipes), once; a voided bill keeps it.
    public class StockReturnTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public StockReturnTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private const string NoStock = "[\"tables\",\"credit-notes\"]";   // QA2b: credit notes have their own switch
        private const string WrongKind = "Choose purchase, used, waste or count.";

        private record Setup(WebApplicationFactory<Program> Factory, int TableId, int PaneerId, int MilkId, int CurdCupId, int ChaiId,
            int PaneerStockId, int MilkStockId, int CurdCupStockId);

        private record Sold(int OrderId, int BillId, int Version, decimal Total);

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
            outlet.BusinessDayStartHour = TestBusinessDay.SafeStartHour(outlet.TimeZone, DateTime.UtcNow);
            var category = new MenuCategory { Name = "St5b Dairy", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var table = new RestaurantTable { TableNumber = "S5B", QRCodeString = "st5b-" + Guid.NewGuid().ToString("N"), SortOrder = 51 };
            db.RestaurantTables.Add(table);
            var paneerStock = new StockItem { Name = "Paneer", Unit = "kg", Quantity = 2m };
            var milkStock = new StockItem { Name = "Milk", Unit = "l", Quantity = 10m };
            var curdCupStock = new StockItem { Name = "Curd cups", Unit = "pcs", Quantity = 20m };
            db.StockItems.AddRange(paneerStock, milkStock, curdCupStock);
            db.SaveChanges();
            var paneer = new MenuItem { Name = "Paneer", Price = 400m, Category = "St5b Dairy", CategoryId = category.Id, SellUnit = "kg" };
            var milk = new MenuItem { Name = "Milk", Price = 60m, Category = "St5b Dairy", CategoryId = category.Id, SellUnit = "litre" };
            var curdCup = new MenuItem { Name = "Curd cup", Price = 30m, Category = "St5b Dairy", CategoryId = category.Id };
            var chai = new MenuItem { Name = "Masala Chai", Price = 20m, Category = "St5b Dairy", CategoryId = category.Id };
            db.MenuItems.AddRange(paneer, milk, curdCup, chai);
            db.SaveChanges();
            db.StockLinks.AddRange(
                new StockLink { MenuItemId = paneer.Id, StockItemId = paneerStock.Id },
                new StockLink { MenuItemId = milk.Id, StockItemId = milkStock.Id },
                new StockLink { MenuItemId = curdCup.Id, StockItemId = curdCupStock.Id });
            db.RecipeLines.Add(new RecipeLine { MenuItemId = chai.Id, StockItemId = milkStock.Id, Quantity = 0.15m });
            db.SaveChanges();
            return new Setup(f, table.Id, paneer.Id, milk.Id, curdCup.Id, chai.Id, paneerStock.Id, milkStock.Id, curdCupStock.Id);
        }

        // Places the order on the table, marks it Ready then Completed (the sale takes stock) and bills it.
        private static async Task<Sold> SellAndBill(Setup s, params object[] items)
        {
            var cashier = As(s.Factory, "cashier");
            var placed = await cashier.PostAsync("/api/orders", Json(new { table = s.TableId, clientOrderId = Guid.NewGuid(), items }));
            Assert.Equal(HttpStatusCode.OK, placed.StatusCode);
            var orderId = (await Read(placed)).GetProperty("orderId").GetInt32();
            var admin = As(s.Factory, "admin");
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync($"/api/orders/{orderId}/status", Json(new { status = "Ready" }))).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync($"/api/orders/{orderId}/status", Json(new { status = "Completed" }))).StatusCode);
            var bill = await cashier.PostAsync($"/api/orders/{orderId}/bill", Json(new { }));
            Assert.Equal(HttpStatusCode.Created, bill.StatusCode);
            var body = await Read(bill);
            return new Sold(orderId, body.GetProperty("id").GetInt32(), body.GetProperty("version").GetInt32(), body.GetProperty("total").GetDecimal());
        }

        // Moves the bill to yesterday, as if it was made on an earlier day (credit notes are only for earlier days).
        private static void MoveToYesterday(WebApplicationFactory<Program> f, int billId)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var stored = db.Bills.IgnoreQueryFilters().Single(b => b.Id == billId);
            stored.BusinessDate = stored.BusinessDate.AddDays(-1);
            db.SaveChanges();
        }

        private static Task<HttpResponseMessage> CreditNote(Setup s, string role, int billId, int version, string? refundMethod = null) =>
            As(s.Factory, role).PostAsync($"/api/bills/{billId}/credit-note", Json(new { reason = "St5b returned", refundMethod, version }));

        private static decimal StockOf(Setup s, int stockId)
        {
            using var scope = s.Factory.Services.CreateScope();
            return scope.ServiceProvider.GetRequiredService<AppDbContext>().StockItems.IgnoreQueryFilters().AsNoTracking().Single(x => x.Id == stockId).Quantity;
        }

        private static List<StockMove> MovesOf(Setup s, int stockId, StockMoveKind kind)
        {
            using var scope = s.Factory.Services.CreateScope();
            return scope.ServiceProvider.GetRequiredService<AppDbContext>().StockMoves.IgnoreQueryFilters().AsNoTracking()
                .Where(m => m.StockItemId == stockId && m.Kind == kind).OrderBy(m => m.Id).ToList();
        }

        // Makes the order's moves look like a sale from before ST5b (no order id on them).
        private static void ClearOrderOnMoves(WebApplicationFactory<Program> f, int orderId)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            foreach (var m in db.StockMoves.IgnoreQueryFilters().Where(m => m.KitchenOrderId == orderId)) m.KitchenOrderId = null;
            db.SaveChanges();
        }

        private static void SetTenant(WebApplicationFactory<Program> f, int id, string? capabilities, string? plan = null)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = db.Tenants.IgnoreQueryFilters().Single(t => t.Id == id);
            tenant.Capabilities = capabilities;
            tenant.Plan = plan;
            db.SaveChanges();
        }

        private static int AddTenant(WebApplicationFactory<Program> f, string name, string? capabilities)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = new Tenant { Name = name, IsActive = true, Capabilities = capabilities };
            db.Tenants.Add(tenant);
            db.SaveChanges();
            return tenant.Id;
        }

        // Another business's Paneer (5 kg) with a Used move of 1 kg that carries the SAME order id as our sale; returns its stock id.
        private static int AddOtherStockWithUsedMove(WebApplicationFactory<Program> f, int tenantId, int orderId)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.CurrentTenantId = tenantId; // SaveChanges stamps TenantId from CurrentTenantId on new rows
            var stock = new StockItem { TenantId = tenantId, Name = "Paneer", Unit = "kg", Quantity = 5m };
            db.StockItems.Add(stock);
            db.SaveChanges();
            db.StockMoves.Add(new StockMove
            {
                TenantId = tenantId, StockItemId = stock.Id, Kind = StockMoveKind.Used, Change = -1m, QuantityAfter = 5m,
                Note = "Token 1", At = DateTime.UtcNow, KitchenOrderId = orderId
            });
            db.SaveChanges();
            return stock.Id;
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

        [Fact]
        public async Task SaleUsedMove_RemembersItsOrder()
        {
            var s = Build(); using var f = s.Factory;
            var sold = await SellAndBill(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.1m });
            var used = Assert.Single(MovesOf(s, s.PaneerStockId, StockMoveKind.Used));
            Assert.Equal(-0.1m, used.Change);
            Assert.Equal(sold.OrderId, used.KitchenOrderId);
        }

        [Fact]
        public async Task CreditNote_PutsBack100g()
        {
            var s = Build(); using var f = s.Factory;
            var sold = await SellAndBill(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.1m });
            Assert.Equal(1.9m, StockOf(s, s.PaneerStockId));
            MoveToYesterday(f, sold.BillId);
            Assert.Equal(HttpStatusCode.Created, (await CreditNote(s, "manager", sold.BillId, sold.Version)).StatusCode);
            Assert.Equal(2m, StockOf(s, s.PaneerStockId));
            var back = Assert.Single(MovesOf(s, s.PaneerStockId, StockMoveKind.Returned));
            Assert.Equal(0.1m, back.Change);
            Assert.Equal(2m, back.QuantityAfter);
            Assert.Equal(sold.OrderId, back.KitchenOrderId);
            Assert.StartsWith("Credit note", back.Note);
        }

        [Fact]
        public async Task CreditNote_PutsBackPiecesAndLitres()
        {
            var s = Build(); using var f = s.Factory;
            var sold = await SellAndBill(s, new { menuItemId = s.CurdCupId, quantity = 2 }, new { menuItemId = s.MilkId, quantity = 1, measure = 1.5m });
            Assert.Equal(18m, StockOf(s, s.CurdCupStockId));
            Assert.Equal(8.5m, StockOf(s, s.MilkStockId));
            MoveToYesterday(f, sold.BillId);
            Assert.Equal(HttpStatusCode.Created, (await CreditNote(s, "manager", sold.BillId, sold.Version)).StatusCode);
            Assert.Equal(20m, StockOf(s, s.CurdCupStockId));
            Assert.Equal(10m, StockOf(s, s.MilkStockId));
            Assert.Equal(new List<decimal> { 2m }, MovesOf(s, s.CurdCupStockId, StockMoveKind.Returned).Select(m => m.Change).ToList());
            Assert.Equal(new List<decimal> { 1.5m }, MovesOf(s, s.MilkStockId, StockMoveKind.Returned).Select(m => m.Change).ToList());
        }

        [Fact]
        public async Task CreditNote_PutsBackRecipeAmount()
        {
            var s = Build(); using var f = s.Factory;
            var sold = await SellAndBill(s, new { menuItemId = s.ChaiId, quantity = 2 });
            Assert.Equal(9.7m, StockOf(s, s.MilkStockId));
            MoveToYesterday(f, sold.BillId);
            Assert.Equal(HttpStatusCode.Created, (await CreditNote(s, "manager", sold.BillId, sold.Version)).StatusCode);
            Assert.Equal(10m, StockOf(s, s.MilkStockId));
            Assert.Equal(new List<decimal> { 0.3m }, MovesOf(s, s.MilkStockId, StockMoveKind.Returned).Select(m => m.Change).ToList());
        }

        [Fact]
        public async Task CreditNote_PaidByUpi_RefundsAndPutsStockBack()
        {
            var s = Build(); using var f = s.Factory;
            var sold = await SellAndBill(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.25m });
            var paid = await As(f, "cashier").PostAsync($"/api/bills/{sold.BillId}/payments", Json(new { method = "upi", amount = sold.Total, version = sold.Version }));
            Assert.Equal(HttpStatusCode.OK, paid.StatusCode);
            var version = (await Read(paid)).GetProperty("version").GetInt32();
            Assert.Equal(1.75m, StockOf(s, s.PaneerStockId));
            MoveToYesterday(f, sold.BillId);
            var created = await CreditNote(s, "manager", sold.BillId, version, "upi");
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            Assert.Equal(sold.Total, (await Read(created)).GetProperty("refundAmount").GetDecimal());
            Assert.Equal(2m, StockOf(s, s.PaneerStockId));
        }

        [Fact]
        public async Task SecondCreditNote_Conflict_PutsBackOnlyOnce()
        {
            var s = Build(); using var f = s.Factory;
            var sold = await SellAndBill(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.1m });
            MoveToYesterday(f, sold.BillId);
            Assert.Equal(HttpStatusCode.Created, (await CreditNote(s, "manager", sold.BillId, sold.Version)).StatusCode);
            Assert.Equal(HttpStatusCode.Conflict, (await CreditNote(s, "manager", sold.BillId, sold.Version + 1)).StatusCode);
            Assert.Equal(2m, StockOf(s, s.PaneerStockId));
            Assert.Single(MovesOf(s, s.PaneerStockId, StockMoveKind.Returned));
        }

        [Fact]
        public async Task TodaysBill_CreditNoteRefused_StockStays()
        {
            var s = Build(); using var f = s.Factory;
            var sold = await SellAndBill(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.1m });
            var refused = await CreditNote(s, "manager", sold.BillId, sold.Version);
            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
            Assert.Contains("Void it instead", await refused.Content.ReadAsStringAsync());
            Assert.Equal(1.9m, StockOf(s, s.PaneerStockId));
            Assert.Empty(MovesOf(s, s.PaneerStockId, StockMoveKind.Returned));
        }

        [Fact]
        public async Task CashierWithoutPin_Gets403_StockStays()
        {
            var s = Build(); using var f = s.Factory;
            var sold = await SellAndBill(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.1m });
            MoveToYesterday(f, sold.BillId);
            Assert.Equal(HttpStatusCode.Forbidden, (await CreditNote(s, "cashier", sold.BillId, sold.Version)).StatusCode);
            Assert.Equal(1.9m, StockOf(s, s.PaneerStockId));
            Assert.Empty(MovesOf(s, s.PaneerStockId, StockMoveKind.Returned));
        }

        [Fact]
        public async Task VoidedBill_KeepsStock()
        {
            var s = Build(); using var f = s.Factory;
            var sold = await SellAndBill(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.1m });
            var voided = await As(f, "manager").PostAsync($"/api/bills/{sold.BillId}/void", Json(new { reason = "St5b void", version = sold.Version }));
            Assert.Equal(HttpStatusCode.OK, voided.StatusCode);
            Assert.Equal(1.9m, StockOf(s, s.PaneerStockId));
            Assert.Empty(MovesOf(s, s.PaneerStockId, StockMoveKind.Returned));
        }

        [Fact]
        public async Task StockOff_CreditNote_PutsNothingBack()
        {
            var s = Build(); using var f = s.Factory;
            SetTenant(f, 1, NoStock);
            var sold = await SellAndBill(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.1m });
            Assert.Equal(2m, StockOf(s, s.PaneerStockId));
            MoveToYesterday(f, sold.BillId);
            Assert.Equal(HttpStatusCode.Created, (await CreditNote(s, "manager", sold.BillId, sold.Version)).StatusCode);
            Assert.Equal(2m, StockOf(s, s.PaneerStockId));
            Assert.Empty(MovesOf(s, s.PaneerStockId, StockMoveKind.Used));
            Assert.Empty(MovesOf(s, s.PaneerStockId, StockMoveKind.Returned));
        }

        [Fact]
        public async Task SaleFromBeforeThisChange_NothingPutBack()
        {
            var s = Build(); using var f = s.Factory;
            var sold = await SellAndBill(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.1m });
            ClearOrderOnMoves(f, sold.OrderId);
            MoveToYesterday(f, sold.BillId);
            Assert.Equal(HttpStatusCode.Created, (await CreditNote(s, "manager", sold.BillId, sold.Version)).StatusCode);
            Assert.Equal(1.9m, StockOf(s, s.PaneerStockId));
            Assert.Empty(MovesOf(s, s.PaneerStockId, StockMoveKind.Returned));
        }

        [Fact]
        public async Task AnotherBusinessMoveWithSameOrderId_NeverTouched()
        {
            var s = Build(); using var f = s.Factory;
            var sold = await SellAndBill(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.1m });
            var otherTenantId = AddTenant(f, "St5b Other Dairy", null);
            var otherStockId = AddOtherStockWithUsedMove(f, otherTenantId, sold.OrderId);
            MoveToYesterday(f, sold.BillId);
            Assert.Equal(HttpStatusCode.Created, (await CreditNote(s, "manager", sold.BillId, sold.Version)).StatusCode);
            Assert.Equal(2m, StockOf(s, s.PaneerStockId));
            Assert.Equal(5m, StockOf(s, otherStockId));
            Assert.Empty(MovesOf(s, otherStockId, StockMoveKind.Returned));
        }

        [Fact]
        public async Task ReturnedKindByHand_Refused()
        {
            var s = Build(); using var f = s.Factory;
            var res = await As(f, "admin").PostAsync($"/api/stock/{s.PaneerStockId}/moves", Json(new { kind = "Returned", quantity = 1m }));
            Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
            Assert.Contains(WrongKind, await res.Content.ReadAsStringAsync());
            Assert.Equal(2m, StockOf(s, s.PaneerStockId));
            Assert.Empty(MovesOf(s, s.PaneerStockId, StockMoveKind.Returned));
        }

        [Fact]
        public async Task StockReport_UsedIsNetAfterCreditNote()
        {
            var s = Build(); using var f = s.Factory;
            var sold = await SellAndBill(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.1m });
            MoveToYesterday(f, sold.BillId);
            Assert.Equal(HttpStatusCode.Created, (await CreditNote(s, "manager", sold.BillId, sold.Version)).StatusCode);
            var from = DateTime.UtcNow.AddDays(-2).ToString("yyyy-MM-dd");
            var to = DateTime.UtcNow.AddDays(1).ToString("yyyy-MM-dd");
            var report = await As(f, "manager").GetAsync($"/api/stock/report?from={from}&to={to}");
            Assert.Equal(HttpStatusCode.OK, report.StatusCode);
            var line = (await Read(report)).GetProperty("items").EnumerateArray().Single(i => i.GetProperty("id").GetInt32() == s.PaneerStockId);
            Assert.Equal(0m, line.GetProperty("used").GetDecimal());
        }

        [Fact]
        public async Task History_ShowsReturnedMove()
        {
            var s = Build(); using var f = s.Factory;
            var sold = await SellAndBill(s, new { menuItemId = s.PaneerId, quantity = 1, measure = 0.1m });
            MoveToYesterday(f, sold.BillId);
            Assert.Equal(HttpStatusCode.Created, (await CreditNote(s, "manager", sold.BillId, sold.Version)).StatusCode);
            var res = await As(f, "admin").GetAsync($"/api/stock/{s.PaneerStockId}/moves");
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var moves = (await Read(res)).EnumerateArray().ToList();
            Assert.Contains(moves, m => m.GetProperty("kind").GetString() == "Returned" && m.GetProperty("change").GetDecimal() == 0.1m);
        }
    }
}
