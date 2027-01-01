using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Help;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // HELP4: a shop for the tests of the changes from the Help box: card, Yes, Undo, and the lines of the log.
    public sealed class HelpChangeShop
    {
        private readonly WebApplicationFactory<Program> _factory;
        public int Table, Free, Paneer, Cola;

        public HelpChangeShop(WebApplicationFactory<Program> factory, Action<DbContextOptionsBuilder>? database = null)
        {
            var dbName = Guid.NewGuid().ToString();
            _factory = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
            {
                services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                services.AddDbContext<AppDbContext>(database ?? (o => o.UseInMemoryDatabase(dbName)));
                services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
            }));
            Db(db =>
            {
                if (database is not null) db.Database.Migrate();
                var mains = new MenuCategory { Name = "Mains HELP4", SortOrder = 1 };
                var table = new RestaurantTable { TableNumber = "T55", QRCodeString = "t1-55", SortOrder = 5 };
                var free = new RestaurantTable { TableNumber = "T77", QRCodeString = "t1-77", SortOrder = 7 };
                db.MenuCategories.Add(mains);
                db.RestaurantTables.AddRange(table, free);
                db.SaveChanges();
                var paneer = new MenuItem { Name = "Paneer Zafrani", Price = 220m, Category = mains.Name, CategoryId = mains.Id, ShortCode = "PZ" };
                var cola = new MenuItem { Name = "Cola Zafrani", Price = 60m, Category = mains.Name, CategoryId = mains.Id };
                db.MenuItems.AddRange(paneer, cola);
                db.SaveChanges();
                (Table, Free, Paneer, Cola) = (table.Id, free.Id, paneer.Id, cola.Id);
            });
        }

        public void Db(Action<AppDbContext> work)
        {
            using var scope = _factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            (db.CurrentTenantId, db.CurrentOutletId) = (1, 1);
            work(db);
        }

        public HttpClient As(string role, int tenant = 1, string? user = null)
        {
            var client = _factory.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant.ToString());
            client.DefaultRequestHeaders.Add("X-Test-User", user ?? "u-" + role);
            client.DefaultRequestHeaders.Add("X-Test-Name", "The " + role);
            return client;
        }

        public static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.IsSuccessStatusCode, $"{(int)response.StatusCode}: {body}");
            return JsonDocument.Parse(body).RootElement.Clone();
        }

        public async Task<(int Id, int Token)> Order(int? table = null, int quantity = 2)
        {
            var said = await Read(await As("waiter").PostAsJsonAsync("/api/orders", new
            {
                orderType = table is null ? "Takeaway" : "DineIn", table, customerName = table is null ? "Meena" : null,
                items = new[] { new { menuItemId = Paneer, quantity }, new { menuItemId = Cola, quantity = 1 } }
            }));
            return (said.GetProperty("orderId").GetInt32(), said.GetProperty("tokenNumber").GetInt32());
        }

        // Everything of an order that a person sees, without the counter of its versions and the ids of its rows.
        public string Seen(int orderId)
        {
            var text = "";
            Db(db =>
            {
                var o = db.KitchenOrders.Include(x => x.Items).Include(x => x.Table).Single(x => x.Id == orderId);
                text = $"{o.Status} {o.TableId} {o.CancelReason} {o.CancelledAt} | " + string.Join("; ", o.Items.OrderBy(i => i.ItemName).Select(i => $"{i.Quantity} x {i.ItemName} {i.UnitPrice} {i.Note} {i.Options} {i.Round} {i.StationName}"));
            });
            return text;
        }

        public async Task<HelpChangeCardDto> Card(HelpChangeRequest asked, string role = "admin", int tenant = 1) =>
            (await (await As(role, tenant).PostAsJsonAsync("/api/help/change/card", asked)).EnsureSuccessStatusCode().Content.ReadFromJsonAsync<HelpChangeCardDto>())!;

        public Task<HttpResponseMessage> Yes(HelpChangeRequest asked, HelpChangeCardDto card, string role = "admin") =>
            As(role).PostAsJsonAsync("/api/help/change/do", asked with { Id = card.Thing!.Id, ThingKind = card.Thing.Kind, Stamp = card.Stamp });

        public static async Task<HelpChangeCardDto> Said(HttpResponseMessage response)
        {
            Assert.True(response.IsSuccessStatusCode, $"{(int)response.StatusCode}: {await response.Content.ReadAsStringAsync()}");
            return (await response.Content.ReadFromJsonAsync<HelpChangeCardDto>())!;
        }

        // Card and Yes; the change must be made.
        public async Task<HelpChangeCardDto> Do(HelpChangeRequest asked, string role = "admin")
        {
            var card = await Card(asked, role);
            Assert.True(card.State == "card", $"{card.State} {card.Refusal}");
            var done = await Said(await Yes(asked, card, role));
            Assert.True(done.State == "done", $"{done.State} {done.Refusal}");
            return done;
        }

        public async Task<HelpChangeCardDto> UndoCard(HelpChangeCardDto done, string role = "admin") =>
            await Said(await As(role).PostAsJsonAsync($"/api/help/change/{done.Change!.Id}/undo/card", new HelpUndoRequest()));

        public async Task<HelpChangeCardDto> Undo(HelpChangeCardDto done, string role = "admin", string? to = null)
        {
            var card = await UndoCard(done, role);
            Assert.True(card.State == "card", $"{card.State} {card.Refusal}");
            return await Said(await As(role).PostAsJsonAsync($"/api/help/change/{done.Change!.Id}/undo", new HelpUndoRequest(To: to, Stamp: card.Stamp)));
        }

        public async Task<List<HelpChangeLineDto>> Log(string role = "admin", int tenant = 1) => (await As(role, tenant).GetFromJsonAsync<List<HelpChangeLineDto>>("/api/help/change"))!;

        // Two lines: the change, and its undo as a new line. The first one says that it was undone.
        public async Task TwoLines(string kind)
        {
            var log = await Log();
            Assert.Equal(new[] { kind, kind }, log.Select(l => l.Kind));
            Assert.Equal((log[1].Id, false, false), (log[0].UndoOf!.Value, log[0].Undone, log[0].MayUndo));
            Assert.Equal((null, true, false), (log[1].UndoOf, log[1].Undone, log[1].MayUndo));
            Assert.Equal(log[1].Lines.Where(l => l.Key != "name").Select(l => (l.Key, l.Before, l.After)), log[0].Lines.Where(l => l.Key != "name").Select(l => (l.Key, l.After, l.Before)));
        }
    }
}
