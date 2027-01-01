using System;
using System.Linq;
using System.Net;
using System.Net.Http.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using POSSystem.Help;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // HELP4: orders changed from the Help box. For every kind: the card, Yes, Undo, everything is as before, two lines in the log.
    public class HelpChangeTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly HelpChangeShop _shop;

        public HelpChangeTests(WebApplicationFactory<Program> factory) => _shop = new HelpChangeShop(factory);

        private static HelpChangeRequest Cancel(int token) => new(ChangeKinds.CancelOrder, Number: token.ToString(), Reason: "Customer left", Typed: $"cancel order {token}");

        [Fact]
        public async Task The_card_alone_changes_nothing()
        {
            var (id, token) = await _shop.Order(_shop.Table);
            var before = _shop.Seen(id);
            var card = await _shop.Card(Cancel(token), "cashier");
            Assert.Equal(("card", token.ToString(), "T55"), (card.State, card.Thing!.Name, card.Thing.Table));
            Assert.Equal(new[] { ("status", "open", "cancelled"), ("total", "500", "0") }, card.Lines!.Select(l => (l.Key, l.Before!, l.After!)));
            Assert.Equal(new[] { "reason" }, card.Needs);
            Assert.Contains("tableFree", card.Also!);
            Assert.Equal(before, _shop.Seen(id));
            Assert.Empty(await _shop.Log());
        }

        [Fact]
        public async Task Cancel_an_order_and_take_it_back()
        {
            var (id, token) = await _shop.Order(_shop.Table);
            var before = _shop.Seen(id);
            var done = await _shop.Do(Cancel(token), "cashier");
            Assert.StartsWith("Cancelled", _shop.Seen(id));
            Assert.Equal(("The cashier", "Customer left"), (done.Change!.By, done.Change.Reason));

            var back = await _shop.UndoCard(done, "cashier");
            Assert.Equal(new[] { ("status", "cancelled", "open"), ("total", "0", "500") }, back.Lines!.Select(l => (l.Key, l.Before!, l.After!)));
            Assert.Equal("done", (await _shop.Undo(done, "cashier")).State);
            Assert.Equal(before, _shop.Seen(id));
            await _shop.TwoLines(ChangeKinds.CancelOrder);
            _shop.Db(db =>
            {
                // The activity log: one cancel, the change and the undo. The undo is not a second cancel.
                var log = db.AuditLogs.AsNoTracking().Where(l => l.EntityType == nameof(KitchenOrder) || l.EntityType == nameof(HelpChange)).OrderBy(l => l.Id).Select(l => l.Action).ToList();
                Assert.Equal(new[] { "Cancelled", "Help box", "Help box undo" }, log.Order());
                Assert.Equal($"{{\"changes\":{{\"order\":[null,\"{token}\"],\"status\":[\"open\",\"cancelled\"],\"total\":[\"500\",\"0\"],\"reason\":[null,\"Customer left\"]}}}}", db.AuditLogs.AsNoTracking().Single(l => l.Action == "Help box").Details);
                Assert.Equal($"cancel order {token}", db.HelpChanges.AsNoTracking().OrderBy(c => c.Id).First().Typed);
            });
        }

        [Fact]
        public async Task A_cancel_needs_a_reason_and_is_not_done_twice()
        {
            var (id, token) = await _shop.Order();
            var asked = Cancel(token) with { Reason = " " };
            var card = await _shop.Card(asked);
            Assert.Equal(HttpStatusCode.BadRequest, (await _shop.Yes(asked, card)).StatusCode);
            Assert.StartsWith("Received", _shop.Seen(id));
            var done = await _shop.Do(Cancel(token));
            Assert.Equal("alreadyCancelled", (await HelpChangeShop.Said(await _shop.Yes(Cancel(token), card))).Refusal!.Key);
            Assert.Equal("done", (await _shop.Undo(done)).State);
            Assert.Equal("undoneAlready", (await _shop.UndoCard(done)).Refusal!.Key);
        }

        [Fact]
        public async Task Taking_an_order_back_asks_for_another_table_when_the_old_one_is_taken()
        {
            var (id, token) = await _shop.Order(_shop.Table);
            var done = await _shop.Do(Cancel(token));
            await _shop.Order(_shop.Table);
            var card = await _shop.UndoCard(done);
            Assert.Equal(new[] { "table" }, card.Needs);
            Assert.Contains(card.Options!, o => o.Name == "T77");
            Assert.DoesNotContain(card.Options!, o => o.Name == "T55");
            // Yes without a table, or with the taken one, does nothing.
            Assert.Equal("changed", (await _shop.Undo(done)).State);
            Assert.Equal("changed", (await _shop.Undo(done, to: _shop.Table.ToString())).State);
            Assert.StartsWith("Cancelled", _shop.Seen(id));
            Assert.Equal("done", (await _shop.Undo(done, to: _shop.Free.ToString())).State);
            Assert.StartsWith($"Received {_shop.Free} ", _shop.Seen(id));
        }

        [Fact]
        public async Task Change_a_quantity_and_change_it_back()
        {
            var (id, token) = await _shop.Order(_shop.Table);
            var before = _shop.Seen(id);
            var asked = new HelpChangeRequest(ChangeKinds.Quantity, Number: token.ToString(), Name: "paneer", Value: 5m);
            var card = await _shop.Card(asked, "waiter");
            Assert.Equal(new[] { ("quantity", "2", "5"), ("total", "500", "1160") }, card.Lines!.Select(l => (l.Key, l.Before!, l.After!)));
            var done = await _shop.Do(asked, "waiter");
            Assert.Contains("5 x Paneer Zafrani", _shop.Seen(id));
            Assert.Equal("done", (await _shop.Undo(done, "waiter")).State);
            Assert.Equal(before, _shop.Seen(id));
            await _shop.TwoLines(ChangeKinds.Quantity);
        }

        [Fact]
        public async Task Take_a_dish_off_and_bring_it_back_as_it_was()
        {
            var (id, token) = await _shop.Order(_shop.Table);
            _shop.Db(db =>
            {
                db.OrderItems.Single(i => i.MenuItemId == _shop.Paneer).Note = "less spicy";
                db.SaveChanges();
            });
            var before = _shop.Seen(id);
            var done = await _shop.Do(new HelpChangeRequest(ChangeKinds.Quantity, Number: token.ToString(), Name: "paneer", Value: 0m), "cashier");
            Assert.DoesNotContain("Paneer", _shop.Seen(id));
            // The price on the menu may change meanwhile: the order keeps the price it was made with.
            _shop.Db(db =>
            {
                db.MenuItems.Single(m => m.Id == _shop.Paneer).Price = 300m;
                db.SaveChanges();
            });
            Assert.Equal("done", (await _shop.Undo(done, "cashier")).State);
            Assert.Equal(before, _shop.Seen(id));
            Assert.Equal("lastLine", (await _shop.Card(new HelpChangeRequest(ChangeKinds.Quantity, Number: (await OneDish()).ToString(), Name: "cola", Value: 0m))).Refusal!.Key);
        }

        private async Task<int> OneDish() => (await HelpChangeShop.Read(await _shop.As("waiter").PostAsJsonAsync("/api/orders", new { orderType = "Takeaway", customerName = "Meena", items = new[] { new { menuItemId = _shop.Cola, quantity = 1 } } }))).GetProperty("tokenNumber").GetInt32();

        [Fact]
        public async Task Which_dish_is_asked_and_never_guessed()
        {
            var (_, token) = await _shop.Order();
            var asked = new HelpChangeRequest(ChangeKinds.Quantity, Number: token.ToString(), Name: "zafrani", Value: 3m);
            var card = await _shop.Card(asked);
            Assert.Equal(("which", 2), (card.State, card.Things!.Count));
            Assert.All(card.Things, t => Assert.Equal("line", t.Kind));
            Assert.Equal("card", (await _shop.Card(asked with { Line = card.Things[1].Id })).State);
            Assert.Equal("which", (await _shop.Card(asked with { Name = null })).State);
            Assert.Equal("noSuchLine", (await _shop.Card(asked with { Name = "dosa" })).Refusal!.Key);
            foreach (var wrong in new decimal?[] { null, -1m, 1.5m, 100000m }) Assert.Equal("quantityRange", (await _shop.Card(asked with { Name = "cola", Value = wrong })).Refusal!.Key);
            Assert.Equal("same", (await _shop.Card(asked with { Name = "cola", Value = 1m })).Refusal!.Key);
        }

        [Fact]
        public async Task Move_an_order_and_move_it_back()
        {
            var (id, token) = await _shop.Order(_shop.Table);
            var before = _shop.Seen(id);
            var asked = new HelpChangeRequest(ChangeKinds.MoveOrder, Table: "55", To: "77");
            var done = await _shop.Do(asked, "waiter");
            Assert.Equal(("table", "T55", "T77"), (done.Lines![0].Key, done.Lines[0].Before, done.Lines[0].After));
            Assert.Equal("done", (await _shop.Undo(done, "waiter")).State);
            Assert.Equal(before, _shop.Seen(id));
            await _shop.TwoLines(ChangeKinds.MoveOrder);

            Assert.Equal("noSuchTable", (await _shop.Card(asked with { To = "99" })).Refusal!.Key);
            Assert.Equal("sameTable", (await _shop.Card(asked with { To = "T55" })).Refusal!.Key);
            await _shop.Order(_shop.Free);
            Assert.Equal("tableTaken", (await _shop.Card(asked)).Refusal!.Key);
            Assert.Equal("noTable", (await _shop.Card(new HelpChangeRequest(ChangeKinds.MoveOrder, Number: (await _shop.Order()).Token.ToString(), To: "77"))).Refusal!.Key);
            Assert.NotEqual(0, token);
        }

        [Fact]
        public async Task No_number_asks_which_order_and_an_unknown_number_is_not_guessed()
        {
            await _shop.Order(_shop.Table);
            var (_, token) = await _shop.Order();
            var which = await _shop.Card(new HelpChangeRequest(ChangeKinds.CancelOrder));
            Assert.Equal(("which", 2), (which.State, which.Things!.Count));
            var missing = await _shop.Card(new HelpChangeRequest(ChangeKinds.CancelOrder, Number: "999"));
            Assert.Equal(("missing", token.ToString()), (missing.State, missing.Last));
            Assert.Equal("missing", (await _shop.Card(new HelpChangeRequest(ChangeKinds.CancelOrder, Table: "99"))).State);
            // One order on this table: that one is meant.
            Assert.Equal("card", (await _shop.Card(new HelpChangeRequest(ChangeKinds.CancelOrder, Table: "55"))).State);
        }

        [Fact]
        public async Task An_order_that_changed_after_the_card_is_shown_again()
        {
            var (id, token) = await _shop.Order(_shop.Table);
            var card = await _shop.Card(Cancel(token));
            await _shop.Do(new HelpChangeRequest(ChangeKinds.Quantity, Number: token.ToString(), Name: "cola", Value: 4m), "waiter");
            var said = await HelpChangeShop.Said(await _shop.Yes(Cancel(token), card));
            Assert.Equal(("changed", "680"), (said.State, said.Lines!.Single(l => l.Key == "total").Before));
            Assert.StartsWith("Received", _shop.Seen(id));
            Assert.Single(await _shop.Log());
        }

        [Fact]
        public async Task Cooking_or_billed_orders_and_orders_of_yesterday_stay_as_they_are()
        {
            var (id, token) = await _shop.Order();
            var done = await _shop.Do(new HelpChangeRequest(ChangeKinds.Quantity, Number: token.ToString(), Name: "cola", Value: 2m));
            void Set(Action<KitchenOrder> change) => _shop.Db(db =>
            {
                change(db.KitchenOrders.Single(o => o.Id == id));
                db.SaveChanges();
            });
            Set(o => (o.Status, o.Version) = (OrderStatus.Preparing, o.Version + 1));
            Assert.Equal("cooking", (await _shop.Card(Cancel(token))).Refusal!.Key);
            Assert.Equal("changedAgain", (await _shop.UndoCard(done)).Refusal!.Key);
            Set(o => (o.Status, o.Version) = (OrderStatus.Received, o.Version + 1));
            await HelpChangeShop.Read(await _shop.As("admin").PostAsJsonAsync($"/api/orders/{id}/bill", new { }));
            Assert.Equal("billed", (await _shop.Card(Cancel(token))).Refusal!.Key);
            Assert.Equal("undoBilled", (await _shop.UndoCard(done)).Refusal!.Key);
            Set(o => o.BusinessDate = o.BusinessDate.AddDays(-1));
            Assert.Equal("undoDayOver", (await _shop.UndoCard(done)).Refusal!.Key);
            // The same number of yesterday is only a question; on the answer it says that the day is over.
            Assert.Equal("missing", (await _shop.Card(Cancel(token))).State);
            Assert.Equal("dayOver", (await _shop.Card(Cancel(token) with { Number = null, Id = id, ThingKind = "order" })).Refusal!.Key);
        }

        [Fact]
        public async Task Only_the_people_who_may_do_it_on_the_page_may_do_it_here()
        {
            var (id, token) = await _shop.Order(_shop.Table);
            Assert.Equal("notYours", (await _shop.Card(Cancel(token), "waiter")).State);
            var card = await _shop.Card(Cancel(token));
            Assert.Equal("notYours", (await HelpChangeShop.Said(await _shop.Yes(Cancel(token), card, "waiter"))).State);
            Assert.Equal(HttpStatusCode.Forbidden, (await _shop.As("kitchen").PostAsJsonAsync("/api/help/change/card", Cancel(token))).StatusCode);
            foreach (var role in new[] { "cashier", "waiter" })
                Assert.Equal("notYours", (await _shop.Card(new HelpChangeRequest(ChangeKinds.Price, Name: "paneer", Value: 1m), role)).State);
            var done = await _shop.Do(Cancel(token));
            // Another person's change is not in a cashier's list, and cannot be undone there; another business sees nothing at all.
            Assert.Empty(await _shop.Log("cashier"));
            Assert.Empty(await _shop.Log("admin", 2));
            foreach (var other in new[] { _shop.As("cashier"), _shop.As("admin", 2) })
                Assert.Equal(HttpStatusCode.NotFound, (await other.PostAsJsonAsync($"/api/help/change/{done.Change!.Id}/undo/card", new { })).StatusCode);
            Assert.Equal("card", (await _shop.UndoCard(done, "manager")).State);
            Assert.StartsWith("Cancelled", _shop.Seen(id));
        }

        [Fact]
        public async Task A_kind_that_is_not_in_the_list_or_a_yes_without_a_card_is_refused()
        {
            var (id, _) = await _shop.Order();
            foreach (var kind in new[] { "bill-delete", "refund", "", "ORDER-CANCEL" })
                Assert.Equal(HttpStatusCode.NotFound, (await _shop.As("admin").PostAsJsonAsync("/api/help/change/card", new HelpChangeRequest(kind))).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await _shop.As("admin").PostAsJsonAsync("/api/help/change/do", new HelpChangeRequest(ChangeKinds.CancelOrder, Id: id, ThingKind: "order", Reason: "x"))).StatusCode);
            Assert.StartsWith("Received", _shop.Seen(id));
        }

        [Fact]
        public async Task A_line_of_the_log_is_never_changed_or_removed()
        {
            var (_, token) = await _shop.Order();
            await _shop.Do(Cancel(token));
            _shop.Db(db =>
            {
                db.HelpChanges.Single().Reason = "Something else";
                Assert.Throws<InvalidOperationException>(() => db.SaveChanges());
                db.ChangeTracker.Clear();
                db.HelpChanges.Remove(db.HelpChanges.Single());
                Assert.Throws<InvalidOperationException>(() => db.SaveChanges());
            });
            Assert.Equal("Customer left", (await _shop.Log()).Single().Reason);
        }
    }
}
