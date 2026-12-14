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
using POSSystem.Data;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // OPEN1a (Mahesh, 13 Dec 2026): a line with a typed name and price, kept on one hidden menu item per outlet.
    public class OpenItemTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string GoodPassword = "Staff#2026x";
        private readonly WebApplicationFactory<Program> _factory;

        public OpenItemTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private record Setup(WebApplicationFactory<Program> Factory, int TeaId, int TableId);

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
            settings.TakeawayNeedsName = false;
            outlet.Settings = settings.ToJson();
            var category = new MenuCategory { Name = "Drinks", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var table = new RestaurantTable { TableNumber = "O1", QRCodeString = "t1-o1", SortOrder = 100 };
            db.RestaurantTables.Add(table);
            db.SaveChanges();
            var tea = new MenuItem { Name = "Masala Tea", Price = 20m, Category = "Drinks", CategoryId = category.Id, TaxRate = 5m };
            db.MenuItems.Add(tea);
            db.SaveChanges();
            return new Setup(f, tea.Id, table.Id);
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

        private static object Order(int teaId, object open, string? pin = null) => new
        {
            orderType = "Takeaway",
            approverPin = pin,
            items = new object[] { new { menuItemId = teaId, quantity = 1 }, open },
            clientOrderId = Guid.NewGuid()
        };

        private static object Open(string? name = "Birthday cake decoration", decimal? price = 350m, int quantity = 1) =>
            new { menuItemId = 0, quantity, openName = name, openPrice = price };

        [Fact]
        public async Task Manager_AddsAnOpenItem_ItIsBilledWithItsTypedNameAndPrice()
        {
            var s = Build();
            var manager = As(s.Factory, "manager");
            var placed = await manager.PostAsync("/api/orders", Json(Order(s.TeaId, Open(quantity: 2))));
            Assert.Equal(HttpStatusCode.OK, placed.StatusCode);
            var id = (await Read(placed)).GetProperty("orderId").GetInt32();
            var order = await Read(await manager.GetAsync($"/api/orders/{id}"));
            var open = order.GetProperty("items").EnumerateArray().Single(i => i.GetProperty("isOpenItem").GetBoolean());
            Assert.Equal("Birthday cake decoration", open.GetProperty("itemName").GetString());
            Assert.Equal(350m, open.GetProperty("unitPrice").GetDecimal());

            var bill = await Read(await manager.PostAsync($"/api/orders/{id}/bill", Json(new { })));
            Assert.Contains(bill.GetProperty("lines").EnumerateArray(), l => l.GetProperty("itemName").GetString() == "Birthday cake decoration" && l.GetProperty("amount").GetDecimal() == 700m);
            Assert.Equal(720m, bill.GetProperty("total").GetDecimal());
        }

        [Fact]
        public async Task HiddenItem_IsMadeOnce_AndNeverShowsOnMenus()
        {
            var s = Build();
            var admin = As(s.Factory, "admin");
            Assert.Equal(HttpStatusCode.OK, (await admin.PostAsync("/api/orders", Json(Order(s.TeaId, Open())))).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await admin.PostAsync("/api/orders", Json(Order(s.TeaId, Open("Extra plate", 30m))))).StatusCode);
            int hiddenId;
            using (var scope = s.Factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var hidden = Assert.Single(db.MenuItems.Where(m => m.IsOpenItem).ToList());
                Assert.True(hidden.IsDeleted);
                hiddenId = hidden.Id;
            }
            var menu = await (await admin.GetAsync("/api/menu")).Content.ReadAsStringAsync();
            Assert.DoesNotContain(OpenItems.HiddenName, menu);
            // Negative: the hidden item cannot be ordered as a plain menu dish.
            var plain = await admin.PostAsync("/api/orders", Json(new { orderType = "Takeaway", items = new[] { new { menuItemId = hiddenId, quantity = 1 } } }));
            Assert.Equal(HttpStatusCode.BadRequest, plain.StatusCode);
        }

        [Fact]
        public async Task Cashier_NeedsAManagerPin_WaiterNever()
        {
            var s = Build();
            using var f = s.Factory;
            var meena = await AddStaff(f, "meena@test.local", "Meena", "manager");
            Assert.Equal(HttpStatusCode.NoContent, (await As(f, "admin").PutAsync($"/api/staff/{meena}/pin", Json(new { pin = "4321" }))).StatusCode);

            var cashier = As(f, "cashier");
            var noPin = await cashier.PostAsync("/api/orders", Json(Order(s.TeaId, Open())));
            Assert.Equal(HttpStatusCode.Forbidden, noPin.StatusCode);
            Assert.Equal("pin-required", (await Read(noPin)).GetProperty("code").GetString());
            var wrong = await cashier.PostAsync("/api/orders", Json(Order(s.TeaId, Open(), "9999")));
            Assert.Equal("wrong-pin", (await Read(wrong)).GetProperty("code").GetString());
            Assert.Equal(HttpStatusCode.OK, (await cashier.PostAsync("/api/orders", Json(Order(s.TeaId, Open(), "4321")))).StatusCode);

            var waiter = await As(f, "waiter").PostAsync("/api/orders", Json(Order(s.TeaId, Open(), "4321")));
            Assert.Equal(HttpStatusCode.Forbidden, waiter.StatusCode);
            using var scope = f.Services.CreateScope();
            Assert.Equal(1, scope.ServiceProvider.GetRequiredService<AppDbContext>().KitchenOrders.Count());
        }

        [Theory]
        [InlineData("", 100)]
        [InlineData("   ", 100)]
        [InlineData(null, 100)]
        [InlineData("x", 0)]
        [InlineData("x", -5)]
        [InlineData("x", 2000.01)]
        public async Task BadNameOrPrice_IsRefused(string? name, double price)
        {
            var s = Build();
            var response = await As(s.Factory, "admin").PostAsync("/api/orders", Json(Order(s.TeaId, Open(name, (decimal)price))));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        }

        [Fact]
        public async Task LongName_AndPriceAboveTheOwnersLimit_AreRefused()
        {
            var s = Build();
            var admin = As(s.Factory, "admin");
            Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsync("/api/orders", Json(Order(s.TeaId, Open(new string('a', 61)))))).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await admin.PostAsync("/api/orders", Json(Order(s.TeaId, Open(new string('a', 60)))))).StatusCode);

            var current = JsonNode.Parse(await (await admin.GetAsync("/api/admin/settings")).Content.ReadAsStringAsync())!.AsObject();
            Assert.Equal(2000m, current["openItemMaxPrice"]!.GetValue<decimal>());
            current["openItemMaxPrice"] = 0m;
            Assert.Equal(HttpStatusCode.BadRequest, (await admin.PutAsync("/api/admin/settings", new StringContent(current.ToJsonString(), Encoding.UTF8, "application/json"))).StatusCode);
            current["openItemMaxPrice"] = 300m;
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync("/api/admin/settings", new StringContent(current.ToJsonString(), Encoding.UTF8, "application/json"))).StatusCode);
            var refused = await admin.PostAsync("/api/orders", Json(Order(s.TeaId, Open())));
            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
            Assert.Equal(OpenItems.PriceRange(300m), (await Read(refused)).GetProperty("message").GetString());
        }

        [Fact]
        public async Task QrGuest_CannotAddAnOpenItem()
        {
            var s = Build();
            using (var scope = s.Factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var outlet = db.Outlets.Single(o => o.Id == 1);
                var settings = outlet.GetSettings();
                settings.QrOrderingEnabled = true;
                outlet.Settings = settings.ToJson();
                db.SaveChanges();
            }
            var response = await s.Factory.CreateClient().PostAsync("/api/qr/t1-o1/order",
                Json(new { items = new[] { Open() }, clientOrderId = Guid.NewGuid() }));
            Assert.NotEqual(HttpStatusCode.OK, response.StatusCode);
            if (response.StatusCode == HttpStatusCode.BadRequest)
                Assert.Equal(OpenItems.NotForGuests, (await Read(response)).GetProperty("message").GetString());
            using var check = s.Factory.Services.CreateScope();
            Assert.Equal(0, check.ServiceProvider.GetRequiredService<AppDbContext>().KitchenOrders.Count());
        }

        [Fact]
        public async Task EditingAnOrder_KeepsItsOpenItem_AndAnotherBusinessNeverUsesThisHiddenItem()
        {
            var s = Build();
            var admin = As(s.Factory, "admin");
            var placed = await Read(await admin.PostAsync("/api/orders", Json(Order(s.TeaId, Open()))));
            var id = placed.GetProperty("orderId").GetInt32();
            var edit = await admin.PostAsync($"/api/orders/{id}/items", Json(new
            {
                version = placed.GetProperty("version").GetInt32(),
                items = new object[] { new { menuItemId = s.TeaId, quantity = 3 }, Open("Birthday cake decoration", 400m) }
            }));
            Assert.Equal(HttpStatusCode.OK, edit.StatusCode);
            Assert.Contains((await Read(edit)).GetProperty("items").EnumerateArray(), i => i.GetProperty("isOpenItem").GetBoolean() && i.GetProperty("unitPrice").GetDecimal() == 400m);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(s.Factory, "waiter").PostAsync($"/api/orders/{id}/items", Json(new { version = 2, items = new object[] { Open() } }))).StatusCode);

            using var scope = s.Factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.CurrentTenantId = 2;
            Assert.Empty(db.MenuItems.Where(m => m.IsOpenItem).ToList());
        }

        private static async Task<string> AddStaff(WebApplicationFactory<Program> f, string email, string name, string role)
        {
            var response = await As(f, "admin").PostAsync("/api/staff", Json(new { email, displayName = name, role, password = GoodPassword, isDevice = false }));
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            return (await Read(response)).GetProperty("id").GetString()!;
        }
    }
}
