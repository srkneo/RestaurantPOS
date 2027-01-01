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
    // HELP4: dishes of the menu changed from the Help box: price, sold out, off the menu; each one done, undone and compared.
    public class HelpChangeDishTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly HelpChangeShop _shop;

        public HelpChangeDishTests(WebApplicationFactory<Program> factory) => _shop = new HelpChangeShop(factory);

        [Fact]
        public async Task Change_a_price_and_change_it_back()
        {
            decimal Now()
            {
                var price = 0m;
                _shop.Db(db => price = db.MenuItems.Single(m => m.Id == _shop.Paneer).Price);
                return price;
            }
            var asked = new HelpChangeRequest(ChangeKinds.Price, Name: "paneer zafrani", Value: 240m);
            var done = await _shop.Do(asked, "manager");
            Assert.Equal(240m, Now());
            Assert.Equal("done", (await _shop.Undo(done, "manager")).State);
            Assert.Equal(220m, Now());
            await _shop.TwoLines(ChangeKinds.Price);

            Assert.Contains("bigStep", (await _shop.Card(asked with { Value = 2200m })).Also!);
            Assert.Equal("same", (await _shop.Card(asked with { Value = 220m })).Refusal!.Key);
            foreach (var wrong in new decimal?[] { null, -5m, 100001m }) Assert.Equal("priceRange", (await _shop.Card(asked with { Value = wrong })).Refusal!.Key);
            Assert.Equal(("which", 2), ((await _shop.Card(asked with { Name = "zafrani" })).State, (await _shop.Card(asked with { Name = "zafrani" })).Things!.Count));
            Assert.Equal("missing", (await _shop.Card(asked with { Name = "dosa" })).State);
            // Changed again since: the undo would take away the newer price.
            var again = await _shop.Do(asked);
            _shop.Db(db =>
            {
                db.MenuItems.Single(m => m.Id == _shop.Paneer).Price = 250m;
                db.ItemVariants.Add(new ItemVariant { MenuItemId = _shop.Cola, Name = "Large", Price = 90m });
                db.SaveChanges();
            });
            Assert.Equal("changedAgain", (await _shop.UndoCard(again)).Refusal!.Key);
            Assert.Equal("hasSizes", (await _shop.Card(asked with { Name = "cola" })).Refusal!.Key);
        }

        [Theory]
        [InlineData(ChangeKinds.SoldOut)]
        [InlineData(ChangeKinds.Remove)]
        public async Task Sold_out_or_off_the_menu_and_back(string kind)
        {
            string Seen()
            {
                var text = "";
                _shop.Db(db => text = db.MenuItems.Where(m => m.Id == _shop.Paneer).Select(m => $"{m.Price} {m.IsAvailable} {m.IsDeleted} {m.ShortCode}").Single());
                return text;
            }
            var before = Seen();
            var done = await _shop.Do(new HelpChangeRequest(kind, Name: "paneer zafrani"));
            Assert.NotEqual(before, Seen());
            Assert.Equal("done", (await _shop.Undo(done)).State);
            Assert.Equal(before, Seen());
            await _shop.TwoLines(kind);
        }

        [Fact]
        public async Task Sold_out_can_be_switched_back_and_a_code_that_was_given_away_stays_there()
        {
            Assert.Equal("alreadyOn", (await _shop.Card(new HelpChangeRequest(ChangeKinds.Available, Name: "paneer"))).Refusal!.Key);
            await _shop.Do(new HelpChangeRequest(ChangeKinds.SoldOut, Name: "paneer"));
            Assert.Equal("alreadySoldOut", (await _shop.Card(new HelpChangeRequest(ChangeKinds.SoldOut, Name: "paneer"))).Refusal!.Key);
            await _shop.Do(new HelpChangeRequest(ChangeKinds.Available, Name: "paneer"));
            var off = await _shop.Do(new HelpChangeRequest(ChangeKinds.Remove, Name: "paneer"));
            _shop.Db(db =>
            {
                db.MenuItems.Single(m => m.Id == _shop.Cola).ShortCode = "PZ";
                db.SaveChanges();
            });
            Assert.Equal(new[] { "codeTaken" }, (await _shop.UndoCard(off)).Also);
            Assert.Equal("done", (await _shop.Undo(off)).State);
            _shop.Db(db => Assert.Equal((false, null), db.MenuItems.Where(m => m.Id == _shop.Paneer).AsEnumerable().Select(m => (m.IsDeleted, m.ShortCode)).Single()));
        }
    }
}
