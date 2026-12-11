using System;
using System.Collections.Generic;
using System.Linq;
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
    // GST1a3c: cloud-to-shop menu sync carries the Outside GST flag of a dish (alcohol, state VAT), so the shop PC
    // bills such dishes on their own bill exactly as the cloud does.
    public class MenuSyncOutsideGstTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public MenuSyncOutsideGstTests(WebApplicationFactory<Program> factory) => _factory = factory;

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

        // Cloud ids are far from the shop's own ids on purpose, so a missing id mapping would show up.
        private static MenuSnapshot Snapshot(bool beerOutsideGst, string version)
        {
            var items = new List<SyncItem>
            {
                new(5101, "Cloud Beer", 250m, 711, "Cloud Bar", null, null, true, true, 0m, 1, OutsideGst: beerOutsideGst),
                new(5102, "Cloud Peanuts", 90m, 711, "Cloud Bar", null, null, true, true, 5m, 2),
            };
            return new MenuSnapshot(true, version,
                new List<SyncCategory> { new(711, "Cloud Bar", 1, true, null, null) },
                new List<SyncStation>(),
                items, new List<SyncOption>(), new List<SyncOption>(), new List<SyncComboPart>());
        }

        private static async Task Apply(WebApplicationFactory<Program> f, MenuSnapshot s)
        {
            using var scope = f.Services.CreateScope();
            await MenuSyncApplier.Apply(scope.ServiceProvider.GetRequiredService<AppDbContext>(), s, CancellationToken.None);
        }

        private static T Read<T>(WebApplicationFactory<Program> f, Func<AppDbContext, T> read)
        {
            using var scope = f.Services.CreateScope();
            return read(scope.ServiceProvider.GetRequiredService<AppDbContext>());
        }

        [Fact]
        public async Task The_cloud_snapshot_carries_the_outside_gst_flag()
        {
            using var f = Build();
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.MenuItems.Add(new MenuItem { TenantId = 1, Name = "Gst Sync Beer", Price = 250m, TaxRate = 0, OutsideGst = true });
                db.MenuItems.Add(new MenuItem { TenantId = 1, Name = "Gst Sync Thali", Price = 180m, TaxRate = 5 });
                await db.SaveChangesAsync();
            }

            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var snapshot = await MenuSyncServer.Build(db, 1, CancellationToken.None);
                Assert.True(snapshot.Items.Single(x => x.Name == "Gst Sync Beer").OutsideGst);
                Assert.False(snapshot.Items.Single(x => x.Name == "Gst Sync Thali").OutsideGst);
            }
        }

        [Fact]
        public async Task The_shop_copies_the_flag_and_follows_a_change_from_the_cloud()
        {
            using var f = Build();
            await Apply(f, Snapshot(true, "gst-v1"));
            Read(f, db =>
            {
                Assert.True(db.MenuItems.IgnoreQueryFilters().Single(x => x.CloudId == 5101).OutsideGst);
                Assert.False(db.MenuItems.IgnoreQueryFilters().Single(x => x.CloudId == 5102).OutsideGst);
                return 0;
            });

            await Apply(f, Snapshot(false, "gst-v2"));
            Read(f, db =>
            {
                Assert.False(db.MenuItems.IgnoreQueryFilters().Single(x => x.CloudId == 5101).OutsideGst);
                return 0;
            });
        }

        [Fact]
        public void An_older_cloud_without_the_flag_leaves_dishes_inside_gst()
        {
            const string json = "{\"id\":1,\"name\":\"Old Cloud Thali\",\"price\":180,\"categoryId\":null,\"category\":\"\",\"stationId\":null,"
                + "\"description\":null,\"isVeg\":true,\"isAvailable\":true,\"taxRate\":5,\"sortOrder\":1}";
            var item = JsonSerializer.Deserialize<SyncItem>(json, new JsonSerializerOptions(JsonSerializerDefaults.Web));
            Assert.NotNull(item);
            Assert.False(item!.OutsideGst);
            Assert.Equal("Old Cloud Thali", item.Name);
        }
    }
}
