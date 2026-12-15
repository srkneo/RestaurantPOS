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
    // MOVE1a: moving a KOT round or some items to another table.
    public class MoveItemsTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public MoveItemsTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private record Setup(WebApplicationFactory<Program> Factory, int[] Tables, int NaanId, int TeaId);

        // No-GST restaurant with three tables, Butter Naan 40 and Tea 20.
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
            var settings = outlet.GetSettings();
            settings.TaxMode = TaxMode.None;
            outlet.Settings = settings.ToJson();
            var category = new MenuCategory { Name = "Mains", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var tables = new[] { "M1", "M2", "M3" }.Select((n, i) => new RestaurantTable { TableNumber = n, QRCodeString = "t1-" + n, SortOrder = 50 + i }).ToList();
            db.RestaurantTables.AddRange(tables);
            db.SaveChanges();
            var naan = new MenuItem { Name = "Butter Naan", Price = 40m, Category = "Mains", CategoryId = category.Id, TaxRate = 5m };
            var tea = new MenuItem { Name = "Tea", Price = 20m, Category = "Mains", CategoryId = category.Id, TaxRate = 5m };
            db.MenuItems.AddRange(naan, tea);
            db.SaveChanges();
            return new Setup(f, tables.Select(t => t.Id).ToArray(), naan.Id, tea.Id);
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

        private static Task<HttpResponseMessage> Move(HttpClient client, int id, object body) =>
            client.PostAsync($"/api/orders/{id}/move-items", Json(body));

        private static async Task<JsonElement> Get(Setup s, int id) => await Read(await As(s.Factory, "cashier").GetAsync($"/api/orders/{id}"));

        private static int LineId(JsonElement order, string name) =>
            order.GetProperty("items").EnumerateArray().Single(l => l.GetProperty("itemName").GetString() == name).GetProperty("id").GetInt32();

        // Table 1 has round 1 (2 naan) and round 2 (1 tea).
        private static async Task<(int Id, int Version)> TwoRounds(Setup s, int tableId)
        {
            var a = await Place(s, tableId, (s.NaanId, 2));
            var added = await As(s.Factory, "cashier").PostAsync($"/api/orders/{a.Id}/add-items",
                Json(new { items = new[] { new { menuItemId = s.TeaId, quantity = 1 } }, version = a.Version }));
            Assert.Equal(HttpStatusCode.OK, added.StatusCode);
            return (a.Id, (await Read(added)).GetProperty("version").GetInt32());
        }

        [Fact]
        public async Task OneRound_JoinsTheBusyTablesOrder_AsANewRound()
        {
            var s = Build();
            using var f = s.Factory;
            var a = await TwoRounds(s, s.Tables[0]);
            var b = await Place(s, s.Tables[1], (s.NaanId, 1));

            var moved = await Move(As(f, "cashier"), a.Id, new { targetTableId = s.Tables[1], version = a.Version, round = 2 });
            Assert.Equal(HttpStatusCode.OK, moved.StatusCode);
            var body = await Read(moved);
            var target = body.GetProperty("target");
            Assert.Equal(b.Id, target.GetProperty("id").GetInt32());
            Assert.Equal(b.Token, target.GetProperty("tokenNumber").GetInt32());
            var tea = target.GetProperty("items").EnumerateArray().Single(l => l.GetProperty("itemName").GetString() == "Tea");
            Assert.Equal(2, tea.GetProperty("round").GetInt32());
            Assert.Equal(1, tea.GetProperty("quantity").GetInt32());
            Assert.Equal(b.Version + 1, target.GetProperty("version").GetInt32());

            var source = body.GetProperty("source");
            Assert.NotEqual("Cancelled", source.GetProperty("status").GetString());
            Assert.Equal(a.Version + 1, source.GetProperty("version").GetInt32());
            var left = Assert.Single(source.GetProperty("items").EnumerateArray());
            Assert.Equal("Butter Naan", left.GetProperty("itemName").GetString());

            var cashier = As(f, "cashier");
            Assert.Equal(80m, (await Read(await cashier.PostAsync($"/api/orders/{a.Id}/bill", Json(new { })))).GetProperty("total").GetDecimal());
            Assert.Equal(60m, (await Read(await cashier.PostAsync($"/api/orders/{b.Id}/bill", Json(new { })))).GetProperty("total").GetDecimal());

            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var log = db.AuditLogs.IgnoreQueryFilters().Single(l => l.Action == "Move items");
            Assert.Equal(a.Id.ToString(), log.EntityId);
            Assert.Contains("Tea", log.Details);
        }

        [Fact]
        public async Task TwoOfFiveItems_StartANewOrder_OnAFreeTable()
        {
            var s = Build();
            using var f = s.Factory;
            var a = await Place(s, s.Tables[0], (s.NaanId, 5));
            var line = LineId(await Get(s, a.Id), "Butter Naan");

            var moved = await Move(As(f, "waiter"), a.Id, new { targetTableId = s.Tables[2], version = a.Version, lines = new[] { new { orderItemId = line, quantity = 2 } } });
            Assert.Equal(HttpStatusCode.OK, moved.StatusCode);
            var target = (await Read(moved)).GetProperty("target");
            Assert.NotEqual(a.Token, target.GetProperty("tokenNumber").GetInt32());
            Assert.Equal(s.Tables[2], target.GetProperty("tableId").GetInt32());
            Assert.Equal("DineIn", target.GetProperty("orderType").GetString());
            var item = Assert.Single(target.GetProperty("items").EnumerateArray());
            Assert.Equal(2, item.GetProperty("quantity").GetInt32());
            Assert.Equal(1, item.GetProperty("round").GetInt32());

            Assert.Equal(3, Assert.Single((await Get(s, a.Id)).GetProperty("items").EnumerateArray()).GetProperty("quantity").GetInt32());
            var cashier = As(f, "cashier");
            Assert.Equal(120m, (await Read(await cashier.PostAsync($"/api/orders/{a.Id}/bill", Json(new { })))).GetProperty("total").GetDecimal());
            Assert.Equal(80m, (await Read(await cashier.PostAsync($"/api/orders/{target.GetProperty("id").GetInt32()}/bill", Json(new { })))).GetProperty("total").GetDecimal());
        }

        [Fact]
        public async Task MovingEverything_ClosesTheSource_AndFreesItsTable()
        {
            var s = Build();
            using var f = s.Factory;
            var a = await Place(s, s.Tables[0], (s.NaanId, 1), (s.TeaId, 2));
            var order = await Get(s, a.Id);
            var lines = new[] { new { orderItemId = LineId(order, "Butter Naan"), quantity = 1 }, new { orderItemId = LineId(order, "Tea"), quantity = 2 } };

            var moved = await Move(As(f, "cashier"), a.Id, new { targetTableId = s.Tables[1], version = a.Version, lines });
            Assert.Equal(HttpStatusCode.OK, moved.StatusCode);
            var body = await Read(moved);
            Assert.Equal(2, body.GetProperty("target").GetProperty("items").GetArrayLength());

            var source = await Get(s, a.Id);
            Assert.Equal("Cancelled", source.GetProperty("status").GetString());
            Assert.Equal("Moved to table M2", source.GetProperty("cancelReason").GetString());
            Assert.Empty(source.GetProperty("items").EnumerateArray());

            // Table M1 is free again: a whole order can move onto it.
            var target = body.GetProperty("target");
            var back = await As(f, "cashier").PostAsync($"/api/orders/{target.GetProperty("id").GetInt32()}/move",
                Json(new { tableId = s.Tables[0], version = target.GetProperty("version").GetInt32() }));
            Assert.Equal(HttpStatusCode.OK, back.StatusCode);
        }

        [Fact]
        public async Task MovedRound_KeepsTheKitchenStage_OfTheMovedFood()
        {
            var s = Build();
            using var f = s.Factory;
            var a = await TwoRounds(s, s.Tables[0]);
            var b = await Place(s, s.Tables[1], (s.TeaId, 1));
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.KitchenOrders.IgnoreQueryFilters().Single(o => o.Id == b.Id).Status = OrderStatus.Ready;
                db.SaveChanges();
            }

            var moved = await Move(As(f, "cashier"), a.Id, new { targetTableId = s.Tables[1], version = a.Version, round = 1 });
            Assert.Equal(HttpStatusCode.OK, moved.StatusCode);
            Assert.Equal("Received", (await Read(moved)).GetProperty("target").GetProperty("status").GetString());
        }

        [Fact]
        public async Task OpenItemAndFreeDishFlags_MoveWithTheLine()
        {
            var s = Build();
            using var f = s.Factory;
            var a = await Place(s, s.Tables[0], (s.NaanId, 1), (s.TeaId, 1));
            var naan = LineId(await Get(s, a.Id), "Butter Naan");
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var item = db.OrderItems.IgnoreQueryFilters().Single(i => i.Id == naan);
                item.Complimentary = true;
                item.IsOpenItem = true;
                db.SaveChanges();
            }

            var moved = await Move(As(f, "cashier"), a.Id, new { targetTableId = s.Tables[2], version = a.Version, lines = new[] { new { orderItemId = naan, quantity = 1 } } });
            Assert.Equal(HttpStatusCode.OK, moved.StatusCode);
            var line = Assert.Single((await Read(moved)).GetProperty("target").GetProperty("items").EnumerateArray());
            Assert.True(line.GetProperty("complimentary").GetBoolean());
            Assert.True(line.GetProperty("isOpenItem").GetBoolean());
        }

        [Fact]
        public async Task Refusals_LeaveBothOrdersAsTheyWere()
        {
            var s = Build();
            using var f = s.Factory;
            var a = await TwoRounds(s, s.Tables[0]);
            var naan = LineId(await Get(s, a.Id), "Butter Naan");
            var cashier = As(f, "cashier");
            object Lines(int id, int qty) => new[] { new { orderItemId = id, quantity = qty } };

            Assert.Equal(HttpStatusCode.Conflict, (await Move(cashier, a.Id, new { targetTableId = s.Tables[1], version = a.Version - 1, round = 1 })).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await Move(cashier, a.Id, new { targetTableId = s.Tables[0], version = a.Version, round = 1 })).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await Move(cashier, a.Id, new { targetTableId = 99999, version = a.Version, round = 1 })).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await Move(cashier, a.Id, new { targetTableId = s.Tables[1], version = a.Version, round = 7 })).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await Move(cashier, a.Id, new { targetTableId = s.Tables[1], version = a.Version })).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await Move(cashier, a.Id, new { targetTableId = s.Tables[1], version = a.Version, round = 1, lines = Lines(naan, 1) })).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await Move(cashier, a.Id, new { targetTableId = s.Tables[1], version = a.Version, lines = Lines(naan, 3) })).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await Move(cashier, a.Id, new { targetTableId = s.Tables[1], version = a.Version, lines = Lines(naan, 0) })).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await Move(cashier, a.Id, new { targetTableId = s.Tables[1], version = a.Version, lines = Lines(99999, 1) })).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await Move(cashier, a.Id, new { targetTableId = s.Tables[1], version = a.Version,
                lines = new[] { new { orderItemId = naan, quantity = 1 }, new { orderItemId = naan, quantity = 1 } } })).StatusCode);
            // Another business never reaches this order (404, or 403 when its plan has no tables).
            Assert.Contains((await Move(As(f, "cashier", "2"), a.Id, new { targetTableId = s.Tables[1], version = a.Version, round = 1 })).StatusCode,
                new[] { HttpStatusCode.NotFound, HttpStatusCode.Forbidden });
            Assert.Equal(HttpStatusCode.NotFound, (await Move(cashier, 99999, new { targetTableId = s.Tables[1], version = 1, round = 1 })).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await Move(As(f, "kitchen"), a.Id, new { targetTableId = s.Tables[1], version = a.Version, round = 1 })).StatusCode);

            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.RestaurantTables.IgnoreQueryFilters().Single(t => t.Id == s.Tables[2]).IsActive = false;
                db.SaveChanges();
            }
            Assert.Equal(HttpStatusCode.BadRequest, (await Move(cashier, a.Id, new { targetTableId = s.Tables[2], version = a.Version, round = 1 })).StatusCode);

            var order = await Get(s, a.Id);
            Assert.Equal(a.Version, order.GetProperty("version").GetInt32());
            Assert.Equal(2, order.GetProperty("items").GetArrayLength());

            using var check = f.Services.CreateScope();
            Assert.Empty(check.ServiceProvider.GetRequiredService<AppDbContext>().AuditLogs.IgnoreQueryFilters().Where(l => l.Action == "Move items"));
        }

        [Fact]
        public async Task BilledSourceOrTarget_IsRefused_WithBillPrinted()
        {
            var s = Build();
            using var f = s.Factory;
            var cashier = As(f, "cashier");
            var a = await Place(s, s.Tables[0], (s.NaanId, 2));
            var b = await Place(s, s.Tables[1], (s.TeaId, 1));

            Assert.Equal(HttpStatusCode.Created, (await cashier.PostAsync($"/api/orders/{b.Id}/bill", Json(new { }))).StatusCode);
            var toBilled = await Move(cashier, a.Id, new { targetTableId = s.Tables[1], version = a.Version, round = 1 });
            Assert.Equal(HttpStatusCode.Conflict, toBilled.StatusCode);
            var refused = await Read(toBilled);
            Assert.Equal("billed", refused.GetProperty("code").GetString());
            Assert.StartsWith("Bill printed", refused.GetProperty("message").GetString());

            Assert.Equal(HttpStatusCode.Created, (await cashier.PostAsync($"/api/orders/{a.Id}/bill", Json(new { }))).StatusCode);
            var fromBilled = await Move(cashier, a.Id, new { targetTableId = s.Tables[2], version = a.Version, round = 1 });
            Assert.Equal(HttpStatusCode.Conflict, fromBilled.StatusCode);
            Assert.StartsWith("Bill printed", (await Read(fromBilled)).GetProperty("message").GetString());
        }

        [Fact]
        public async Task TakeawayOrder_HasNoTableToMoveFrom()
        {
            var s = Build();
            using var f = s.Factory;
            var cashier = As(f, "cashier");
            var placed = await cashier.PostAsync("/api/orders", Json(new
            {
                orderType = "Takeaway", customerName = "Guest", clientOrderId = Guid.NewGuid(), items = new[] { new { menuItemId = s.TeaId, quantity = 1 } }
            }));
            Assert.Equal(HttpStatusCode.OK, placed.StatusCode);
            var body = await Read(placed);
            Assert.Equal(HttpStatusCode.BadRequest, (await Move(cashier, body.GetProperty("orderId").GetInt32(),
                new { targetTableId = s.Tables[0], version = body.GetProperty("version").GetInt32(), round = 1 })).StatusCode);
        }

        private static async Task<(int Id, int Version, int Token)> Place(Setup s, int tableId, params (int Item, int Quantity)[] lines)
        {
            var placed = await As(s.Factory, "cashier").PostAsync("/api/orders", Json(new
            {
                table = tableId, clientOrderId = Guid.NewGuid(), items = lines.Select(l => new { menuItemId = l.Item, quantity = l.Quantity }).ToArray()
            }));
            Assert.Equal(HttpStatusCode.OK, placed.StatusCode);
            var body = await Read(placed);
            return (body.GetProperty("orderId").GetInt32(), body.GetProperty("version").GetInt32(), body.GetProperty("tokenNumber").GetInt32());
        }
    }
}
