using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using POSSystem.Data;
using POSSystem.Help;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // HELP4: money that was typed wrong, put right from the Help box through the corrections of the app itself. Every way: the card
    // changes nothing, Yes changes it, Undo (where there is one) brings everything back, and the old line always stays.
    public static class HelpChangeMoney
    {
        private const string Pin = "4321";

        public static HelpChangeShop Open(WebApplicationFactory<Program> factory, Action<DbContextOptionsBuilder>? database = null)
        {
            var shop = new HelpChangeShop(factory, database);
            shop.Db(db =>
            {
                var outlet = db.Outlets.Single(o => o.Id == 1);
                outlet.BusinessDayStartHour = TestBusinessDay.SafeStartHour(outlet.TimeZone, DateTime.UtcNow);
                db.SaveChanges();
            });
            return shop;
        }

        public static async Task Manager(HelpChangeShop shop)
        {
            var id = (await Post(shop, "admin", "/api/staff", new { email = "meena@test.local", displayName = "Meena", role = "manager", password = "Staff#2026x", isDevice = false })).GetProperty("id").GetString();
            Assert.Equal(HttpStatusCode.NoContent, (await shop.As("admin").PutAsJsonAsync($"/api/staff/{id}/pin", new { pin = Pin })).StatusCode);
        }

        public static async Task<JsonElement> Post(HelpChangeShop shop, string role, string path, object body) => await HelpChangeShop.Read(await shop.As(role).PostAsJsonAsync(path, body));

        private static async Task<JsonElement> Get(HelpChangeShop shop, string role, string path) => await HelpChangeShop.Read(await shop.As(role).GetAsync(path));

        private static async Task<decimal> FoodDrawer(HelpChangeShop shop) => (await Get(shop, "cashier", "/api/shifts/current")).GetProperty("shift").GetProperty("expectedCash").GetDecimal();

        public static async Task<decimal> Drawer(HelpChangeShop shop) => (await Get(shop, "cashier", "/api/retail/shifts/current")).GetProperty("shift").GetProperty("expectedCash").GetDecimal();

        public static async Task<int> Product(HelpChangeShop shop, string name, decimal price, decimal? cost = null) =>
            (await Post(shop, "admin", "/api/retail/products", new { name, gstRate = 5m, mrp = price, sellingPrice = price, unit = "pack", costPrice = cost })).GetProperty("id").GetInt32();

        public static async Task<HelpChangeCardDto> Log(HelpChangeShop shop, HelpChangeCardDto done, bool undo)
        {
            var line = (await shop.Log())[0];
            Assert.Equal((done.Change!.Id, undo, undo), (line.Id, line.MayUndo, done.WayBack));
            return done;
        }

        // A food bill: cash becomes UPI with the PIN of the manager, and cash again.
        public static async Task FoodPayment(HelpChangeShop shop)
        {
            await Post(shop, "cashier", "/api/shifts/open", new { openingCash = 1000 });
            var (order, _) = await shop.Order(shop.Table);
            var bill = await Post(shop, "cashier", $"/api/orders/{order}/bill", new { });
            var (id, number, total) = (bill.GetProperty("id").GetInt32(), bill.GetProperty("invoiceNumber").GetString()!, bill.GetProperty("total").GetDecimal());
            await Post(shop, "cashier", $"/api/bills/{id}/payments", new { method = "cash", amount = total, tendered = total, version = bill.GetProperty("version").GetInt32() });
            string Seen()
            {
                var text = "";
                shop.Db(db => text = string.Join(";", db.Bills.Include(b => b.Payments).Where(b => b.Id == id).AsEnumerable().SelectMany(b => b.Payments.Select(p => $"{b.Status} {b.Total:0.00} {p.Method} {p.Amount:0.00}"))));
                return text;
            }
            var before = Seen();
            Assert.Equal(1000m + total, await FoodDrawer(shop));

            var asked = new HelpChangeRequest(ChangeKinds.PayMethod, Number: number, To: "upi");
            var card = await shop.Card(asked, "cashier");
            Assert.Equal(("card", true, true, "bill"), (card.State, card.NeedsPin, card.WayBack, card.Thing!.Kind));
            Assert.Equal(("cash", "upi"), (card.Lines!.Single().Before, card.Lines!.Single().After));
            Assert.Equal(HttpStatusCode.Forbidden, (await shop.Yes(asked, card, "cashier")).StatusCode);
            Assert.Equal(before, Seen());
            Assert.Empty(await shop.Log());

            var done = await HelpChangeShop.Said(await shop.Yes(asked with { Pin = Pin }, card, "cashier"));
            Assert.Equal(("done", "Meena"), (done.State, done.Change!.ApprovedBy));
            Assert.Contains("Upi", Seen());
            Assert.Equal(1000m, await FoodDrawer(shop));
            Assert.Equal("noCash", (await shop.Card(asked)).Refusal!.Key);
            Assert.Equal("done", (await shop.Undo(done, "manager")).State);
            Assert.Equal(before, Seen());
            Assert.Equal(1000m + total, await FoodDrawer(shop));
            await shop.TwoLines(ChangeKinds.PayMethod);
            shop.Db(db => Assert.Equal(new[] { true, false }, db.PaymentChanges.OrderBy(c => c.Id).Select(c => c.ToUpi)));
        }

        // A grocery bill: all cash becomes all UPI and back; half and half has no way back from here, and the card says so.
        public static async Task GroceryPayment(HelpChangeShop shop)
        {
            var atta = await Product(shop, "Atta Zafran 5 kg", 200m);
            await Post(shop, "cashier", "/api/retail/shifts/open", new { openingCash = 100m });
            async Task<(int Id, string No)> Sell(decimal cash, decimal upi)
            {
                var sale = await Post(shop, "cashier", "/api/retail/sales", new { lines = new[] { new { productId = atta, quantity = 1m } }, cash, upi });
                return (sale.GetProperty("id").GetInt32(), sale.GetProperty("billNo").GetString()!);
            }
            (decimal, decimal) Paid(int id)
            {
                (decimal, decimal) paid = default;
                shop.Db(db => paid = db.RetailSales.Where(s => s.Id == id).AsEnumerable().Select(s => (s.Cash - s.Change, s.Upi)).Single());
                return paid;
            }
            var (first, no) = await Sell(500m, 0m);
            var asked = new HelpChangeRequest(ChangeKinds.PayMethod, Number: no, To: "upi");
            var card = await shop.Card(asked, "cashier");
            Assert.True(card.State == "card" && card.NeedsPin && card.WayBack, $"{card.State} {card.Refusal} {card.Things?.Count}");
            Assert.Equal(HttpStatusCode.Forbidden, (await shop.Yes(asked with { Pin = "9999" }, card, "cashier")).StatusCode);
            var done = await HelpChangeShop.Said(await shop.Yes(asked with { Pin = Pin }, card, "cashier"));
            Assert.Equal("done", done.State);
            Assert.Equal((0m, 200m), Paid(first));
            Assert.Equal(100m, await Drawer(shop));
            Assert.Equal("done", (await shop.Undo(done)).State);
            Assert.Equal((200m, 0m), Paid(first));
            Assert.Equal(300m, await Drawer(shop));
            await shop.TwoLines(ChangeKinds.PayMethod);

            var (second, split) = await Sell(120m, 80m);
            var half = await shop.Card(asked with { Number = split });
            Assert.Equal(("card", false), (half.State, half.WayBack));
            Assert.Equal(new[] { ("cash", "120", "0"), ("upi", "80", "200") }, half.Lines!.Select(l => (l.Key, Short(l.Before), Short(l.After))));
            var all = await Log(shop, await shop.Do(asked with { Number = split }), undo: false);
            Assert.Equal((0m, 200m), Paid(second));
            Assert.Equal("noWayBack", (await shop.UndoCard(all)).Refusal!.Key);
        }

        private static string Short(string? money) => decimal.Parse(money!, System.Globalization.CultureInfo.InvariantCulture).ToString("0.##", System.Globalization.CultureInfo.InvariantCulture);

        // An expense of today: another amount, back again, and taken out altogether.
        public static async Task Expenses(HelpChangeShop shop)
        {
            await Post(shop, "cashier", "/api/shifts/open", new { openingCash = 2000m });
            async Task Spend(string category, decimal amount, string note) =>
                Assert.True((await shop.As("cashier").PostAsJsonAsync("/api/expenses", new { category, amount, paidFrom = "till", note })).IsSuccessStatusCode);
            await Spend("Milk", 500m, "Amul");
            await Spend("Gas", 900m, "Bharat");
            decimal Total()
            {
                var total = 0m;
                shop.Db(db => total = db.Expenses.Sum(e => e.Amount));
                return total;
            }
            Assert.Equal(600m, await FoodDrawer(shop));
            Assert.Equal("which", (await shop.Card(new HelpChangeRequest(ChangeKinds.Expense, Value: 50m))).State);

            var asked = new HelpChangeRequest(ChangeKinds.Expense, Name: "milk", Value: 50m);
            var card = await shop.Card(asked, "cashier");
            Assert.True(card.State == "card" && card.Needs!.Contains("reason") && card.WayBack, $"{card.State} {card.Refusal}");
            Assert.Equal(HttpStatusCode.BadRequest, (await shop.Yes(asked, card, "cashier")).StatusCode);
            Assert.Equal(1400m, Total());
            var done = await shop.Do(asked with { Reason = "One zero too many" }, "cashier");
            Assert.Equal((950m, 1050m), (Total(), await FoodDrawer(shop)));
            var back = await shop.Undo(done, "cashier");
            Assert.True(back.State == "done", $"{back.State} {back.Refusal}");
            Assert.Equal((1400m, 600m), (Total(), await FoodDrawer(shop)));
            await shop.TwoLines(ChangeKinds.Expense);
            // Four of milk stay: the wrong one, its correction, the right one that was taken back too, and the first amount again.
            shop.Db(db => Assert.Equal(5, db.Expenses.Count(e => e.Category == "Milk")));

            var gone = new HelpChangeRequest(ChangeKinds.RemoveExpense, Name: "gas", Reason: "Did not happen");
            Assert.False((await shop.Card(gone)).WayBack);
            await Log(shop, await shop.Do(gone), undo: false);
            Assert.Equal((500m, 1500m), (Total(), await FoodDrawer(shop)));
            // It is not found again; the box shows what is left.
            Assert.DoesNotContain((await shop.Card(gone)).Things ?? new List<LookThing>(), t => t.Name.StartsWith("Gas", StringComparison.Ordinal));
            Assert.Equal("notYours", (await shop.Card(asked, "waiter")).State);
            foreach (var wrong in new decimal?[] { null, 0m, -5m, 2_000_000m }) Assert.Equal("expenseRange", (await shop.Card(asked with { Value = wrong })).Refusal!.Key);
        }

        // A khata payment typed wrong goes back on the khata; a supplier bill typed wrong takes its stock out again.
        public static async Task KhataAndSupplier(HelpChangeShop shop)
        {
            var soap = await Product(shop, "Soap Zafran", 40m, 30m);
            var ramesh = (await Post(shop, "admin", "/api/retail/khata/customers", new { name = "Ramesh Zafran", creditLimit = 500m })).GetProperty("id").GetInt32();
            await Post(shop, "cashier", "/api/retail/shifts/open", new { openingCash = 100m });
            await Post(shop, "cashier", "/api/retail/sales", new { lines = new[] { new { productId = soap, quantity = 5m } }, cash = 0m, upi = 0m, khata = 200m, customerId = ramesh });
            await Post(shop, "cashier", $"/api/retail/khata/customers/{ramesh}/payments", new { amount = 150m, mode = "cash" });
            Assert.Equal(250m, await Drawer(shop));

            var asked = new HelpChangeRequest(ChangeKinds.TakeBackKhata, Name: "ramesh");
            Assert.Equal("notYours", (await shop.Card(asked, "cashier")).State);
            var card = await shop.Card(asked, "manager");
            Assert.Equal(("card", false, "50", "200"), (card.State, card.WayBack, Short(card.Lines!.Single().Before), Short(card.Lines!.Single().After)));
            Assert.Equal("missing", (await shop.Card(asked with { Name = "suresh" }, "manager")).State);
            await Log(shop, await shop.Do(asked with { Reason = "15, not 150" }, "manager"), undo: false);
            Assert.Equal(200m, (await Get(shop, "admin", $"/api/retail/khata/customers/{ramesh}")).GetProperty("customer").GetProperty("balance").GetDecimal());
            Assert.Equal(100m, await Drawer(shop));
            Assert.Equal("missing", (await shop.Card(asked)).State);

            decimal OnHand()
            {
                var held = 0m;
                shop.Db(db => held = db.RetailStockMoves.Where(m => m.RetailProductId == soap).Sum(m => m.Quantity));
                return held;
            }
            var stock = OnHand();
            await Post(shop, "admin", "/api/retail/purchases", new { supplier = "Shree Traders", billNo = "ST-7", billDate = DateTime.UtcNow.Date.AddDays(-1), lines = new[] { new { productId = soap, quantity = 100m, costPrice = 25m } } });
            Assert.Equal(stock + 100m, OnHand());
            var bill = new HelpChangeRequest(ChangeKinds.CancelPurchase, Number: "st-7", Reason: "10, not 100");
            Assert.Equal("notYours", (await shop.Card(bill, "cashier")).State);
            Assert.False((await shop.Card(bill)).WayBack);
            await Log(shop, await shop.Do(bill), undo: false);
            Assert.Equal(stock, OnHand());
            Assert.Equal("missing", (await shop.Card(bill)).State);
            shop.Db(db => Assert.Equal("10, not 100", db.RetailPurchases.Single().CancelReason));
        }

        // Cash in and out of the drawer of the open shift. The way back is the same amount the other way round.
        public static async Task DrawerCash(HelpChangeShop shop)
        {
            var asked = new HelpChangeRequest(ChangeKinds.CashOut, Value: 200m, Reason: "Milk");
            Assert.Equal("missing", (await shop.Card(asked, "cashier")).State);
            await Post(shop, "cashier", "/api/retail/shifts/open", new { openingCash = 1000m });
            var done = await shop.Do(asked, "cashier");
            Assert.Equal(800m, await Drawer(shop));
            Assert.Equal("shiftOver", (await shop.UndoCard(done)).Refusal!.Key);
            Assert.Equal("done", (await shop.Undo(done, "cashier")).State);
            Assert.Equal(1000m, await Drawer(shop));
            await shop.TwoLines(ChangeKinds.CashOut);
            shop.Db(db => Assert.Equal(2, db.RetailCashMoves.Count()));
            Assert.Equal(("drawerLow", 1000m), (await shop.Card(asked with { Value = 1200m }, "cashier")).Refusal is { } low ? (low.Key, low.Amount!.Value) : default);
            var put = await shop.Do(new HelpChangeRequest(ChangeKinds.CashIn, Value: 500m, Reason: "Change from the bank"), "cashier");
            Assert.Equal(1500m, await Drawer(shop));
            await Post(shop, "cashier", "/api/retail/shifts/current/close", new { counts = new Dictionary<string, int> { ["500"] = 3 } });
            Assert.Equal("shiftOver", (await shop.UndoCard(put, "cashier")).Refusal!.Key);
        }
    }

    public class HelpChangeMoneyTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public HelpChangeMoneyTests(WebApplicationFactory<Program> factory) => _factory = factory;

        [Fact]
        public async Task Cash_or_upi_of_a_food_bill()
        {
            var shop = HelpChangeMoney.Open(_factory);
            await HelpChangeMoney.Manager(shop);
            await HelpChangeMoney.FoodPayment(shop);
        }

        [Fact]
        public async Task Cash_or_upi_of_a_grocery_bill()
        {
            var shop = HelpChangeMoney.Open(_factory);
            await HelpChangeMoney.Manager(shop);
            await HelpChangeMoney.GroceryPayment(shop);
        }

        [Fact]
        public Task An_expense_of_today() => HelpChangeMoney.Expenses(HelpChangeMoney.Open(_factory));

        [Fact]
        public Task A_khata_payment_and_a_supplier_bill() => HelpChangeMoney.KhataAndSupplier(HelpChangeMoney.Open(_factory));

        [Fact]
        public Task Cash_in_and_out_of_the_drawer() => HelpChangeMoney.DrawerCash(HelpChangeMoney.Open(_factory));

        [Fact]
        public async Task A_payment_of_another_day_and_the_bill_of_another_shop_stay_as_they_are()
        {
            var shop = HelpChangeMoney.Open(_factory);
            shop.Db(db =>
            {
                db.Bills.Add(new Bill { OutletId = 1, InvoiceNumber = "OLD/1", Status = BillStatus.Paid, Total = 100m, Payments = { new BillPayment { Method = PaymentMethod.Cash, Amount = 100m, ReceivedAt = DateTime.UtcNow.AddDays(-3) } } });
                db.SaveChanges();
            });
            var asked = new HelpChangeRequest(ChangeKinds.PayMethod, Number: "OLD/1", To: "upi");
            Assert.Equal("payDay", (await shop.Card(asked)).Refusal?.Key);
            var other = await shop.As("admin", 2).PostAsJsonAsync("/api/help/change/card", asked);
            Assert.True(!other.IsSuccessStatusCode || (await HelpChangeShop.Said(other)).State is "missing" or "notYours", other.StatusCode.ToString());
            Assert.NotEqual("card", (await shop.Card(asked with { To = "card" })).State);
        }
    }

    // The same on real PostgreSQL: the corrections save inside the transaction of the Help box, with its line in the log.
    [Collection("Postgres")]
    public class HelpChangeMoneyPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public HelpChangeMoneyPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory) => (_pg, _factory) = (pg, factory);

        private HelpChangeShop? Shop()
        {
            if (_pg.Container == null)
            {
                Assert.True(string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CI")), "Docker is required in CI: " + _pg.DockerError);
                return null;
            }
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container.GetConnectionString()) { Database = "help4m_" + Guid.NewGuid().ToString("N") }.ConnectionString;
            return HelpChangeMoney.Open(_factory, o => o.UseNpgsql(cs));
        }

        [Fact]
        public async Task Payments_and_expenses()
        {
            if (Shop() is not { } shop) return;
            await HelpChangeMoney.Manager(shop);
            await HelpChangeMoney.FoodPayment(shop);
        }

        [Fact]
        public async Task Grocery_payments()
        {
            if (Shop() is not { } shop) return;
            await HelpChangeMoney.Manager(shop);
            await HelpChangeMoney.GroceryPayment(shop);
        }

        [Fact]
        public async Task An_expense_corrected_and_back()
        {
            if (Shop() is not { } shop) return;
            await HelpChangeMoney.Expenses(shop);
        }

        [Fact]
        public async Task Khata_supplier_and_drawer()
        {
            if (Shop() is not { } shop) return;
            await HelpChangeMoney.KhataAndSupplier(shop);
        }

        [Fact]
        public async Task Two_people_correct_the_same_expense_and_one_does()
        {
            if (Shop() is not { } shop) return;
            await HelpChangeMoney.Post(shop, "cashier", "/api/shifts/open", new { openingCash = 2000m });
            await shop.As("cashier").PostAsJsonAsync("/api/expenses", new { category = "Milk", amount = 500m, paidFrom = "till" });
            var asked = new HelpChangeRequest(ChangeKinds.Expense, Name: "milk", Value: 50m, Reason: "Typed wrong");
            var card = await shop.Card(asked);
            var answers = await Task.WhenAll(shop.Yes(asked, card), shop.Yes(asked, card, "manager"));
            var states = new List<string>();
            foreach (var answer in answers) states.Add(answer.IsSuccessStatusCode ? (await HelpChangeShop.Said(answer)).State : "refused");
            Assert.Single(states, s => s == "done");
            Assert.Single(await shop.Log());
            shop.Db(db => Assert.Equal((3, 50m), (db.Expenses.Count(), db.Expenses.Sum(e => e.Amount))));
        }
    }
}
