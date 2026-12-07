using System;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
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
    public class PayFirstSettingsTests : IClassFixture<WebApplicationFactory<Program>>
    {
        public PayFirstSettingsTests(WebApplicationFactory<Program> factory) => _factory = factory;
        private readonly WebApplicationFactory<Program> _factory;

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
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static (int TenantId, int OutletId) SeedBusiness(WebApplicationFactory<Program> f, string outletType, bool applyPreset = true, string? rawJson = null)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = new Tenant
            {
                Name = $"PayFirst {outletType}",
                IsActive = true,
                OutletType = outletType,
                Capabilities = TenantCapabilities.ForType(outletType),
            };
            db.Tenants.Add(tenant);
            db.SaveChanges();

            var json = rawJson ?? (applyPreset
                ? OutletTypes.ApplyPreset(outletType, OutletSettings.Parse("{}")).ToJson()
                : "{}");
            var outlet = new Outlet { TenantId = tenant.Id, Name = "Main", Settings = json };
            db.Outlets.Add(outlet);
            db.SaveChanges();
            return (tenant.Id, outlet.Id);
        }

        private static object SettingsPayload(bool dineIn = false, bool takeaway = true, string defaultType = "Takeaway",
            bool needsName = false, bool kitchen = true, bool? simple = null, bool? payFirst = null) => new
        {
            timeZone = "Asia/Kolkata", businessDayStartHour = 4, dineInEnabled = dineIn, takeawayEnabled = takeaway, defaultOrderType = defaultType,
            takeawayNeedsName = needsName, maxItemQuantity = 50, firstToken = 1, kitchenScreenEnabled = kitchen, simpleCounter = simple, payFirst
        };

        [Theory]
        [InlineData("takeaway-counter", true)]
        [InlineData("juice-bar", true)]
        [InlineData("food-truck", true)]
        [InlineData("cloud-kitchen", true)]
        [InlineData("restaurant", false)]
        [InlineData("cafe", false)]
        public async Task EffectivePayFirst_MatchesOutletType_WhenNotOverridden(string outletType, bool expected)
        {
            using var f = Build();
            var (tenantId, outletId) = SeedBusiness(f, outletType);

            var admin = await Read(await As(f, "admin", tenantId.ToString(), outletId.ToString()).GetAsync("/api/admin/settings"));
            var store = await Read(await As(f, "cashier", tenantId.ToString(), outletId.ToString()).GetAsync("/api/store/settings"));

            Assert.Equal(expected, admin.GetProperty("payFirst").GetBoolean());
            Assert.Equal(expected, store.GetProperty("payFirst").GetBoolean());
        }

        [Fact]
        public async Task OwnerSetsPayFirstFalse_StaysFalseAfterReload()
        {
            using var f = Build();
            var (tenantId, outletId) = SeedBusiness(f, OutletTypes.TakeawayCounter);
            var admin = As(f, "admin", tenantId.ToString(), outletId.ToString());

            var put = await admin.PutAsync("/api/admin/settings", Json(SettingsPayload(payFirst: false)));
            Assert.Equal(HttpStatusCode.OK, put.StatusCode);
            Assert.False((await Read(put)).GetProperty("payFirst").GetBoolean());

            var reloaded = await Read(await admin.GetAsync("/api/admin/settings"));
            var store = await Read(await As(f, "cashier", tenantId.ToString(), outletId.ToString()).GetAsync("/api/store/settings"));
            Assert.False(reloaded.GetProperty("payFirst").GetBoolean());
            Assert.False(store.GetProperty("payFirst").GetBoolean());
        }

        [Fact]
        public async Task Cashier_CannotUpdateSettings_AndOtherBusinessUnaffected()
        {
            using var f = Build();
            var (t1, o1) = SeedBusiness(f, OutletTypes.TakeawayCounter);
            var (t2, o2) = SeedBusiness(f, OutletTypes.TakeawayCounter);

            var cashierPut = await As(f, "cashier", t1.ToString(), o1.ToString()).PutAsync("/api/admin/settings", Json(SettingsPayload(payFirst: false)));
            Assert.Equal(HttpStatusCode.Forbidden, cashierPut.StatusCode);

            var ok = await As(f, "admin", t1.ToString(), o1.ToString()).PutAsync("/api/admin/settings", Json(SettingsPayload(payFirst: false)));
            Assert.Equal(HttpStatusCode.OK, ok.StatusCode);

            var other = await Read(await As(f, "admin", t2.ToString(), o2.ToString()).GetAsync("/api/admin/settings"));
            Assert.True(other.GetProperty("payFirst").GetBoolean());
        }

        [Fact]
        public async Task OldBusinessWithNoPayFirstInJson_FollowsOutletType()
        {
            using var f = Build();
            var (takeId, takeOutlet) = SeedBusiness(f, OutletTypes.TakeawayCounter, applyPreset: false, rawJson: "{\"firstToken\":1}");
            var (restId, restOutlet) = SeedBusiness(f, OutletTypes.Restaurant, applyPreset: false, rawJson: "{\"firstToken\":1}");

            var takeSettings = await Read(await As(f, "admin", takeId.ToString(), takeOutlet.ToString()).GetAsync("/api/admin/settings"));
            var restSettings = await Read(await As(f, "admin", restId.ToString(), restOutlet.ToString()).GetAsync("/api/admin/settings"));

            Assert.True(takeSettings.GetProperty("payFirst").GetBoolean());
            Assert.False(restSettings.GetProperty("payFirst").GetBoolean());
        }

        [Fact]
        public async Task PrintSettings_TokensReady_FollowsTokensCapability()
        {
            using var f = Build();
            var (takeId, takeOutlet) = SeedBusiness(f, OutletTypes.TakeawayCounter);
            var (dairyId, dairyOutlet) = SeedBusiness(f, OutletTypes.Dairy);

            var takePrint = await Read(await As(f, "cashier", takeId.ToString(), takeOutlet.ToString()).GetAsync("/api/print-settings"));
            var dairyPrint = await Read(await As(f, "cashier", dairyId.ToString(), dairyOutlet.ToString()).GetAsync("/api/print-settings"));

            Assert.True(takePrint.GetProperty("tokensReady").GetBoolean());
            Assert.False(dairyPrint.GetProperty("tokensReady").GetBoolean());
        }
    }
}
