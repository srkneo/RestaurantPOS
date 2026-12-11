using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // ADD1a: add-on groups travel with the cloud-to-shop menu sync (cloud ids mapped to the shop's own ids, never duplicated).
    public class AddOnGroupSyncTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public AddOnGroupSyncTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private WebApplicationFactory<Program> Build()
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder =>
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
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static HttpClient Admin(WebApplicationFactory<Program> f)
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", "admin");
            client.DefaultRequestHeaders.Add("X-Test-Tenant", "1");
            return client;
        }

        // Cloud ids are far from the shop's own ids on purpose, so a missing id mapping would show up.
        private static MenuSnapshot Snapshot(bool withGroups, string version)
        {
            var items = new List<SyncItem> { new(5001, "Cloud Pizza", 250m, 701, "Cloud Mains", null, null, true, true, 5m, 1) };
            var variants = new List<SyncOption> { new(6001, 5001, "Large", 350m, 1, true) };
            var groups = new List<POSSystem.Menu.SyncAddOnGroup>
            {
                new(9001, "Crust", 1, 1, 1, true,
                    new List<POSSystem.Menu.SyncAddOnChoice>
                    {
                        new(9101, "Thin", 0m, 0, true, new List<POSSystem.Menu.SyncAddOnSizePrice>()),
                        new(9102, "Cheese burst", 60m, 1, true, new List<POSSystem.Menu.SyncAddOnSizePrice> { new("Large", 90m) })
                    },
                    // 5999 is not on the menu any more: its link is skipped.
                    new List<POSSystem.Menu.SyncAddOnLink> { new(5001, 0), new(5999, 0) })
            };
            return new MenuSnapshot(true, version,
                new List<SyncCategory> { new(701, "Cloud Mains", 1, true, null, null) },
                new List<SyncStation>(), items, variants, new List<SyncOption>(), new List<SyncComboPart>(), null,
                withGroups ? groups : null);
        }

        private static async Task Apply(WebApplicationFactory<Program> f, MenuSnapshot s)
        {
            using var scope = f.Services.CreateScope();
            await MenuSyncApplier.Apply(scope.ServiceProvider.GetRequiredService<AppDbContext>(), s, CancellationToken.None);
        }

        [Fact]
        public async Task ADD1a_Shop_copies_groups_choices_size_prices_and_links_once()
        {
            using var f = Build();
            await Apply(f, Snapshot(true, "v1"));
            await Apply(f, Snapshot(true, "v2"));

            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var pizza = db.MenuItems.IgnoreQueryFilters().Single(x => x.CloudId == 5001);
            var group = db.AddOnGroups.IgnoreQueryFilters().Single(x => x.CloudId == 9001);
            Assert.Equal(1, group.MinChoices);
            Assert.True(group.IsAvailable);
            Assert.Equal(2, db.AddOnChoices.IgnoreQueryFilters().Count(x => x.AddOnGroupId == group.Id));
            var burst = db.AddOnChoices.IgnoreQueryFilters().Single(x => x.CloudId == 9102);
            var size = db.AddOnChoiceSizePrices.IgnoreQueryFilters().Single();
            Assert.Equal(burst.Id, size.AddOnChoiceId);
            Assert.Equal(90m, size.Price);
            var link = db.MenuItemAddOnGroups.IgnoreQueryFilters().Single();
            Assert.Equal(pizza.Id, link.MenuItemId);
            Assert.Equal(group.Id, link.AddOnGroupId);
        }

        [Fact]
        public async Task ADD1a_Shop_switches_off_a_group_the_cloud_removed_and_drops_its_links()
        {
            using var f = Build();
            await Apply(f, Snapshot(true, "v1"));
            await Apply(f, Snapshot(false, "v2"));

            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(db.AddOnGroups.IgnoreQueryFilters().Single(x => x.CloudId == 9001).IsAvailable);
            Assert.All(db.AddOnChoices.IgnoreQueryFilters().ToList(), c => Assert.False(c.IsAvailable));
            Assert.Empty(db.MenuItemAddOnGroups.IgnoreQueryFilters());
        }

        [Fact]
        public async Task ADD1a_Cloud_snapshot_carries_the_groups_and_a_menu_without_groups_keeps_its_version()
        {
            using var f = Build();
            int pizzaId;
            string? versionBefore;
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var category = new MenuCategory { Name = "Add1 Sync", SortOrder = 1 };
                db.MenuCategories.Add(category);
                db.SaveChanges();
                var pizza = new MenuItem { Name = "Add1 Sync Pizza", Price = 250m, Category = "Add1 Sync", CategoryId = category.Id, TaxRate = 5m };
                db.MenuItems.Add(pizza);
                db.SaveChanges();
                pizzaId = pizza.Id;
                var empty = await MenuSyncServer.Build(db, 1, CancellationToken.None);
                Assert.NotNull(empty.AddOnGroups);
                Assert.Empty(empty.AddOnGroups!);
                Assert.Equal(empty.Version, (await MenuSyncServer.Build(db, 1, CancellationToken.None)).Version);
                versionBefore = empty.Version;
            }

            var admin = Admin(f);
            var created = await admin.PostAsync("/api/admin/menu/addon-groups", Json(new
            {
                name = "Crust", minChoices = 1, maxChoices = 1,
                choices = new object[] { new { name = "Thin", price = 0m, sizePrices = new object[] { new { size = "Large", price = 10m } } } }
            }));
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            var groupId = JsonDocument.Parse(await created.Content.ReadAsStringAsync()).RootElement.GetProperty("id").GetInt32();
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync($"/api/admin/menu/items/{pizzaId}/addon-groups", Json(new { groupIds = new[] { groupId } }))).StatusCode);

            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var snapshot = await MenuSyncServer.Build(db, 1, CancellationToken.None);
                Assert.NotEqual(versionBefore, snapshot.Version);
                var group = Assert.Single(snapshot.AddOnGroups!);
                Assert.Equal("Crust", group.Name);
                Assert.Equal(pizzaId, Assert.Single(group.Links!).MenuItemId);
                Assert.Equal(10m, Assert.Single(Assert.Single(group.Choices!).SizePrices!).Price);
            }
        }
    }
}
