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
    // BOGO1a (Mahesh, 13 Dec 2026): buy one get one on dishes the owner marks, applied in one tap on the bill.
    public class BuyOneGetOneTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public BuyOneGetOneTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private record Setup(WebApplicationFactory<Program> Factory, int PizzaId, int RegularId, int LargeId, int CheeseId, int CokeId, int CategoryId);

        // Regular GST 5%, prices before tax. Pizza (marked): Regular 200, Large 300, Extra cheese +30. Coke 50 (not marked).
        private Setup Build(decimal? cashierLimit = null)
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
            settings.CashierMaxDiscountPercent = cashierLimit;
            outlet.Settings = settings.ToJson();
            var category = new MenuCategory { Name = "Pizza", SortOrder = 1 };
            db.MenuCategories.Add(category);
            db.SaveChanges();
            var pizza = new MenuItem { Name = "Farmhouse Pizza", Price = 200m, Category = "Pizza", CategoryId = category.Id, TaxRate = 5m, BuyOneGetOne = true };
            var coke = new MenuItem { Name = "Coke", Price = 50m, Category = "Pizza", CategoryId = category.Id, TaxRate = 5m };
            db.MenuItems.AddRange(pizza, coke);
            db.SaveChanges();
            var regular = new ItemVariant { MenuItemId = pizza.Id, Name = "Regular", Price = 200m, SortOrder = 1 };
            var large = new ItemVariant { MenuItemId = pizza.Id, Name = "Large", Price = 300m, SortOrder = 2 };
            db.ItemVariants.AddRange(regular, large);
            var cheese = new ItemAddOn { MenuItemId = pizza.Id, Name = "Extra cheese", Price = 30m };
            db.ItemAddOns.Add(cheese);
            db.SaveChanges();
            return new Setup(f, pizza.Id, regular.Id, large.Id, cheese.Id, coke.Id, category.Id);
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

        private static object Pizza(Setup s, int quantity, bool large = false, bool cheese = false) => new
        {
            menuItemId = s.PizzaId, quantity, variantId = large ? s.LargeId : s.RegularId,
            addOnIds = cheese ? new[] { s.CheeseId } : Array.Empty<int>()
        };

        private static async Task<int> Place(Setup s, params object[] items)
        {
            var placed = await As(s.Factory, "admin").PostAsync("/api/orders", Json(new { orderType = "Takeaway", clientOrderId = Guid.NewGuid(), items }));
            Assert.Equal(HttpStatusCode.OK, placed.StatusCode);
            return (await Read(placed)).GetProperty("orderId").GetInt32();
        }

        private static async Task<JsonElement> Bill(Setup s, int orderId, object body, string role = "cashier")
        {
            var response = await As(s.Factory, role).PostAsync($"/api/orders/{orderId}/bill", Json(body));
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            return await Read(response);
        }

        private static decimal D(JsonElement e, string name) => e.GetProperty(name).GetDecimal();

        [Fact]
        public async Task TwoPizzas_OneIsFree_ShownAsBuyOneGetOne()
        {
            var s = Build();
            var bill = await Bill(s, await Place(s, Pizza(s, 2)), new { applyBuyOneGetOne = true });
            Assert.Equal(400m, D(bill, "itemsTotal"));
            Assert.Equal(200m, D(bill, "buyOneGetOneValue"));
            Assert.Equal(0m, D(bill, "discount"));
            Assert.Equal(200m, D(bill, "taxableValue"));
            Assert.Equal(5m, D(bill, "cgst"));
            Assert.Equal(5m, D(bill, "sgst"));
            Assert.Equal(210m, D(bill, "total"));
            var line = bill.GetProperty("lines").EnumerateArray().Single();
            Assert.Equal(200m, D(line, "offerDiscount"));
            Assert.Equal(200m, D(line, "discount"));
        }

        [Theory]
        [InlineData(1, 0, 210)]   // one pizza: nothing free
        [InlineData(3, 200, 420)] // three pizzas: one free (half rounded down)
        [InlineData(4, 400, 420)] // four pizzas: two free
        public async Task FreeCount_IsHalfRoundedDown(int quantity, int free, int total)
        {
            var s = Build();
            var bill = await Bill(s, await Place(s, Pizza(s, quantity)), new { applyBuyOneGetOne = true });
            Assert.Equal(free, D(bill, "buyOneGetOneValue"));
            Assert.Equal(total, D(bill, "total"));
        }

        [Fact]
        public async Task SameDishOnTwoLines_CountsTogether()
        {
            var s = Build();
            var bill = await Bill(s, await Place(s, Pizza(s, 1), Pizza(s, 1)), new { applyBuyOneGetOne = true });
            Assert.Equal(200m, D(bill, "buyOneGetOneValue"));
            Assert.Equal(210m, D(bill, "total"));
        }

        [Fact]
        public async Task TwoSizes_AreCountedSeparately()
        {
            var s = Build();
            var none = await Bill(s, await Place(s, Pizza(s, 1), Pizza(s, 1, large: true)), new { applyBuyOneGetOne = true });
            Assert.Equal(0m, D(none, "buyOneGetOneValue"));

            // Regular x2 (one free, 200) and Large x3 (one free, 300): items 1300, left 800, GST 40.
            var both = await Bill(s, await Place(s, Pizza(s, 2), Pizza(s, 3, large: true)), new { applyBuyOneGetOne = true });
            Assert.Equal(1300m, D(both, "itemsTotal"));
            Assert.Equal(500m, D(both, "buyOneGetOneValue"));
            Assert.Equal(800m, D(both, "taxableValue"));
            Assert.Equal(840m, D(both, "total"));
        }

        [Fact]
        public async Task AddOns_StayCharged()
        {
            var s = Build();
            // Two Regular pizzas with extra cheese: 2 x 230 = 460; only the 200 pizza price is free.
            var bill = await Bill(s, await Place(s, Pizza(s, 2, cheese: true)), new { applyBuyOneGetOne = true });
            Assert.Equal(460m, D(bill, "itemsTotal"));
            Assert.Equal(200m, D(bill, "buyOneGetOneValue"));
            Assert.Equal(260m, D(bill, "taxableValue"));
            Assert.Equal(273m, D(bill, "total"));
        }

        [Fact]
        public async Task DishNotMarked_IsUntouched()
        {
            var s = Build();
            var bill = await Bill(s, await Place(s, Pizza(s, 2), new { menuItemId = s.CokeId, quantity = 2 }), new { applyBuyOneGetOne = true });
            var coke = bill.GetProperty("lines").EnumerateArray().Single(l => l.GetProperty("itemName").GetString() == "Coke");
            Assert.Equal(100m, D(coke, "amount"));
            Assert.Equal(0m, D(coke, "offerDiscount"));
            Assert.Equal(0m, D(coke, "discount"));
            Assert.Equal(200m, D(bill, "buyOneGetOneValue"));
            Assert.Equal(315m, D(bill, "total"));
        }

        [Fact]
        public async Task BillDiscount_AppliesToWhatIsLeft_TaxOnTheValueAfterBoth()
        {
            var s = Build();
            // Items 500, free 200, left 300; 10% of 300 = 30; taxable 270; GST 6.75 + 6.75; 283.50 rounds to 284.
            var bill = await Bill(s, await Place(s, Pizza(s, 2), new { menuItemId = s.CokeId, quantity = 2 }),
                new { applyBuyOneGetOne = true, discountPercent = 10m }, role: "manager");
            Assert.Equal(200m, D(bill, "buyOneGetOneValue"));
            Assert.Equal(30m, D(bill, "discount"));
            Assert.Equal(270m, D(bill, "taxableValue"));
            Assert.Equal(6.75m, D(bill, "cgst"));
            Assert.Equal(6.75m, D(bill, "sgst"));
            Assert.Equal(284m, D(bill, "total"));
            var lines = bill.GetProperty("lines").EnumerateArray().ToList();
            Assert.Equal(220m, D(lines.Single(l => l.GetProperty("itemName").GetString()!.Contains("Pizza")), "discount"));
            Assert.Equal(10m, D(lines.Single(l => l.GetProperty("itemName").GetString() == "Coke"), "discount"));
        }

        [Fact]
        public async Task DiscountInRupees_CannotPassWhatIsLeftAfterTheOffer()
        {
            var s = Build();
            var orderId = await Place(s, Pizza(s, 2));
            var response = await As(s.Factory, "manager").PostAsync($"/api/orders/{orderId}/bill", Json(new { applyBuyOneGetOne = true, discountAmount = 250m }));
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Contains("discount", (await Read(response)).GetProperty("message").GetString()!, StringComparison.OrdinalIgnoreCase);
        }

        [Fact]
        public async Task OfferDefault_AppliesAutomatically_AndCanBeTurnedOff()
        {
            var s = Build();
            // BOGO2: omitted applyBuyOneGetOne (e.g. direct KOT & bill / Bill only) still applies the offer automatically.
            var bill = await Bill(s, await Place(s, Pizza(s, 2)), new { });
            Assert.Equal(200m, D(bill, "buyOneGetOneValue"));
            Assert.Equal(210m, D(bill, "total"));
            // Explicit opt-out skips the offer for that bill.
            var off = await Bill(s, await Place(s, Pizza(s, 2)), new { applyBuyOneGetOne = false });
            Assert.Equal(0m, D(off, "buyOneGetOneValue"));
            Assert.Equal(420m, D(off, "total"));
        }

        [Fact]
        public async Task Cashier_WithLowDiscountLimit_NeedsNoPinForTheOffer()
        {
            var s = Build(cashierLimit: 5m);
            var bill = await Bill(s, await Place(s, Pizza(s, 2)), new { applyBuyOneGetOne = true }, role: "cashier");
            Assert.Equal(210m, D(bill, "total"));
        }

        [Fact]
        public async Task MoreItemsOnAnUnpaidBill_KeepTheOffer()
        {
            var s = Build();
            var orderId = await Place(s, Pizza(s, 2));
            var bill = await Bill(s, orderId, new { applyBuyOneGetOne = true });
            Assert.Equal(210m, D(bill, "total"));
            var admin = As(s.Factory, "admin");
            var version = (await Read(await admin.GetAsync($"/api/orders/{orderId}"))).GetProperty("version").GetInt32();
            var added = await admin.PostAsync($"/api/orders/{orderId}/add-items", Json(new { version, items = new[] { Pizza(s, 2) } }));
            Assert.Equal(HttpStatusCode.OK, added.StatusCode);
            var again = await Read(await admin.GetAsync($"/api/orders/{orderId}/bill"));
            Assert.Equal(400m, D(again, "buyOneGetOneValue"));
            Assert.Equal(420m, D(again, "total"));
        }

        [Fact]
        public async Task OwnerAndManager_MarkTheDish_WaiterCannot()
        {
            var s = Build();
            var body = new
            {
                name = "Coke", price = 50m, categoryId = s.CategoryId, description = (string?)null, isVeg = true, isAvailable = true,
                taxRate = 5m, sortOrder = 2, buyOneGetOne = true
            };
            var saved = await As(s.Factory, "manager").PutAsync($"/api/admin/menu/items/{s.CokeId}", Json(body));
            Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
            Assert.True((await Read(saved)).GetProperty("buyOneGetOne").GetBoolean());
            Assert.Equal(HttpStatusCode.Forbidden, (await As(s.Factory, "waiter").PutAsync($"/api/admin/menu/items/{s.CokeId}", Json(body))).StatusCode);

            // Left out by an older screen: the mark stays.
            var older = await As(s.Factory, "admin").PutAsync($"/api/admin/menu/items/{s.CokeId}",
                Json(new { name = "Coke", price = 50m, categoryId = s.CategoryId, isVeg = true, isAvailable = true, taxRate = 5m, sortOrder = 2 }));
            Assert.True((await Read(older)).GetProperty("buyOneGetOne").GetBoolean());

            var bill = await Bill(s, await Place(s, new { menuItemId = s.CokeId, quantity = 2 }), new { applyBuyOneGetOne = true });
            Assert.Equal(50m, D(bill, "buyOneGetOneValue"));
        }

        [Fact]
        public async Task WaiterCannotBill_AnotherBusinessGets404_AndItsMarksAreNotUsed()
        {
            var s = Build();
            var orderId = await Place(s, new { menuItemId = s.CokeId, quantity = 2 });
            Assert.Equal(HttpStatusCode.Forbidden, (await As(s.Factory, "waiter").PostAsync($"/api/orders/{orderId}/bill", Json(new { applyBuyOneGetOne = true }))).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await As(s.Factory, "admin", tenant: 2).PostAsync($"/api/orders/{orderId}/bill", Json(new { applyBuyOneGetOne = true }))).StatusCode);

            using (var scope = s.Factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                // Another business marks every dish; the offer reads only this business's own menu.
                foreach (var item in db.MenuItems.IgnoreQueryFilters().Where(m => m.TenantId == 2)) item.BuyOneGetOne = true;
                db.SaveChanges();
            }
            var bill = await Bill(s, orderId, new { applyBuyOneGetOne = true });
            Assert.Equal(0m, D(bill, "buyOneGetOneValue"));
            Assert.Equal(105m, D(bill, "total"));
        }

        [Fact]
        public void Calculator_RefusesAnOfferAboveItsLine()
        {
            var lines = new[] { new BillLineInput("Pizza", 1, 200m, 5m) };
            Assert.Throws<ArgumentException>(() => BillCalculator.Calculate(lines, TaxMode.Regular, false, 0m, new[] { 250m }));
            Assert.Throws<ArgumentException>(() => BillCalculator.Calculate(lines, TaxMode.Regular, false, 0m, new[] { -1m }));
            Assert.Throws<ArgumentException>(() => BillCalculator.Calculate(lines, TaxMode.Regular, false, 0m, new[] { 1m, 1m }));
        }
    }
}
