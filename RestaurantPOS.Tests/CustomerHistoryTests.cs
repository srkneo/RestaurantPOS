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
    // CUST1a (billing gaps, spec 27): a loyalty guest's details, history and reorder at today's prices.
    public class CustomerHistoryTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public CustomerHistoryTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private record Setup(WebApplicationFactory<Program> F, int ThaliId, int LassiId);

        // No GST: a Thali is 250 and a Lassi 50.
        private Setup Build()
        {
            var dbName = Guid.NewGuid().ToString();
            var f = _factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
            }));
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var outlet = db.Outlets.Single(o => o.Id == 1);
            var settings = outlet.GetSettings();
            settings.TaxMode = TaxMode.None;
            settings.PricesIncludeTax = false;
            settings.LoyaltyEnabled = true;
            outlet.Settings = settings.ToJson();
            var meals = new MenuCategory { Name = "Meals", SortOrder = 1 };
            db.MenuCategories.Add(meals);
            db.SaveChanges();
            var thali = new MenuItem { Name = "Gujarati Thali", Price = 250m, Category = "Meals", CategoryId = meals.Id, TaxRate = 0m };
            var lassi = new MenuItem { Name = "Sweet Lassi", Price = 50m, Category = "Meals", CategoryId = meals.Id, TaxRate = 0m };
            db.MenuItems.AddRange(thali, lassi);
            db.SaveChanges();
            return new Setup(f, thali.Id, lassi.Id);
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
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.IsSuccessStatusCode, $"{(int)response.StatusCode}: {body}");
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.Clone();
        }

        private static async Task<int> Guest(Setup s, string phone = "9876543210", object? details = null)
        {
            var guest = await As(s.F, "cashier").PostAsync("/api/customers", Json(new { name = "Asha Patel", phone, consent = true, details }));
            Assert.Equal(HttpStatusCode.Created, guest.StatusCode);
            return (await Read(guest)).GetProperty("id").GetInt32();
        }

        // Places a takeaway order with this mobile number and makes its bill; pays it in cash unless told not to.
        private static async Task<(int OrderId, JsonElement Bill)> Order(Setup s, string? phone, int thalis, int lassis = 0, bool pay = true)
        {
            var items = new System.Collections.Generic.List<object> { new { menuItemId = s.ThaliId, quantity = thalis } };
            if (lassis > 0) items.Add(new { menuItemId = s.LassiId, quantity = lassis });
            var placed = await Read(await As(s.F, "cashier").PostAsync("/api/orders", Json(new
            {
                orderType = "Takeaway", customerName = "Asha", customerPhone = phone, items, clientOrderId = Guid.NewGuid()
            })));
            var orderId = placed.GetProperty("orderId").GetInt32();
            var bill = await Read(await As(s.F, "cashier").PostAsync($"/api/orders/{orderId}/bill", Json(new { })));
            if (pay)
            {
                var paid = await As(s.F, "cashier").PostAsync($"/api/bills/{bill.GetProperty("id").GetInt32()}/payments",
                    Json(new { method = "cash", amount = bill.GetProperty("total").GetDecimal(), version = bill.GetProperty("version").GetInt32() }));
                bill = await Read(paid);
            }
            return (orderId, bill);
        }

        [Fact]
        public async Task History_CountsOnlyThisGuestsPaidBills()
        {
            var s = Build();
            var id = await Guest(s);
            await Order(s, "+91 98765 43210", thalis: 2);             // 500
            await Order(s, "09876543210", thalis: 1, lassis: 2);      // 350, same guest typed another way
            await Order(s, "9876543210", thalis: 4, pay: false);      // unpaid: not counted
            var (_, voided) = await Order(s, "9876543210", thalis: 1, pay: false);
            Assert.True((await As(s.F, "manager").PostAsync($"/api/bills/{voided.GetProperty("id").GetInt32()}/void",
                Json(new { reason = "Wrong order", version = voided.GetProperty("version").GetInt32() }))).IsSuccessStatusCode);
            await Order(s, "9123456780", thalis: 5);                  // another guest

            var history = await Read(await As(s.F, "cashier").GetAsync($"/api/customers/{id}/history"));
            Assert.Equal(2, history.GetProperty("visits").GetInt32());
            Assert.Equal(850m, history.GetProperty("spent").GetDecimal());
            Assert.Equal(425m, history.GetProperty("averageBill").GetDecimal());
            var top = history.GetProperty("topDishes").EnumerateArray().ToList();
            Assert.Equal("Gujarati Thali", top[0].GetProperty("name").GetString());
            Assert.Equal(3, top[0].GetProperty("quantity").GetInt32());
            Assert.Equal(2, top[1].GetProperty("quantity").GetInt32());
            var recent = history.GetProperty("recentOrders").EnumerateArray().ToList();
            Assert.Equal(2, recent.Count);
            Assert.Contains("2 x Sweet Lassi", recent[0].GetProperty("items").EnumerateArray().Select(i => i.GetString()));
        }

        [Fact]
        public async Task History_OfANewGuest_IsEmpty()
        {
            var s = Build();
            var id = await Guest(s);
            var history = await Read(await As(s.F, "cashier").GetAsync($"/api/customers/{id}/history"));
            Assert.Equal(0, history.GetProperty("visits").GetInt32());
            Assert.Equal(0m, history.GetProperty("averageBill").GetDecimal());
            Assert.Empty(history.GetProperty("recentOrders").EnumerateArray());
        }

        [Fact]
        public async Task Reorder_UsesTodaysPrice_AndFlagsASoldOutDish()
        {
            var s = Build();
            var id = await Guest(s);
            var (orderId, _) = await Order(s, "9876543210", thalis: 2, lassis: 1);
            using (var scope = s.F.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.MenuItems.Single(m => m.Id == s.ThaliId).Price = 280m;
                db.MenuItems.Single(m => m.Id == s.LassiId).IsAvailable = false;
                await db.SaveChangesAsync();
            }
            var again = await Read(await As(s.F, "cashier").GetAsync($"/api/customers/{id}/reorder?orderId={orderId}"));
            var lines = again.GetProperty("lines").EnumerateArray().ToList();
            Assert.Equal(280m, lines[0].GetProperty("price").GetDecimal());
            Assert.Equal(2, lines[0].GetProperty("quantity").GetInt32());
            Assert.True(lines[0].GetProperty("available").GetBoolean());
            Assert.False(lines[1].GetProperty("available").GetBoolean());
            Assert.Equal(CustomerHistory.SoldOut, lines[1].GetProperty("problem").GetString());
        }

        [Fact]
        public async Task Reorder_FlagsADeletedDish()
        {
            var s = Build();
            var id = await Guest(s);
            var (orderId, _) = await Order(s, "9876543210", thalis: 1, lassis: 1);
            using (var scope = s.F.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.MenuItems.Single(m => m.Id == s.LassiId).IsDeleted = true;
                await db.SaveChangesAsync();
            }
            var lines = (await Read(await As(s.F, "cashier").GetAsync($"/api/customers/{id}/reorder?orderId={orderId}")))
                .GetProperty("lines").EnumerateArray().ToList();
            Assert.Equal(CustomerHistory.Removed, lines[1].GetProperty("problem").GetString());
            Assert.Equal(0m, lines[1].GetProperty("price").GetDecimal());
        }

        [Fact]
        public async Task Reorder_OnlyForThisGuestsPaidOrders()
        {
            var s = Build();
            var id = await Guest(s);
            var (otherGuestsOrder, _) = await Order(s, "9123456780", thalis: 1);
            var (unpaid, _) = await Order(s, "9876543210", thalis: 1, pay: false);
            Assert.Equal(HttpStatusCode.NotFound, (await As(s.F, "cashier").GetAsync($"/api/customers/{id}/reorder?orderId={otherGuestsOrder}")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await As(s.F, "cashier").GetAsync($"/api/customers/{id}/reorder?orderId={unpaid}")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await As(s.F, "cashier").GetAsync($"/api/customers/{id}/reorder?orderId=999999")).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await As(s.F, "cashier").GetAsync($"/api/customers/{id}/reorder")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await As(s.F, "cashier").GetAsync("/api/customers/999999/history")).StatusCode);
        }

        [Fact]
        public async Task AnotherBusiness_CannotSeeTheGuest()
        {
            var s = Build();
            var id = await Guest(s);
            var (orderId, _) = await Order(s, "9876543210", thalis: 1);
            Assert.Equal(HttpStatusCode.NotFound, (await As(s.F, "admin", "2").GetAsync($"/api/customers/{id}/history")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await As(s.F, "admin", "2").GetAsync($"/api/customers/{id}/reorder?orderId={orderId}")).StatusCode);
        }

        [Fact]
        public async Task Waiters_CannotSeeOrEditGuests()
        {
            var s = Build();
            var id = await Guest(s);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(s.F, "waiter").GetAsync($"/api/customers/{id}/history")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(s.F, "waiter").PutAsync($"/api/customers/{id}",
                Json(new { name = "Asha", phone = "9876543210", details = new { favourite = true } }))).StatusCode);
        }

        [Fact]
        public async Task Details_AreSavedAndKeptWhenNotSent()
        {
            var s = Build();
            var id = await Guest(s, details: new { email = " Asha@Example.com ", birthdayDay = 29, birthdayMonth = 2, anniversaryDay = 14, anniversaryMonth = 11, noMessages = true, favourite = true });
            var guest = await Read(await As(s.F, "cashier").GetAsync("/api/customers/by-phone?phone=9876543210"));
            Assert.Equal("asha@example.com", guest.GetProperty("email").GetString());
            Assert.Equal(29, guest.GetProperty("birthdayDay").GetInt32());
            Assert.Equal(11, guest.GetProperty("anniversaryMonth").GetInt32());
            Assert.True(guest.GetProperty("noMessages").GetBoolean());
            Assert.True(guest.GetProperty("favourite").GetBoolean());

            // A rename without details keeps them; details with empty values clear them.
            var renamed = await Read(await As(s.F, "cashier").PutAsync($"/api/customers/{id}", Json(new { name = "Asha P", phone = "9876543210" })));
            Assert.Equal("asha@example.com", renamed.GetProperty("email").GetString());
            var cleared = await Read(await As(s.F, "cashier").PutAsync($"/api/customers/{id}",
                Json(new { name = "Asha P", phone = "9876543210", details = new { email = "", noMessages = false, favourite = false } })));
            Assert.Equal(JsonValueKind.Null, cleared.GetProperty("email").ValueKind);
            Assert.Equal(JsonValueKind.Null, cleared.GetProperty("birthdayDay").ValueKind);
            Assert.False(cleared.GetProperty("favourite").GetBoolean());
        }

        [Theory]
        [InlineData("not-an-email", null, null, "email")]
        [InlineData(null, 31, 4, "birthday")]
        [InlineData(null, 0, 1, "birthday")]
        [InlineData(null, 5, null, "birthday")]
        [InlineData(null, 5, 13, "birthday")]
        public async Task BadEmailOrDay_IsRefused(string? email, int? day, int? month, string field)
        {
            var s = Build();
            var response = await As(s.F, "cashier").PostAsync("/api/customers",
                Json(new { name = "Asha", phone = "9876543210", consent = true, details = new { email, birthdayDay = day, birthdayMonth = month } }));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Contains($"\"{field}\"", await response.Content.ReadAsStringAsync());
        }

        [Fact]
        public async Task BadAnniversary_IsRefusedOnEdit()
        {
            var s = Build();
            var id = await Guest(s);
            var response = await As(s.F, "cashier").PutAsync($"/api/customers/{id}",
                Json(new { name = "Asha", phone = "9876543210", details = new { anniversaryDay = 30, anniversaryMonth = 2 } }));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Contains("\"anniversary\"", await response.Content.ReadAsStringAsync());
        }

        [Fact]
        public async Task Forget_RemovesTheNewDetailsToo()
        {
            var s = Build();
            var id = await Guest(s, details: new { email = "asha@example.com", birthdayDay = 1, birthdayMonth = 5, favourite = true });
            Assert.Equal(HttpStatusCode.NoContent, (await As(s.F, "manager").DeleteAsync($"/api/customers/{id}")).StatusCode);
            using var scope = s.F.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(await db.Customers.IgnoreQueryFilters().AnyAsync(c => c.Email == "asha@example.com" || c.Id == id));
            Assert.Equal(HttpStatusCode.NotFound, (await As(s.F, "cashier").GetAsync($"/api/customers/{id}/history")).StatusCode);
        }
    }
}
