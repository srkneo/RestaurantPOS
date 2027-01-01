using System;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using POSSystem.Help;
using POSSystem.Platform;
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // HELP4 for the menu and the grocery counter on real PostgreSQL: every change, its undo, and everything as before.
    [Collection("Postgres")]
    public class HelpChangeRetailPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public HelpChangeRetailPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory) => (_pg, _factory) = (pg, factory);

        [Fact]
        public async Task Every_change_and_its_undo()
        {
            if (_pg.Container == null)
            {
                Assert.True(string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CI")), "Docker is required in CI: " + _pg.DockerError);
                return;
            }
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container.GetConnectionString()) { Database = "help4r_" + Guid.NewGuid().ToString("N") }.ConnectionString;
            var shop = new HelpChangeShop(_factory, o => o.UseNpgsql(cs));
            shop.Db(db =>
            {
                db.RetailProducts.Add(new RetailProduct { Name = "Tea HELP4", SellingPrice = 90m, Mrp = 120m });
                db.RetailSales.Add(new RetailSale { Status = RetailSale.Held, HoldName = "Meena", Total = 90m, Lines = { new RetailSaleLine { Name = "Tea HELP4", Quantity = 1m, Total = 90m } } });
                db.SaveChanges();
            });
            string Seen()
            {
                var text = "";
                shop.Db(db => text = string.Join("|", db.RetailProducts.Where(p => p.Name == "Tea HELP4").Select(p => $"{p.SellingPrice} {p.IsActive}").Single(), db.RetailStockMoves.Sum(m => m.Quantity).ToString("0.000"),
                    db.RetailSales.Select(s => $"{s.Status} {s.HoldName}").Single(), db.MenuItems.Where(m => m.Id == shop.Paneer).Select(m => $"{m.Price} {m.IsAvailable} {m.IsDeleted} {m.ShortCode}").Single()));
                return text;
            }
            var before = Seen();
            foreach (var asked in new[]
            {
                new HelpChangeRequest(ChangeKinds.Price, Name: "tea help4", Value: 100m), new HelpChangeRequest(ChangeKinds.Remove, Name: "tea help4"), new HelpChangeRequest(ChangeKinds.Stock, Name: "tea help4", Value: 7m),
                new HelpChangeRequest(ChangeKinds.RemoveHeld, Name: "meena"),
                new HelpChangeRequest(ChangeKinds.Price, Name: "paneer zafrani", Value: 240m), new HelpChangeRequest(ChangeKinds.SoldOut, Name: "paneer zafrani"), new HelpChangeRequest(ChangeKinds.Remove, Name: "paneer zafrani")
            })
            {
                var done = await shop.Do(asked);
                Assert.NotEqual(before, Seen());
                var back = await shop.Undo(done);
                Assert.True(back.State == "done", $"{asked.Kind}: {back.State} {back.Refusal}");
                Assert.True(before == Seen(), $"{asked.Kind} {asked.Name}: {before} -> {Seen()}");
            }
            Assert.Equal(14, (await shop.Log()).Count);
        }
    }
}
