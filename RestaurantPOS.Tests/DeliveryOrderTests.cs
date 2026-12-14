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
    // DLV1a (Mahesh, 13 Dec 2026): a third order type, Delivery, with the customer's name, 10-digit mobile and address.
    // Off until the owner turns it on; the bill copies the address; the POS can fill the last address for a phone.
    public class DeliveryOrderTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public DeliveryOrderTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private record Setup(WebApplicationFactory<Program> Factory, int TableId, int ThaliId);

        private Setup Build(bool deliveryOn = true)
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
            settings.DeliveryEnabled = deliveryOn;
            outlet.Settings = settings.ToJson();
            var category = new MenuCategory { Name = "Thali", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var table = new RestaurantTable { TableNumber = "D1", QRCodeString = "t1-d1", SortOrder = 100 };
            db.RestaurantTables.Add(table);
            db.SaveChanges();
            var thali = new MenuItem { Name = "Gujarati Thali", Price = 199m, Category = "Thali", CategoryId = category.Id, TaxRate = 5m };
            db.MenuItems.Add(thali);
            db.SaveChanges();
            return new Setup(f, table.Id, thali.Id);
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

        private static object Delivery(int itemId, string? name = "Asha Patel", string? phone = "+91 98250 12345",
            string? address = "12 Station Road, Anand", int? table = null) => new
        {
            orderType = "Delivery",
            table,
            customerName = name,
            customerPhone = phone,
            deliveryAddress = address,
            items = new[] { new { menuItemId = itemId, quantity = 2 } },
            clientOrderId = Guid.NewGuid()
        };

        private static async Task<string> Message(HttpResponseMessage response) =>
            (await Read(response)).GetProperty("message").GetString() ?? string.Empty;

        [Fact]
        public async Task DeliveryOrder_KeepsNamePhoneAndAddress_AndHasNoTable()
        {
            var s = Build();
            var cashier = As(s.Factory, "cashier");
            var placed = await cashier.PostAsync("/api/orders", Json(Delivery(s.ThaliId)));
            Assert.Equal(HttpStatusCode.OK, placed.StatusCode);
            var id = (await Read(placed)).GetProperty("orderId").GetInt32();

            var order = await Read(await cashier.GetAsync($"/api/orders/{id}"));
            Assert.Equal("Delivery", order.GetProperty("orderType").GetString());
            Assert.Equal("Asha Patel", order.GetProperty("customerName").GetString());
            Assert.Equal("9825012345", order.GetProperty("customerPhone").GetString());
            Assert.Equal("12 Station Road, Anand", order.GetProperty("deliveryAddress").GetString());
            Assert.Equal(JsonValueKind.Null, order.GetProperty("tableId").ValueKind);
            Assert.True(order.GetProperty("tokenNumber").GetInt32() > 0);
        }

        [Fact]
        public async Task DeliveryOrder_TurnedOff_IsRefused()
        {
            var s = Build(deliveryOn: false);
            var response = await As(s.Factory, "cashier").PostAsync("/api/orders", Json(Delivery(s.ThaliId)));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Contains("Delivery orders are turned off", await Message(response));
        }

        [Theory]
        [InlineData(null, "+91 98250 12345", "12 Station Road, Anand", "name")]
        [InlineData("  ", "+91 98250 12345", "12 Station Road, Anand", "name")]
        [InlineData("Asha Patel", null, "12 Station Road, Anand", "number")]
        [InlineData("Asha Patel", "98250", "12 Station Road, Anand", "number")]
        [InlineData("Asha Patel", "1234567890", "12 Station Road, Anand", "number")]
        [InlineData("Asha Patel", "+91 98250 12345", null, "address")]
        [InlineData("Asha Patel", "+91 98250 12345", "Ana", "address")]
        public async Task DeliveryOrder_MissingOrBadDetails_AreRefused(string? name, string? phone, string? address, string word)
        {
            var s = Build();
            var response = await As(s.Factory, "cashier").PostAsync("/api/orders", Json(Delivery(s.ThaliId, name, phone, address)));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Contains(word, await Message(response));
        }

        [Fact]
        public async Task DeliveryOrder_AddressLongerThan300_IsRefused()
        {
            var s = Build();
            var response = await As(s.Factory, "cashier").PostAsync("/api/orders", Json(Delivery(s.ThaliId, address: new string('A', 301))));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        }

        [Fact]
        public async Task DeliveryOrder_WithATable_IsRefused()
        {
            var s = Build();
            var response = await As(s.Factory, "cashier").PostAsync("/api/orders", Json(Delivery(s.ThaliId, table: s.TableId)));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Contains("no table", await Message(response));
        }

        [Fact]
        public async Task TakeawayOrder_IgnoresADeliveryAddress()
        {
            var s = Build();
            var cashier = As(s.Factory, "cashier");
            var placed = await cashier.PostAsync("/api/orders", Json(new
            {
                orderType = "Takeaway", customerName = "Ravi", deliveryAddress = "12 Station Road, Anand",
                items = new[] { new { menuItemId = s.ThaliId, quantity = 1 } }
            }));
            Assert.Equal(HttpStatusCode.OK, placed.StatusCode);
            var order = await Read(await cashier.GetAsync($"/api/orders/{(await Read(placed)).GetProperty("orderId").GetInt32()}"));
            Assert.Equal(JsonValueKind.Null, order.GetProperty("deliveryAddress").ValueKind);
        }

        [Fact]
        public async Task Bill_OfADeliveryOrder_SaysDeliveryAndCopiesTheAddress()
        {
            var s = Build();
            var cashier = As(s.Factory, "cashier");
            var id = (await Read(await cashier.PostAsync("/api/orders", Json(Delivery(s.ThaliId))))).GetProperty("orderId").GetInt32();
            var billed = await cashier.PostAsync($"/api/orders/{id}/bill", Json(new { }));
            Assert.Equal(HttpStatusCode.Created, billed.StatusCode);
            var bill = await Read(billed);
            Assert.Equal("Delivery", bill.GetProperty("orderLabel").GetString());
            Assert.Equal("12 Station Road, Anand", bill.GetProperty("deliveryAddress").GetString());
            Assert.Equal("9825012345", bill.GetProperty("customerPhone").GetString());
            Assert.Equal(398m, bill.GetProperty("total").GetDecimal());
        }

        [Fact]
        public async Task LastAddress_IsTheNewestForThatPhone_InThisBusinessOnly()
        {
            var s = Build();
            var cashier = As(s.Factory, "cashier");
            Assert.Equal(HttpStatusCode.OK, (await cashier.PostAsync("/api/orders", Json(Delivery(s.ThaliId, address: "Old Lane 1, Anand")))).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await cashier.PostAsync("/api/orders", Json(Delivery(s.ThaliId, phone: "09825012345", address: "New Lane 2, Anand")))).StatusCode);

            var found = await cashier.GetAsync("/api/orders/last-address?phone=9825012345");
            Assert.Equal(HttpStatusCode.OK, found.StatusCode);
            var body = await Read(found);
            Assert.Equal("New Lane 2, Anand", body.GetProperty("deliveryAddress").GetString());
            Assert.Equal("Asha Patel", body.GetProperty("customerName").GetString());

            // Another business's delivery to a phone never shows here.
            using (var scope = s.Factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.CurrentTenantId = 2;
                db.KitchenOrders.Add(new KitchenOrder
                {
                    OrderType = OrderType.Delivery, CustomerName = "Other", CustomerPhone = "9898989898",
                    DeliveryAddress = "Other shop customer, Vadodara", TokenNumber = 1, ClientOrderId = Guid.NewGuid()
                });
                db.SaveChanges();
            }
            Assert.Equal(HttpStatusCode.NoContent, (await cashier.GetAsync("/api/orders/last-address?phone=9898989898")).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent, (await cashier.GetAsync("/api/orders/last-address?phone=9000000001")).StatusCode);
        }

        [Fact]
        public async Task LastAddress_BadPhone_IsRefused_AndKitchenMayNotAsk()
        {
            var s = Build();
            Assert.Equal(HttpStatusCode.BadRequest, (await As(s.Factory, "cashier").GetAsync("/api/orders/last-address?phone=123")).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await As(s.Factory, "cashier").GetAsync("/api/orders/last-address")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(s.Factory, "kitchen").GetAsync("/api/orders/last-address?phone=9825012345")).StatusCode);
        }

        [Fact]
        public async Task Settings_DeliverySwitch_IsSaved_AndDeliveryAsDefaultNeedsItOn()
        {
            var s = Build(deliveryOn: false);
            var admin = As(s.Factory, "admin");
            var current = JsonNode.Parse(await (await admin.GetAsync("/api/admin/settings")).Content.ReadAsStringAsync())!.AsObject();
            Assert.False(current["deliveryEnabled"]!.GetValue<bool>());

            current["defaultOrderType"] = "Delivery";
            current["deliveryEnabled"] = false;
            var refused = await admin.PutAsync("/api/admin/settings", new StringContent(current.ToJsonString(), Encoding.UTF8, "application/json"));
            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);

            current["deliveryEnabled"] = true;
            var saved = await admin.PutAsync("/api/admin/settings", new StringContent(current.ToJsonString(), Encoding.UTF8, "application/json"));
            Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
            var store = await Read(await As(s.Factory, "cashier").GetAsync("/api/store/settings"));
            Assert.True(store.GetProperty("deliveryEnabled").GetBoolean());
            Assert.Equal("Delivery", store.GetProperty("defaultOrderType").GetString());
        }

        [Fact]
        public async Task Settings_OlderScreenWithoutTheSwitch_KeepsDeliveryOn()
        {
            var s = Build(deliveryOn: true);
            var admin = As(s.Factory, "admin");
            var current = JsonNode.Parse(await (await admin.GetAsync("/api/admin/settings")).Content.ReadAsStringAsync())!.AsObject();
            current.Remove("deliveryEnabled");
            var saved = await admin.PutAsync("/api/admin/settings", new StringContent(current.ToJsonString(), Encoding.UTF8, "application/json"));
            Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
            Assert.True((await Read(saved)).GetProperty("deliveryEnabled").GetBoolean());
        }
    }
}
