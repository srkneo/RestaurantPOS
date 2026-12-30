using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Help;
using POSSystem.Inventory;
using POSSystem.Models;
using POSSystem.Orders;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // HELP3: the Help box answers questions about real orders, bills, tables, prices and stock, only what the role may see, and changes nothing.
    public class HelpLookTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;
        private int _table, _paneer, _cola, _stock;

        public HelpLookTests(WebApplicationFactory<Program> factory)
        {
            var dbName = Guid.NewGuid().ToString();
            _factory = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
            }));
            Db(db =>
            {
                var outlet = db.Outlets.Single(o => o.Id == 1);
                var settings = outlet.GetSettings();
                settings.TaxMode = TaxMode.None;
                settings.CashierMaxDiscountPercent = 10;
                outlet.Settings = settings.ToJson();
                var mains = new MenuCategory { Name = "Mains", SortOrder = 1 };
                db.MenuCategories.Add(mains);
                var table = new RestaurantTable { TableNumber = "T55", QRCodeString = "t1-5", SortOrder = 5 };
                db.RestaurantTables.AddRange(table, new RestaurantTable { TableNumber = "A55", QRCodeString = "t1-a5", SortOrder = 6 });
                db.SaveChanges();
                var paneer = new MenuItem { Name = "Paneer Tikka", Price = 220m, Category = "Mains", CategoryId = mains.Id };
                var cola = new MenuItem { Name = "Cola", Price = 60m, Category = "Mains", CategoryId = mains.Id };
                db.MenuItems.AddRange(paneer, cola, new MenuItem { Name = "Paneer Butter Masala", Price = 240m, Category = "Mains", CategoryId = mains.Id, IsAvailable = false });
                var stock = new StockItem { Name = "Paneer", Unit = "kg", Quantity = 2.5m, LowLevel = 3m };
                db.StockItems.Add(stock);
                db.Users.Add(new AppUser { Id = "asha", UserName = "asha@pos.local", Email = "asha@pos.local", DisplayName = "Asha", TenantId = 1, OutletId = 1 });
                db.SaveChanges();
                (_table, _paneer, _cola, _stock) = (table.Id, paneer.Id, cola.Id, stock.Id);
            });
        }

        private void Db(Action<AppDbContext> work)
        {
            using var scope = _factory.Services.CreateScope();
            work(scope.ServiceProvider.GetRequiredService<AppDbContext>());
        }

        private HttpClient As(string role, int tenant = 1, string name = "Ravi")
        {
            var client = _factory.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant.ToString());
            client.DefaultRequestHeaders.Add("X-Test-User", "asha");
            client.DefaultRequestHeaders.Add("X-Test-Name", name);
            return client;
        }

        private async Task<HelpLookDto> Look(string path, string role = "admin", int tenant = 1) => (await As(role, tenant).GetFromJsonAsync<HelpLookDto>("/api/help/look/" + path))!;

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.IsSuccessStatusCode, $"{(int)response.StatusCode}: {body}");
            return JsonDocument.Parse(body).RootElement.Clone();
        }

        private async Task<(int Id, int Token)> Order(int? table = null, int quantity = 2, string role = "waiter")
        {
            var said = await Read(await As(role).PostAsJsonAsync("/api/orders", new
            {
                orderType = table is null ? "Takeaway" : "DineIn", table, customerName = table is null ? "Meena" : null,
                items = new[] { new { menuItemId = _paneer, quantity }, new { menuItemId = _cola, quantity = 1 } }
            }));
            return (said.GetProperty("orderId").GetInt32(), said.GetProperty("tokenNumber").GetInt32());
        }

        private async Task<JsonElement> Bill(int orderId, decimal? percent = null, string role = "admin") =>
            await Read(await As(role).PostAsJsonAsync($"/api/orders/{orderId}/bill", new { discountPercent = percent }));

        private async Task Cancel(int orderId, string reason) =>
            await Read(await As("cashier").PostAsJsonAsync($"/api/orders/{orderId}/cancel", new { reason, version = 1 }));

        private static LookFact Fact(HelpLookDto said, string key) => Assert.Single(said.Facts!, f => f.Key == key);

        [Fact]
        public async Task Why_was_the_order_not_taken_says_the_reason_and_only_the_owner_hears_who()
        {
            var (id, token) = await Order(_table);
            await Cancel(id, "Guest left");

            var said = await Look($"order?topic=why&number={token}");
            Assert.Equal("found", said.State);
            Assert.Equal((token.ToString(), "T55"), (said.Thing!.Name, said.Thing.Table));
            Assert.Equal("order.cancelled", said.Facts![0].Key);
            Assert.Equal("Guest left", said.Facts[0].Reason);
            Assert.Equal("Asha", Fact(said, "order.cancelledBy").By);
            Assert.Equal("Ravi", Fact(said, "order.taken").By);

            foreach (var role in new[] { "manager", "cashier", "waiter", "kitchen" })
            {
                var other = await Look($"order?topic=who&number={token}", role);
                Assert.Contains(other.Facts!, f => f.Key == "order.cancelledAskOwner");
                Assert.DoesNotContain(other.Facts!, f => f.By == "Asha");
            }
        }

        [Fact]
        public async Task An_order_that_waits_says_since_when_and_what_is_on_it()
        {
            var (id, token) = await Order(quantity: 3);
            var said = await Look($"order?number={token}", "waiter");
            Assert.Equal("order.waiting", said.Facts![0].Key);
            Assert.NotNull(said.Facts[0].At);
            Assert.Equal((4m, "3 x Paneer Tikka, 1 x Cola"), (Fact(said, "items").Count!.Value, Fact(said, "items").Text));
            Assert.Equal("order.noBill", Assert.Single(said.Facts, f => f.Topics == "paid").Key);
            await As("kitchen").PutAsJsonAsync($"/api/orders/{id}/status", new { status = "Preparing" });
            Assert.Equal("order.preparing", (await Look($"order?number={token}")).Facts![0].Key);
        }

        [Fact]
        public async Task No_order_with_that_number_says_the_last_one()
        {
            var (_, token) = await Order();
            var said = await Look("order?number=745");
            Assert.Equal(("missing", token.ToString()), (said.State, said.Last));
            Assert.Equal(("missing", "0"), ((await Look("order?number=745&day=2020-01-01")).State, (await Look("order?number=745&day=2020-01-01")).Last ?? "0"));
        }

        [Fact]
        public async Task Without_a_number_it_asks_which_one_and_never_picks()
        {
            var (first, _) = await Order(_table);
            var (second, _) = await Order();
            await Cancel(first, "Wrong table");

            var all = await Look("order");
            Assert.Equal("which", all.State);
            Assert.Null(all.Facts);
            Assert.Equal(new[] { second, first }, all.Things!.Select(t => t.Id));
            // "Why was the order cancelled?" only offers cancelled ones, but still asks.
            var why = await Look("order?topic=why");
            Assert.Equal(("which", first), (why.State, Assert.Single(why.Things!).Id));
            Assert.Equal("Wrong table", (await Look($"order/{first}?topic=why")).Facts![0].Reason);
            Assert.Equal(first, Assert.Single((await Look("order?table=55")).Things!).Id);
        }

        [Fact]
        public async Task The_same_token_of_an_earlier_day_is_a_question()
        {
            var (id, token) = await Order();
            Db(db =>
            {
                db.CurrentTenantId = 1;
                var order = db.KitchenOrders.Single(o => o.Id == id);
                order.BusinessDate = order.BusinessDate.AddDays(-2);
                db.SaveChanges();
            });
            var said = await Look($"order?number={token}");
            Assert.Equal(("which", id), (said.State, Assert.Single(said.Things!).Id));
            var day = said.Things![0].Day!.Value;
            Assert.Equal("found", (await Look($"order?number={token}&day={day:yyyy-MM-dd}")).State);
            Assert.Equal(HttpStatusCode.BadRequest, (await As("admin").GetAsync("/api/help/look/order?day=yesterday")).StatusCode);
        }

        [Fact]
        public async Task Is_the_bill_paid()
        {
            var (id, _) = await Order(_table);
            var bill = await Bill(id);
            var (number, total) = (bill.GetProperty("invoiceNumber").GetString()!, bill.GetProperty("total").GetDecimal());
            var short1 = int.Parse(number.Split('/')[^1]);

            var open = await Look($"bill?topic=paid&number={short1}", "cashier");
            Assert.Equal(("bill.notPaid", total), (open.Facts![0].Key, open.Facts[0].Amount!.Value));
            Assert.Equal(id, bill.GetProperty("orderId").GetInt32());
            Assert.Single((await Look("unpaid", "cashier")).Things!);

            await Read(await As("cashier").PostAsJsonAsync($"/api/bills/{bill.GetProperty("id").GetInt32()}/payments", new { method = "Upi", amount = total, version = bill.GetProperty("version").GetInt32() }));
            var paid = await Look($"bill?topic=paid&number={Uri.EscapeDataString(number.ToLowerInvariant())}", "manager");
            Assert.Equal("bill.paid", paid.Facts![0].Key);
            Assert.Equal((total, "Asha"), (Fact(paid, "pay.upiBy").Amount!.Value, Fact(paid, "pay.upiBy").By));
            Assert.Equal("Ravi", Fact(paid, "bill.madeBy").By);
            Assert.Equal(("list", 0), ((await Look("unpaid", "cashier")).State, (await Look("unpaid", "cashier")).Things!.Count));
        }

        [Fact]
        public async Task An_old_bill_by_the_mobile_number_of_the_guest()
        {
            var ids = new List<int>();
            foreach (var phone in new[] { "98250 12345", "9825099999", null })
            {
                var id = (await Bill((await Order()).Id)).GetProperty("id").GetInt32();
                Db(db =>
                {
                    var bill = db.Bills.Single(b => b.Id == id);
                    (bill.CustomerPhone, bill.BusinessDate) = (phone, bill.BusinessDate.AddDays(-40));
                    db.SaveChanges();
                });
                ids.Add(id);
            }
            Assert.Equal(("found", ids[0]), ((await Look("bill?phone=9825012345", "cashier")).State, (await Look("bill?phone=2345", "cashier")).Thing!.Id));
            // "1" is a bill number, but four digits behind "phone" are only the end of a mobile number.
            Assert.Equal("missing", (await Look("bill?phone=0001")).State);
            Db(db => { db.Bills.Single(b => b.Id == ids[1]).CustomerPhone = "9825012345"; db.SaveChanges(); });
            Assert.Equal(("which", 2), ((await Look("bill?phone=12345")).State, (await Look("bill?phone=12345")).Things!.Count));
            Assert.Equal("notYours", (await Look("bill?phone=9825012345", "waiter")).State);
            foreach (var wrong in new[] { "123", "12345678901", "98250x2345", "" }) Assert.Equal(HttpStatusCode.BadRequest, (await As("admin").GetAsync("/api/help/look/bill?phone=" + wrong)).StatusCode);
        }

        [Fact]
        public async Task A_payment_that_was_put_right_is_told_and_only_the_owner_hears_who_allowed_it()
        {
            var bill = await Bill((await Order()).Id);
            var (id, total) = (bill.GetProperty("id").GetInt32(), bill.GetProperty("total").GetDecimal());
            var paid = await Read(await As("cashier").PostAsJsonAsync($"/api/bills/{id}/payments", new { method = "Cash", amount = total, version = bill.GetProperty("version").GetInt32() }));
            var payment = paid.GetProperty("payments")[0].GetProperty("id").GetInt32();
            await Read(await As("manager").PostAsJsonAsync($"/api/bills/{id}/payments/{payment}/method", new { method = "Upi", version = paid.GetProperty("version").GetInt32() }));
            var said = await Look($"bill/{id}?topic=paid");
            Assert.Equal(total, Fact(said, "pay.upiBy").Amount);
            Assert.Equal((total, true), (Fact(said, "pay.toUpiBy").Amount!.Value, Fact(said, "pay.toUpiBy").By!.Length > 0));
            Assert.Null(Fact(await Look($"bill/{id}?topic=paid", "cashier"), "pay.toUpi").By);
        }

        [Fact]
        public async Task Who_gave_this_discount()
        {
            var (id, _) = await Order();
            var bill = await Bill(id, percent: 8);
            var said = await Look($"bill/{bill.GetProperty("id").GetInt32()}?topic=discount");
            Assert.Equal("bill.discountBy", said.Facts![0].Key);
            Assert.Equal(("Ravi", 40m, 8m), (said.Facts[0].By, said.Facts[0].Amount!.Value, said.Facts[0].Count!.Value));
            Assert.DoesNotContain(said.Facts, f => f.Key.StartsWith("bill.discountA"));

            // Above the cashier's limit a manager allowed it; that name is in the activity log, which only the owner reads.
            Db(db =>
            {
                db.CurrentTenantId = 1;
                db.AuditLogs.Add(new AuditLog { Action = "Approve", EntityType = "KitchenOrder", EntityId = id.ToString(), Details = JsonSerializer.Serialize(new { approval = "Discount of 20% (cashier limit 10%) allowed by asha@pos.local" }) });
                db.SaveChanges();
            });
            Assert.Equal("Asha", Fact(await Look($"bill/{bill.GetProperty("id").GetInt32()}?topic=discount"), "bill.discountAllowed").By);
            var till = await Look($"bill/{bill.GetProperty("id").GetInt32()}?topic=discount", "cashier");
            Assert.Null(Fact(till, "bill.discountAskOwner").By);

            var (plain, _) = await Order();
            Assert.Equal("bill.noDiscount", (await Look($"bill/{(await Bill(plain)).GetProperty("id").GetInt32()}?topic=discount")).Facts![0].Key);
            // "Who gave this discount?" without a number offers only the bills that have one.
            Assert.Equal(bill.GetProperty("id").GetInt32(), Assert.Single((await Look("bill?topic=discount")).Things!).Id);
        }

        [Fact]
        public async Task A_void_bill_says_why_and_who()
        {
            var (id, token) = await Order();
            var bill = await Bill(id);
            await Read(await As("manager").PostAsJsonAsync($"/api/bills/{bill.GetProperty("id").GetInt32()}/void", new { reason = "Wrong items", version = 1 }));
            var said = await Look($"bill/{bill.GetProperty("id").GetInt32()}?topic=why", "cashier");
            Assert.Equal(("bill.void", "Wrong items"), (said.Facts![0].Key, said.Facts[0].Reason));
            Assert.Equal("test@pos.local", Fact(said, "bill.voidBy").By);
            Assert.Contains((await Look($"order?number={token}")).Facts!, f => f.Key == "order.bill");
        }

        [Fact]
        public async Task A_waiter_hears_if_it_is_paid_but_no_bill_and_no_money()
        {
            var (id, token) = await Order(_table);
            await Bill(id, percent: 5);
            foreach (var path in new[] { "bill?number=1", "bill", "unpaid", "bill/1" })
            {
                Assert.Equal("notYours", (await Look(path, "waiter")).State);
                Assert.Equal("notYours", (await Look(path, "kitchen")).State);
            }
            var said = await Look($"order?topic=paid&number={token}", "waiter");
            Assert.Equal("order.notPaid", said.Facts![0].Key);
            Assert.All(said.Facts, f => Assert.Null(f.Amount));
        }

        [Fact]
        public async Task A_table_says_what_is_on_it()
        {
            Assert.Equal("table.free", (await Look("table?table=55", "waiter")).Facts![0].Key);
            var (id, token) = await Order(_table);
            var busy = await Look("table?table=T-55", "waiter");
            Assert.Equal(("table.busy", token.ToString()), (busy.Facts![0].Key, busy.Also!.Name));
            Assert.Contains(busy.AlsoFacts!, f => f.Key == "order.waiting");
            await Bill(id);
            Assert.Equal("table.billed", (await Look("table?table=table 55")).Facts![0].Key);
            Assert.Equal("missing", (await Look("table?table=99")).State);
            Assert.Contains((await Look("table")).Things!, t => t.Name == "A55");
        }

        [Theory]
        [InlineData("T5", "5", true)]
        [InlineData("5", "Table 5", true)]
        [InlineData("A5", "5", false)]
        [InlineData("a-5", "A5", true)]
        [InlineData("15", "5", false)]
        [InlineData("Terrace", "errace", false)]
        [InlineData("5", " ", false)]
        public void Table_names(string number, string asked, bool same) => Assert.Equal(same, OrderLook.SameTable(number, asked));

        [Fact]
        public async Task What_does_a_dish_cost_and_why_can_it_not_be_ordered()
        {
            var one = await Look("item?topic=price&name=tikka", "waiter");
            Assert.Equal(("Paneer Tikka", "price.piece", 220m), (one.Thing!.Name, one.Facts![0].Key, one.Facts[0].Amount!.Value));
            var two = await Look("item?topic=price&name=PANEER");
            Assert.Equal(("which", 2), (two.State, two.Things!.Count));
            Assert.Equal("dish.soldOut", (await Look("item?topic=state&name=butter paneer")).Facts![0].Key);
            Assert.Equal("missing", (await Look("item?topic=price&name=pizza")).State);
            Assert.Equal("missing", (await Look("item?topic=price")).State);

            Db(db =>
            {
                db.CurrentTenantId = 1;
                db.ItemVariants.AddRange(new ItemVariant { MenuItemId = _cola, Name = "Small", Price = 40m }, new ItemVariant { MenuItemId = _cola, Name = "Large", Price = 70m, SortOrder = 1, IsAvailable = false });
                db.SaveChanges();
            });
            var sizes = (await Look("item?topic=price&name=cola")).Facts!.Where(f => f.Key.StartsWith("price.")).ToList();
            Assert.Equal(new[] { ("price.size", "Small", 40m), ("price.sizeSoldOut", "Large", 70m) }, sizes.Select(f => (f.Key, f.Text!, f.Amount!.Value)));
        }

        [Fact]
        public async Task How_much_is_left_is_for_the_people_of_the_stock_page()
        {
            var said = await Look("item?topic=stock&name=paneer", "kitchen");
            Assert.Equal(("ingredient", _stock, "stock.low", 2.5m, "kg"), (said.Thing!.Kind, said.Thing.Id, said.Facts![0].Key, said.Facts[0].Count!.Value, said.Facts[0].Text!));
            Assert.Equal("notYours", (await Look("item?topic=stock&name=paneer", "waiter")).State);
        }

        [Fact]
        public async Task Another_business_sees_nothing_of_it()
        {
            var (id, token) = await Order(_table);
            await Bill(id);
            Db(db =>
            {
                db.Tenants.Add(new Tenant { Id = 77, Name = "Other", IsActive = true });
                db.Outlets.Add(new Outlet { Id = 77, TenantId = 77, Name = "Other" });
                db.SaveChanges();
            });
            foreach (var path in new[] { $"order?number={token}", $"order/{id}", "bill?number=1", "bill/1", "table?table=55", $"table/{_table}", "item?name=cola", $"dish/{_cola}", $"ingredient/{_stock}" })
                Assert.Equal("missing", (await Look(path, tenant: 77)).State);
        }

        [Fact]
        public async Task Only_the_listed_questions_and_only_staff()
        {
            Assert.Equal(HttpStatusCode.NotFound, (await As("admin").GetAsync("/api/help/look/customers")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await As("admin").GetAsync("/api/help/look/staff/1")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As("platform").GetAsync("/api/help/look/order")).StatusCode);
            Assert.Equal(HttpStatusCode.MethodNotAllowed, (await As("admin").PostAsJsonAsync("/api/help/look/order", new { })).StatusCode);
        }

        [Fact]
        public async Task Looking_changes_nothing()
        {
            var (id, token) = await Order(_table);
            var bill = await Bill(id, percent: 5);
            string State()
            {
                var text = "";
                Db(db => { db.CurrentTenantId = 1; text = JsonSerializer.Serialize(new { o = db.KitchenOrders.Single(o => o.Id == id).Version, b = db.Bills.Single().Version, p = db.Bills.Single().PrintCount, logs = db.AuditLogs.Count(), s = db.StockMoves.Count() }); });
                return text;
            }
            var before = State();
            foreach (var path in new[] { $"order?number={token}", "bill", "unpaid", "open", "table?table=55", "item?name=paneer&topic=stock", $"bill/{bill.GetProperty("id").GetInt32()}?topic=discount" }) await Look(path);
            Assert.Equal(before, State());
        }
    }
}
