using System;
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
    public class QuickAmountsSettingsTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public QuickAmountsSettingsTests(WebApplicationFactory<Program> factory) => _factory = factory;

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

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1", string outlet = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            client.DefaultRequestHeaders.Add("X-Test-Outlet", outlet);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            var text = await response.Content.ReadAsStringAsync();
            Assert.True(response.IsSuccessStatusCode, $"{response.StatusCode}: {text}");
            using var doc = JsonDocument.Parse(text);
            return doc.RootElement.Clone();
        }

        private static object Payload(object? kg = null, object? litre = null) => new
        {
            timeZone = "Asia/Kolkata",
            businessDayStartHour = 4,
            dineInEnabled = true,
            takeawayEnabled = true,
            defaultOrderType = "DineIn",
            takeawayNeedsName = true,
            maxItemQuantity = 50,
            firstToken = 1,
            kitchenScreenEnabled = true,
            quickAmountsKg = kg,
            quickAmountsLitre = litre
        };

        private static int[] IntArray(JsonElement el) => el.EnumerateArray().Select(x => x.GetInt32()).ToArray();

        [Fact]
        public async Task Defaults_AreNull_ForOldBusinesses()
        {
            using var f = Build();
            var admin = await Read(await As(f, "admin").GetAsync("/api/admin/settings"));
            Assert.Equal(JsonValueKind.Null, admin.GetProperty("quickAmountsKg").ValueKind);
            Assert.Equal(JsonValueKind.Null, admin.GetProperty("quickAmountsLitre").ValueKind);

            var store = await Read(await As(f, "cashier").GetAsync("/api/store/settings"));
            Assert.Equal(JsonValueKind.Null, store.GetProperty("quickAmountsKg").ValueKind);
            Assert.Equal(JsonValueKind.Null, store.GetProperty("quickAmountsLitre").ValueKind);
        }

        [Fact]
        public async Task Owner_CanSaveSortedQuickAmounts_AndEmptyClearsBackToNull()
        {
            using var f = Build();
            var admin = As(f, "admin");

            var saved = await admin.PutAsync("/api/admin/settings", Json(Payload(kg: new[] { 500, 5, 150 }, litre: new[] { 1000, 250 })));
            Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
            var body = await Read(saved);
            Assert.Equal(new[] { 5, 150, 500 }, IntArray(body.GetProperty("quickAmountsKg")));
            Assert.Equal(new[] { 250, 1000 }, IntArray(body.GetProperty("quickAmountsLitre")));

            var pos = await Read(await As(f, "cashier").GetAsync("/api/store/settings"));
            Assert.Equal(new[] { 5, 150, 500 }, IntArray(pos.GetProperty("quickAmountsKg")));
            Assert.Equal(new[] { 250, 1000 }, IntArray(pos.GetProperty("quickAmountsLitre")));

            var cleared = await admin.PutAsync("/api/admin/settings", Json(Payload(kg: Array.Empty<int>(), litre: null)));
            Assert.Equal(HttpStatusCode.OK, cleared.StatusCode);
            var clearedBody = await Read(cleared);
            Assert.Equal(JsonValueKind.Null, clearedBody.GetProperty("quickAmountsKg").ValueKind);
            Assert.Equal(JsonValueKind.Null, clearedBody.GetProperty("quickAmountsLitre").ValueKind);
        }

        [Fact]
        public async Task InvalidQuickAmounts_AreRefusedWith400_AndKeepExistingSavedValues()
        {
            using var f = Build();
            var admin = As(f, "admin");
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync("/api/admin/settings", Json(Payload(kg: new[] { 100, 250 }, litre: new[] { 500 })))).StatusCode);

            var badCases = new object[]
            {
                new[] { 0 },
                new[] { -5 },
                new[] { 100001 },
                new[] { 1, 2, 3, 4, 5, 6, 7, 8, 9 },
                new[] { 100, 100 },
                "abc",
                new[] { "abc" },
                new[] { 12.5 }
            };

            foreach (var bad in badCases)
            {
                var kgRes = await admin.PutAsync("/api/admin/settings", Json(Payload(kg: bad, litre: new[] { 500 })));
                Assert.Equal(HttpStatusCode.BadRequest, kgRes.StatusCode);
                Assert.Contains("quickamountskg", await kgRes.Content.ReadAsStringAsync(), StringComparison.OrdinalIgnoreCase);

                var litreRes = await admin.PutAsync("/api/admin/settings", Json(Payload(kg: new[] { 100, 250 }, litre: bad)));
                Assert.Equal(HttpStatusCode.BadRequest, litreRes.StatusCode);
                Assert.Contains("quickamountslitre", await litreRes.Content.ReadAsStringAsync(), StringComparison.OrdinalIgnoreCase);
            }

            var current = await Read(await admin.GetAsync("/api/admin/settings"));
            Assert.Equal(new[] { 100, 250 }, IntArray(current.GetProperty("quickAmountsKg")));
            Assert.Equal(new[] { 500 }, IntArray(current.GetProperty("quickAmountsLitre")));
        }

        [Fact]
        public async Task ManagerAndCashier_Get403_AndOtherBusinessIsUntouched()
        {
            using var f = Build();
            int otherTenantId;
            int otherOutletId;
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var otherTenant = new Tenant { Name = "Other Dairy", IsActive = true };
                db.Tenants.Add(otherTenant);
                db.SaveChanges();
                var otherOutlet = new Outlet { TenantId = otherTenant.Id, Name = "Main" };
                db.Outlets.Add(otherOutlet);
                db.SaveChanges();
                otherTenantId = otherTenant.Id;
                otherOutletId = otherOutlet.Id;
            }

            foreach (var role in new[] { "manager", "cashier" })
            {
                var denied = await As(f, role).PutAsync("/api/admin/settings", Json(Payload(kg: new[] { 5, 150 })));
                Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
            }

            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").PutAsync("/api/admin/settings", Json(Payload(kg: new[] { 5, 150 }, litre: new[] { 100, 250 })))).StatusCode);

            var other = await Read(await As(f, "admin", tenant: otherTenantId.ToString(), outlet: otherOutletId.ToString()).GetAsync("/api/admin/settings"));
            Assert.Equal(JsonValueKind.Null, other.GetProperty("quickAmountsKg").ValueKind);
            Assert.Equal(JsonValueKind.Null, other.GetProperty("quickAmountsLitre").ValueKind);
        }

        [Fact]
        public async Task ShopPcSync_CarriesQuickAmountsToSyncedStore()
        {
            using var cloud = Build();
            using var shop = Build();

            Assert.Equal(HttpStatusCode.OK, (await As(cloud, "admin").PutAsync("/api/admin/settings", Json(Payload(kg: new[] { 150, 5 }, litre: new[] { 750, 250 })))).StatusCode);

            MenuSnapshot snapshot;
            using (var scope = cloud.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                snapshot = await MenuSyncServer.Build(db, 1, CancellationToken.None);
            }

            Assert.NotNull(snapshot.Store);
            var parsed = OutletSettings.Parse(snapshot.Store!.Settings);
            Assert.Equal(new[] { 5, 150 }, parsed.QuickAmountsKg);
            Assert.Equal(new[] { 250, 750 }, parsed.QuickAmountsLitre);

            using (var scope = shop.Services.CreateScope())
            {
                var shopDb = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                await MenuSyncApplier.Apply(shopDb, snapshot, CancellationToken.None);
            }

            var synced = await Read(await As(shop, "cashier").GetAsync("/api/store/settings"));
            Assert.Equal(new[] { 5, 150 }, IntArray(synced.GetProperty("quickAmountsKg")));
            Assert.Equal(new[] { 250, 750 }, IntArray(synced.GetProperty("quickAmountsLitre")));
        }
    }
}
