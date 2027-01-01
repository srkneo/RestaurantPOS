using System;
using System.Linq;
using System.Net.Http.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using POSSystem.Help;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // HELP4 on real PostgreSQL: the locks, the jsonb columns (their keys come back in another order) and two people at the same moment.
    [Collection("Postgres")]
    public class HelpChangePostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public HelpChangePostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory) => (_pg, _factory) = (pg, factory);

        private HelpChangeShop? Shop()
        {
            if (_pg.Container == null)
            {
                Assert.True(string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CI")), "Docker is required in CI: " + _pg.DockerError);
                return null;
            }
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container.GetConnectionString()) { Database = "help4_" + Guid.NewGuid().ToString("N") }.ConnectionString;
            return new HelpChangeShop(_factory, o => o.UseNpgsql(cs));
        }

        [Fact]
        public async Task Every_change_and_its_undo()
        {
            if (Shop() is not { } shop) return;
            var (id, token) = await shop.Order(shop.Table);
            var before = shop.Seen(id);
            var number = token.ToString();
            foreach (var asked in new[]
            {
                new HelpChangeRequest(ChangeKinds.Quantity, Number: number, Name: "paneer", Value: 5m), new HelpChangeRequest(ChangeKinds.Quantity, Number: number, Name: "cola", Value: 0m),
                new HelpChangeRequest(ChangeKinds.MoveOrder, Number: number, To: "77"), new HelpChangeRequest(ChangeKinds.CancelOrder, Number: number, Reason: "Customer left")
            })
            {
                var done = await shop.Do(asked);
                Assert.NotEqual(before, shop.Seen(id));
                var back = await shop.Undo(done);
                Assert.True(back.State == "done", $"{asked.Kind}: {back.State} {back.Refusal}");
                Assert.True(before == shop.Seen(id), $"{asked.Kind} {asked.Name}: {before} -> {shop.Seen(id)}");
            }
            Assert.Equal(8, (await shop.Log()).Count);
        }

        [Fact]
        public async Task Two_people_press_yes_at_the_same_moment()
        {
            if (Shop() is not { } shop) return;
            var (id, token) = await shop.Order(shop.Table);
            var asked = new HelpChangeRequest(ChangeKinds.CancelOrder, Number: token.ToString(), Reason: "Customer left");
            var card = await shop.Card(asked);
            var said = await Task.WhenAll(Enumerable.Range(0, 4).Select(async _ => await HelpChangeShop.Said(await shop.Yes(asked, card))));
            var done = Assert.Single(said, s => s.State == "done");
            Assert.Single(await shop.Log());

            var undo = await shop.UndoCard(done);
            var back = await Task.WhenAll(Enumerable.Range(0, 4).Select(async _ => await HelpChangeShop.Said(await shop.As("admin").PostAsJsonAsync($"/api/help/change/{done.Change!.Id}/undo", new HelpUndoRequest(Stamp: undo.Stamp)))));
            Assert.Single(back, s => s.State == "done");
            Assert.Equal(2, (await shop.Log()).Count);
            Assert.StartsWith("Received", shop.Seen(id));
            shop.Db(db =>
            {
                // An undo of the same line twice is also refused by the database itself.
                var line = db.HelpChanges.AsNoTracking().Single(c => c.UndoOf != null);
                db.HelpChanges.Add(new HelpChange { Kind = line.Kind, ThingKind = line.ThingKind, ThingId = line.ThingId, UndoOf = line.UndoOf });
                Assert.Throws<DbUpdateException>(() => db.SaveChanges());
            });
        }
    }
}
