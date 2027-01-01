using System.Linq;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using POSSystem.Help;
using POSSystem.Platform;
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // HELP4 for a grocery shop: price, product off and on, stock count, bill on hold; each one done, undone and compared.
    public class HelpChangeRetailTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly HelpChangeShop _shop;

        public HelpChangeRetailTests(WebApplicationFactory<Program> factory) => _shop = new HelpChangeShop(factory);

        private async Task<int> Product(string name, decimal price, decimal? mrp = null, string unit = "piece", decimal? cost = null) =>
            (await HelpChangeShop.Read(await _shop.As("admin").PostAsJsonAsync("/api/retail/products", new { name, gstRate = 5m, mrp = mrp ?? price, sellingPrice = price, unit, costPrice = cost }))).GetProperty("id").GetInt32();

        private async Task<int> Hold(int product, decimal quantity, string? holdName) =>
            (await HelpChangeShop.Read(await _shop.As("cashier").PostAsJsonAsync("/api/retail/sales", new { lines = new[] { new { productId = product, quantity } }, hold = true, holdName }))).GetProperty("id").GetInt32();

        private async Task<string> Held() => (await HelpChangeShop.Read(await _shop.As("cashier").GetAsync("/api/retail/sales/held"))).GetRawText();

        private string Seen(int product)
        {
            var text = "";
            _shop.Db(db => text = db.RetailProducts.Where(p => p.Id == product).Select(p => $"{p.SellingPrice:0.00} {p.Mrp:0.00} {p.IsActive}").Single()
                + $" {db.RetailStockMoves.Where(m => m.RetailProductId == product).Sum(m => (decimal?)m.Quantity) ?? 0m:0.000}");
            return text;
        }

        [Fact]
        public async Task A_selling_price_and_back()
        {
            var tea = await Product("Tea Zafran 250 g", 90m, 120m, cost: 80m);
            var before = Seen(tea);
            var asked = new HelpChangeRequest(ChangeKinds.Price, Name: "tea zafran", Value: 100m);
            var done = await _shop.Do(asked, "manager");
            Assert.StartsWith("100", Seen(tea));
            Assert.Equal("done", (await _shop.Undo(done, "manager")).State);
            Assert.Equal(before, Seen(tea));
            await _shop.TwoLines(ChangeKinds.Price);

            var over = (await _shop.Card(asked with { Value = 125m })).Refusal!;
            Assert.Equal(("overMrp", 120m, "/retail/products"), (over.Key, over.Amount!.Value, over.Page!));
            Assert.Contains("belowCost", (await _shop.Card(asked with { Value = 70m })).Also!);
            foreach (var wrong in new decimal?[] { null, 0m, -1m }) Assert.Equal("priceRange", (await _shop.Card(asked with { Value = wrong })).Refusal!.Key);
            Assert.Equal("notYours", (await _shop.Card(asked, "cashier")).State);
        }

        [Fact]
        public async Task A_product_off_the_counter_and_back()
        {
            var soap = await Product("Soap Zafran", 35m);
            var before = Seen(soap);
            var done = await _shop.Do(new HelpChangeRequest(ChangeKinds.Remove, Name: "soap zafran"));
            Assert.Contains("False", Seen(soap));
            Assert.Equal("done", (await _shop.Undo(done)).State);
            Assert.Equal(before, Seen(soap));
            await _shop.TwoLines(ChangeKinds.Remove);
            Assert.Equal("alreadyOn", (await _shop.Card(new HelpChangeRequest(ChangeKinds.Available, Name: "soap zafran"))).Refusal!.Key);
            await _shop.Do(new HelpChangeRequest(ChangeKinds.Remove, Name: "soap zafran"));
            Assert.Equal("alreadyOff", (await _shop.Card(new HelpChangeRequest(ChangeKinds.Remove, Name: "soap zafran"))).Refusal!.Key);
            await _shop.Do(new HelpChangeRequest(ChangeKinds.Available, Name: "soap zafran"));
            Assert.Equal(before, Seen(soap));
        }

        [Fact]
        public async Task A_stock_count_and_back_with_sales_in_between()
        {
            var atta = await Product("Atta Zafran", 50m);
            await _shop.Do(new HelpChangeRequest(ChangeKinds.Stock, Name: "atta zafran", Value: 10m));
            var before = Seen(atta);
            var asked = new HelpChangeRequest(ChangeKinds.Stock, Name: "atta zafran", Value: 7m);
            var done = await _shop.Do(asked);
            Assert.Equal(("stock", "10", "7"), (done.Lines![0].Key, done.Lines[0].Before, done.Lines[0].After));
            await HelpChangeShop.Read(await _shop.As("cashier").PostAsJsonAsync("/api/retail/sales", new { lines = new[] { new { productId = atta, quantity = 2m } }, cash = 1000m }));
            // The sale stays: 10 before the count, 2 sold.
            Assert.Equal("done", (await _shop.Undo(done)).State);
            Assert.EndsWith(" 8.000", Seen(atta));
            Assert.EndsWith(" 10.000", before);

            var again = await _shop.Do(asked);
            await HelpChangeShop.Read(await _shop.As("admin").PostAsJsonAsync($"/api/retail/stock/{atta}/count", new { counted = 5m }));
            Assert.Equal("countedAgain", (await _shop.UndoCard(again)).Refusal!.Key);
            foreach (var wrong in new decimal?[] { null, -1m, 2.5m }) Assert.Equal("countRange", (await _shop.Card(asked with { Value = wrong })).Refusal!.Key);
            Assert.Equal("same", (await _shop.Card(asked with { Value = 5m })).Refusal!.Key);
        }

        [Fact]
        public async Task A_sale_between_the_card_and_yes_shows_the_card_again()
        {
            var salt = await Product("Salt Zafran", 25m);
            await _shop.Do(new HelpChangeRequest(ChangeKinds.Stock, Name: "salt zafran", Value: 10m));
            var asked = new HelpChangeRequest(ChangeKinds.Stock, Name: "salt zafran", Value: 9m);
            var card = await _shop.Card(asked);
            await HelpChangeShop.Read(await _shop.As("cashier").PostAsJsonAsync("/api/retail/sales", new { lines = new[] { new { productId = salt, quantity = 4m } }, cash = 1000m }));
            var said = await HelpChangeShop.Said(await _shop.Yes(asked, card));
            Assert.Equal(("changed", "6", "9"), (said.State, said.Lines![0].Before, said.Lines[0].After));
            Assert.EndsWith(" 6.000", Seen(salt));
        }

        [Fact]
        public async Task A_bill_on_hold_off_the_list_and_back()
        {
            var rice = await Product("Rice Zafran", 60m);
            await Hold(rice, 2m, "Meena ben");
            await Hold(rice, 1m, "Kiran bhai");
            var before = await Held();
            var asked = new HelpChangeRequest(ChangeKinds.RemoveHeld, Name: "meena");
            Assert.Equal(("which", 2), ((await _shop.Card(asked with { Name = null }, "cashier")).State, (await _shop.Card(asked with { Name = null }, "cashier")).Things!.Count));
            Assert.Equal("missing", (await _shop.Card(asked with { Name = "ravi" }, "cashier")).State);
            var done = await _shop.Do(asked, "cashier");
            Assert.DoesNotContain("Meena", await Held());
            // It is written down as from the counter, for the report of what was taken off.
            _shop.Db(db => Assert.Equal((RetailVoid.HeldBill, "Meena ben", 120m), db.RetailVoids.AsNoTracking().AsEnumerable().Select(v => (v.Kind, v.Name!, v.Amount)).Single()));
            Assert.Equal("done", (await _shop.Undo(done, "cashier")).State);
            Assert.Equal(before, await Held());
            await _shop.TwoLines(ChangeKinds.RemoveHeld);
            Assert.Equal("notYours", (await _shop.Card(asked, "waiter")).State);
        }

        [Fact]
        public async Task A_bill_that_was_taken_off_is_in_no_list_and_no_report_and_gets_a_new_name_when_the_old_one_is_used()
        {
            var rice = await Product("Rice Zafran", 60m);
            var id = await Hold(rice, 2m, "Meena ben");
            var done = await _shop.Do(new HelpChangeRequest(ChangeKinds.RemoveHeld, Name: "meena"), "cashier");
            Assert.Equal("[]", await Held());
            Assert.NotEqual(HttpStatusCode.OK, (await _shop.As("cashier").PostAsJsonAsync("/api/retail/sales", new { heldSaleId = id, lines = new[] { new { productId = rice, quantity = 2m } }, cash = 500m })).StatusCode);
            await Hold(rice, 1m, "Meena ben");
            var back = await _shop.UndoCard(done, "cashier");
            Assert.Equal(("name", "Meena ben", "Meena ben 2"), (back.Lines![1].Key, back.Lines[1].Before, back.Lines[1].After));
            Assert.Equal("done", (await _shop.Undo(done, "cashier")).State);
            Assert.Contains("Meena ben 2", await Held());
        }

        [Fact]
        public async Task A_cashier_needs_the_pin_of_a_manager_for_both_ways_when_the_shop_asks_for_it()
        {
            var owner = _shop.As("admin");
            var manager = (await HelpChangeShop.Read(await owner.PostAsJsonAsync("/api/staff", new { email = "asha@test.local", displayName = "Asha", role = "manager", password = "Staff#2026x", isDevice = false }))).GetProperty("id").GetString();
            Assert.Equal(HttpStatusCode.NoContent, (await owner.PutAsJsonAsync($"/api/staff/{manager}/pin", new { pin = "1234" })).StatusCode);
            await HelpChangeShop.Read(await owner.PutAsJsonAsync("/api/retail/settings", new { voidPinRequired = true }));
            await Hold(await Product("Rice Zafran", 60m), 2m, "Meena ben");

            var asked = new HelpChangeRequest(ChangeKinds.RemoveHeld, Name: "meena");
            var card = await _shop.Card(asked, "cashier");
            Assert.True(card.NeedsPin);
            Assert.False((await _shop.Card(asked, "manager")).NeedsPin);
            async Task<string?> Code(string? pin) => JsonDocument.Parse(await (await _shop.Yes(asked with { Pin = pin }, card, "cashier")).Content.ReadAsStringAsync()).RootElement.GetProperty("code").GetString();
            Assert.Equal("pin-required", await Code(null));
            Assert.Equal("wrong-pin", await Code("4321"));
            Assert.Contains("Meena", await Held());
            Assert.Empty(await _shop.Log());
            var done = await HelpChangeShop.Said(await _shop.Yes(asked with { Pin = "1234" }, card, "cashier"));
            Assert.Equal(("done", "Asha"), (done.State, done.Change!.ApprovedBy));

            var undo = await _shop.UndoCard(done, "cashier");
            Assert.True(undo.NeedsPin);
            var path = $"/api/help/change/{done.Change.Id}/undo";
            Assert.Equal(HttpStatusCode.Forbidden, (await _shop.As("cashier").PostAsJsonAsync(path, new HelpUndoRequest(Stamp: undo.Stamp))).StatusCode);
            Assert.Equal("done", (await HelpChangeShop.Said(await _shop.As("cashier").PostAsJsonAsync(path, new HelpUndoRequest(Pin: "1234", Stamp: undo.Stamp)))).State);
            Assert.Contains("Meena", await Held());
        }
    }
}
