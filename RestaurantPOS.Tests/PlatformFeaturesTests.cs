using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // C9b: the platform changes the outlet type or single features of a business later (PUT /api/platform/tenants/{id}/features).
    public class PlatformFeaturesTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public PlatformFeaturesTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private WebApplicationFactory<Program> Build(Dictionary<string, string?>? settings = null)
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder =>
            {
                if (settings != null) builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(settings));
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

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant)
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            return client;
        }

        private static HttpClient Platform(WebApplicationFactory<Program> f) => As(f, "platform", "0");

        private static T InDb<T>(WebApplicationFactory<Program> f, Func<AppDbContext, T> read)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return read(db);
        }

        // A business as it was before C9 (no type, no list = every feature) with one outlet.
        private static int AddOldBusiness(WebApplicationFactory<Program> f, string? plan = null, OutletSettings? settings = null)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = new Tenant { Name = "Shah Dairy", IsActive = true, Plan = plan };
            db.Tenants.Add(tenant);
            db.SaveChanges();
            db.Outlets.Add(new Outlet { TenantId = tenant.Id, Name = "Main Road", Settings = (settings ?? new OutletSettings()).ToJson() });
            db.SaveChanges();
            return tenant.Id;
        }

        private static StringContent Body(string? outletType, IEnumerable<string>? capabilities)
        {
            var body = new Dictionary<string, object>();
            if (outletType != null) body["outletType"] = outletType;
            if (capabilities != null) body["capabilities"] = capabilities.ToArray();
            return new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
        }

        private static Task<HttpResponseMessage> Put(HttpClient client, int id, string? outletType, IEnumerable<string>? capabilities) =>
            client.PutAsync($"/api/platform/tenants/{id}/features", Body(outletType, capabilities));

        private static IReadOnlyList<string> TypeKeys(string type) =>
            Capabilities.Keys.Where(k => OutletTypes.Find(type)!.Capabilities.Contains(k)).ToList();

        private static (string? OutletType, string? Capabilities) Stored(WebApplicationFactory<Program> f, int id) =>
            InDb(f, db =>
            {
                var t = db.Tenants.IgnoreQueryFilters().AsNoTracking().Single(x => x.Id == id);
                return (t.OutletType, t.Capabilities);
            });

        private static OutletSettings StoredSettings(WebApplicationFactory<Program> f, int id) =>
            InDb(f, db => db.Outlets.IgnoreQueryFilters().AsNoTracking().Single(o => o.TenantId == id).GetSettings());

        private static async Task<(string? OutletType, List<string> Capabilities)> Answer(HttpResponseMessage response)
        {
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return (doc.RootElement.GetProperty("outletType").GetString(),
                doc.RootElement.GetProperty("capabilities").EnumerateArray().Select(c => c.GetString()!).ToList());
        }

        private static async Task<string> Refused(HttpResponseMessage response, string field)
        {
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.GetProperty("errors").GetProperty(field)[0].GetString()!;
        }

        [Fact]
        public async Task List_OldBusiness_IsCustomWithEveryFeature()
        {
            using var f = Build();
            var id = AddOldBusiness(f);
            var response = await Platform(f).GetAsync("/api/platform/tenants");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var row = doc.RootElement.EnumerateArray().Single(t => t.GetProperty("id").GetInt32() == id);
            Assert.Equal("custom", row.GetProperty("outletType").GetString());
            Assert.Equal(Capabilities.Keys, row.GetProperty("capabilities").EnumerateArray().Select(c => c.GetString()).ToList());
        }

        [Fact]
        public async Task Update_ToAType_SavesTheTypeAndItsFeatures()
        {
            using var f = Build();
            var id = AddOldBusiness(f);
            var (type, keys) = await Answer(await Put(Platform(f), id, "dairy", null));
            Assert.Equal("dairy", type);
            Assert.Equal(TypeKeys("dairy"), keys);
            var stored = Stored(f, id);
            Assert.Equal("dairy", stored.OutletType);
            Assert.Equal(TypeKeys("dairy"), TenantCapabilities.Parse(stored.Capabilities));
        }

        [Fact]
        public async Task Update_WithTheTypesFeaturesInAnotherOrder_KeepsTheType()
        {
            using var f = Build();
            var id = AddOldBusiness(f);
            var shuffled = OutletTypes.Find("cafe")!.Capabilities.Reverse().ToList();
            var (type, keys) = await Answer(await Put(Platform(f), id, "cafe", shuffled));
            Assert.Equal("cafe", type);
            Assert.Equal(TypeKeys("cafe"), keys);
        }

        [Fact]
        public async Task Update_WithChangedFeatures_IsCustom_InRegistryOrder()
        {
            using var f = Build();
            var id = AddOldBusiness(f);
            var ticked = new List<string> { "feedback" };
            ticked.AddRange(OutletTypes.Find("dairy")!.Capabilities.Where(k => k != "loyalty"));
            var (type, keys) = await Answer(await Put(Platform(f), id, "dairy", ticked));
            Assert.Equal("custom", type);
            Assert.Contains("feedback", keys);
            Assert.DoesNotContain("loyalty", keys);
            Assert.Equal(Capabilities.Keys.Where(k => keys.Contains(k)).ToList(), keys);
            Assert.Equal("custom", Stored(f, id).OutletType);
        }

        [Fact]
        public async Task Update_Custom_KeepsTheTickedList()
        {
            using var f = Build();
            var id = AddOldBusiness(f);
            var (type, keys) = await Answer(await Put(Platform(f), id, "custom", new[] { "stock", "tables" }));
            Assert.Equal("custom", type);
            Assert.Equal(Capabilities.Keys.Where(k => k == "stock" || k == "tables").ToList(), keys);
        }

        [Fact]
        public async Task Update_Custom_WithNothingTicked_SavesAnEmptyList()
        {
            using var f = Build();
            var id = AddOldBusiness(f);
            var (type, keys) = await Answer(await Put(Platform(f), id, "custom", new string[0]));
            Assert.Equal("custom", type);
            Assert.Empty(keys);
            Assert.Equal("[]", Stored(f, id).Capabilities);
        }

        [Fact]
        public async Task Update_UntickingKitchenScreenAndSimpleCounter_TurnsThoseSwitchesOff()
        {
            using var f = Build();
            var id = AddOldBusiness(f, null, new OutletSettings { KitchenScreenEnabled = true, SimpleCounter = true });
            var ticked = OutletTypes.Find("dairy")!.Capabilities.Where(k => k != "kitchen-screen" && k != "simple-counter").ToList();
            await Answer(await Put(Platform(f), id, "dairy", ticked));
            var settings = StoredSettings(f, id);
            Assert.False(settings.KitchenScreenEnabled);
            Assert.False(settings.SimpleCounter);
        }

        [Fact]
        public async Task Update_KeepingTheFeatures_LeavesTheOwnersSwitchesAlone()
        {
            using var f = Build();
            var id = AddOldBusiness(f, null, new OutletSettings { KitchenScreenEnabled = true, SimpleCounter = true });
            await Answer(await Put(Platform(f), id, "custom", new[] { "kitchen-screen", "simple-counter" }));
            var settings = StoredSettings(f, id);
            Assert.True(settings.KitchenScreenEnabled);
            Assert.True(settings.SimpleCounter);
        }

        [Fact]
        public async Task Update_WritesAnAuditRow_WithTheNewAndOldValues_AsValidJson()
        {
            using var f = Build();
            var id = AddOldBusiness(f);
            await Answer(await Put(Platform(f), id, "custom", new[] { "tables", "qr-ordering" }));
            var log = InDb(f, db => db.AuditLogs.IgnoreQueryFilters().AsNoTracking().Single(a => a.TenantId == id && a.Action == "OutletType"));
            Assert.Equal("Tenant", log.EntityType);
            Assert.Equal(id.ToString(), log.EntityId);
            using var details = JsonDocument.Parse(log.Details!);
            Assert.Equal("custom", details.RootElement.GetProperty("outletType").GetString());
            Assert.Equal(new[] { "tables", "qr-ordering" }, details.RootElement.GetProperty("capabilities").EnumerateArray().Select(c => c.GetString()).ToArray());
            var before = details.RootElement.GetProperty("before");
            Assert.Equal("custom", before.GetProperty("outletType").GetString());
            Assert.Equal(Capabilities.Keys, before.GetProperty("capabilities").EnumerateArray().Select(c => c.GetString()).ToList());
        }

        [Fact]
        public async Task Update_TheOwnerSeesTheNewFeatures()
        {
            using var f = Build();
            var id = AddOldBusiness(f);
            await Answer(await Put(Platform(f), id, "custom", new[] { "stock" }));
            var response = await As(f, "admin", id.ToString()).GetAsync("/api/me/capabilities");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            Assert.Equal(new[] { "stock" }, doc.RootElement.GetProperty("capabilities").EnumerateArray().Select(c => c.GetString()).ToArray());
        }

        [Theory]
        [InlineData("food-truck")]
        [InlineData("")]
        [InlineData(null)]
        public async Task Update_WithoutAKnownType_Returns400_AndChangesNothing(string? outletType)
        {
            using var f = Build();
            var id = AddOldBusiness(f);
            var response = await Put(Platform(f), id, outletType, new[] { "tables" });
            Assert.Equal("Choose a known outlet type.", await Refused(response, "outlettype"));
            var stored = Stored(f, id);
            Assert.Null(stored.OutletType);
            Assert.Null(stored.Capabilities);
        }

        [Fact]
        public async Task Update_CustomWithoutFeatures_Returns400()
        {
            using var f = Build();
            var id = AddOldBusiness(f);
            var response = await Put(Platform(f), id, "custom", null);
            Assert.Equal("Tick the features of a custom business.", await Refused(response, "capabilities"));
            Assert.Null(Stored(f, id).OutletType);
        }

        [Theory]
        [InlineData(new[] { "qr-ordering" }, "Capability qr-ordering needs tables.")]
        [InlineData(new[] { "stock", "drone-delivery" }, "Unknown capability: drone-delivery")]
        [InlineData(new[] { "stock", "stock" }, "Capability stock is listed twice.")]
        public async Task Update_WithBadFeatures_Returns400_AndChangesNothing(string[] ticked, string message)
        {
            using var f = Build();
            var id = AddOldBusiness(f);
            var response = await Put(Platform(f), id, "cafe", ticked);
            Assert.Equal(message, await Refused(response, "capabilities"));
            var stored = Stored(f, id);
            Assert.Null(stored.OutletType);
            Assert.Null(stored.Capabilities);
            Assert.False(InDb(f, db => db.AuditLogs.IgnoreQueryFilters().Any(a => a.TenantId == id && a.Action == "OutletType")));
        }

        [Fact]
        public async Task Update_FeatureOutsideThePlan_Returns400()
        {
            using var f = Build(new Dictionary<string, string?> { ["Plans:trial:Capabilities"] = "tables,stock" });
            var id = AddOldBusiness(f, "trial");
            var response = await Put(Platform(f), id, "custom", new[] { "tables", "qr-ordering" });
            Assert.Equal("Capability qr-ordering is not in the trial plan.", await Refused(response, "capabilities"));
            Assert.Null(Stored(f, id).OutletType);

            var (type, keys) = await Answer(await Put(Platform(f), id, "custom", new[] { "tables", "stock" }));
            Assert.Equal("custom", type);
            Assert.Equal(Capabilities.Keys.Where(k => k == "tables" || k == "stock").ToList(), keys);
        }

        [Fact]
        public async Task Update_UnknownBusiness_Returns404()
        {
            using var f = Build();
            var response = await Put(Platform(f), 999999, "cafe", null);
            Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        }

        [Theory]
        [InlineData("admin")]
        [InlineData("manager")]
        [InlineData("cashier")]
        public async Task Update_OtherRoles_Get403_EvenForTheirOwnBusiness(string role)
        {
            using var f = Build();
            var id = AddOldBusiness(f);
            var response = await Put(As(f, role, id.ToString()), id, "dairy", null);
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            Assert.Null(Stored(f, id).OutletType);
        }

        [Fact]
        public async Task Update_AnotherBusinessesOwner_Gets403()
        {
            using var f = Build();
            var id = AddOldBusiness(f);
            var other = AddOldBusiness(f);
            var response = await Put(As(f, "admin", other.ToString()), id, "cafe", null);
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            Assert.Null(Stored(f, id).OutletType);
        }
    }
}
