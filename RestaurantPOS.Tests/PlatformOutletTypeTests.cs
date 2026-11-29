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
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // C9: the platform chooses the outlet type (and may tick or untick features) when adding a business.
    public class PlatformOutletTypeTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string OwnerPassword = "Owner#2026xy";
        private readonly WebApplicationFactory<Program> _factory;

        public PlatformOutletTypeTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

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

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant)
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            return client;
        }

        private static HttpClient Platform(WebApplicationFactory<Program> f) => As(f, "platform", "0");

        private static string NewEmail() => $"{Guid.NewGuid():N}@c9.local";

        private static StringContent Body(string email, string? outletType, IEnumerable<string>? capabilities)
        {
            var body = new Dictionary<string, object>
            {
                ["restaurantName"] = "Shah Dairy",
                ["outletName"] = "Main Road",
                ["ownerName"] = "Meena Shah",
                ["ownerEmail"] = email,
                ["ownerPassword"] = OwnerPassword
            };
            if (outletType != null) body["outletType"] = outletType;
            if (capabilities != null) body["capabilities"] = capabilities.ToArray();
            return new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
        }

        private static T InDb<T>(WebApplicationFactory<Program> f, Func<AppDbContext, T> read)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return read(db);
        }

        private static IReadOnlyList<string> TypeKeys(string type) =>
            Capabilities.Keys.Where(k => OutletTypes.Find(type)!.Capabilities.Contains(k)).ToList();

        // Creates the business and returns (id, outletType from the answer).
        private static async Task<(int Id, string? OutletType)> Create(WebApplicationFactory<Program> f, string email, string? type, IEnumerable<string>? capabilities)
        {
            var response = await Platform(f).PostAsync("/api/platform/tenants", Body(email, type, capabilities));
            Assert.Equal(HttpStatusCode.Created, response.StatusCode);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return (doc.RootElement.GetProperty("id").GetInt32(), doc.RootElement.GetProperty("outletType").GetString());
        }

        private static async Task<string> Refused(HttpResponseMessage response, string field)
        {
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.GetProperty("errors").GetProperty(field)[0].GetString()!;
        }

        private static IReadOnlyList<string> StoredKeys(WebApplicationFactory<Program> f, int id) =>
            InDb(f, db => TenantCapabilities.Parse(db.Tenants.IgnoreQueryFilters().Single(t => t.Id == id).Capabilities));

        private static OutletSettings StoredSettings(WebApplicationFactory<Program> f, int id) =>
            InDb(f, db => db.Outlets.IgnoreQueryFilters().Single(o => o.TenantId == id).GetSettings());

        [Fact]
        public async Task OutletTypes_ListsEveryTypeAndFeature_ForThePlatform()
        {
            using var f = Build();
            var response = await Platform(f).GetAsync("/api/platform/outlet-types");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var types = doc.RootElement.GetProperty("types").EnumerateArray().ToList();
            Assert.Equal(OutletTypes.Keys, types.Select(t => t.GetProperty("key").GetString()).ToList());
            var dairy = types.Single(t => t.GetProperty("key").GetString() == "dairy");
            Assert.Equal("Dairy", dairy.GetProperty("name").GetString());
            Assert.Equal(OutletTypes.Find("dairy")!.Capabilities, dairy.GetProperty("capabilities").EnumerateArray().Select(c => c.GetString()).ToList());
            var features = doc.RootElement.GetProperty("capabilities").EnumerateArray().ToList();
            Assert.Equal(Capabilities.Keys, features.Select(c => c.GetProperty("key").GetString()).ToList());
            var qr = features.Single(c => c.GetProperty("key").GetString() == "qr-ordering");
            Assert.Equal("QR ordering", qr.GetProperty("name").GetString());
            Assert.Equal(new[] { "tables" }, qr.GetProperty("dependsOn").EnumerateArray().Select(c => c.GetString()).ToArray());
        }

        [Theory]
        [InlineData("admin")]
        [InlineData("manager")]
        [InlineData("cashier")]
        public async Task OutletTypes_OtherRoles_Get403(string role)
        {
            using var f = Build();
            var response = await As(f, role, "1").GetAsync("/api/platform/outlet-types");
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        }

        [Fact]
        public async Task Create_WithType_SavesTypeItsFeaturesAndPreset()
        {
            using var f = Build();
            var (id, type) = await Create(f, NewEmail(), "cafe", null);
            Assert.Equal("cafe", type);
            Assert.Equal("cafe", InDb(f, db => db.Tenants.IgnoreQueryFilters().Single(t => t.Id == id).OutletType));
            Assert.Equal(TypeKeys("cafe"), StoredKeys(f, id));
            var settings = StoredSettings(f, id);
            Assert.Equal(OrderType.Takeaway, settings.DefaultOrderType);
            Assert.True(settings.DineInEnabled);
            Assert.False(settings.SimpleCounter);
        }

        [Fact]
        public async Task Create_WithTheTypesFeaturesInAnotherOrder_KeepsTheType()
        {
            using var f = Build();
            var shuffled = OutletTypes.Find("dairy")!.Capabilities.Reverse().ToList();
            var (id, type) = await Create(f, NewEmail(), "dairy", shuffled);
            Assert.Equal("dairy", type);
            Assert.Equal(TypeKeys("dairy"), StoredKeys(f, id));
            Assert.True(StoredSettings(f, id).SimpleCounter);
        }

        [Fact]
        public async Task Create_WithChangedFeatures_IsCustom_StoredInRegistryOrder()
        {
            using var f = Build();
            var ticked = new List<string> { "feedback" };
            ticked.AddRange(OutletTypes.Find("dairy")!.Capabilities.Where(k => k != "loyalty"));
            var (id, type) = await Create(f, NewEmail(), "dairy", ticked);
            Assert.Equal("custom", type);
            var stored = StoredKeys(f, id);
            Assert.Contains("feedback", stored);
            Assert.DoesNotContain("loyalty", stored);
            Assert.Equal(Capabilities.Keys.Where(k => stored.Contains(k)).ToList(), stored);
            Assert.Equal("custom", InDb(f, db => db.Tenants.IgnoreQueryFilters().Single(t => t.Id == id).OutletType));
        }

        [Fact]
        public async Task Create_BakeryWithoutSimpleCounterOrKitchenScreen_KeepsThoseSwitchesOff()
        {
            using var f = Build();
            var ticked = OutletTypes.Find("bakery")!.Capabilities.Where(k => k != "simple-counter" && k != "kitchen-screen").ToList();
            var (id, type) = await Create(f, NewEmail(), "bakery", ticked);
            Assert.Equal("custom", type);
            var settings = StoredSettings(f, id);
            Assert.False(settings.SimpleCounter);
            Assert.False(settings.KitchenScreenEnabled);
            Assert.Equal(OrderType.Takeaway, settings.DefaultOrderType);
        }

        [Fact]
        public async Task Create_WithNoFeaturesTicked_IsCustomWithNothing()
        {
            using var f = Build();
            var (id, type) = await Create(f, NewEmail(), "restaurant", new string[0]);
            Assert.Equal("custom", type);
            Assert.Empty(StoredKeys(f, id));
        }

        [Fact]
        public async Task Create_WithoutType_IsARestaurant_AndKeepsDefaultSettings()
        {
            using var f = Build();
            var (id, type) = await Create(f, NewEmail(), null, null);
            Assert.Equal("restaurant", type);
            Assert.Equal(TypeKeys("restaurant"), StoredKeys(f, id));
            Assert.Equal("{}", InDb(f, db => db.Outlets.IgnoreQueryFilters().Single(o => o.TenantId == id).Settings));
        }

        [Fact]
        public async Task Create_WritesAnAuditRow_WithValidJson()
        {
            using var f = Build();
            var ticked = new[] { "tables", "qr-ordering" };
            var (id, _) = await Create(f, NewEmail(), "cafe", ticked);
            var log = InDb(f, db => db.AuditLogs.IgnoreQueryFilters().Single(a => a.TenantId == id && a.Action == "OutletType"));
            Assert.Equal("Tenant", log.EntityType);
            Assert.Equal(id.ToString(), log.EntityId);
            using var details = JsonDocument.Parse(log.Details!);
            Assert.Equal("custom", details.RootElement.GetProperty("outletType").GetString());
            Assert.Equal(new[] { "tables", "qr-ordering" }, details.RootElement.GetProperty("capabilities").EnumerateArray().Select(c => c.GetString()).ToArray());
        }

        [Fact]
        public async Task Create_WithUnknownType_Returns400_AndSavesNothing()
        {
            using var f = Build();
            var before = InDb(f, db => db.Tenants.IgnoreQueryFilters().Count());
            var email = NewEmail();
            var response = await Platform(f).PostAsync("/api/platform/tenants", Body(email, "food-truck", null));
            Assert.Equal("Choose a known outlet type.", await Refused(response, "outlettype"));
            Assert.Equal(before, InDb(f, db => db.Tenants.IgnoreQueryFilters().Count()));
            Assert.False(InDb(f, db => db.Users.IgnoreQueryFilters().Any(u => u.Email == email)));
        }

        [Fact]
        public async Task Create_WithEmptyType_Returns400()
        {
            using var f = Build();
            var response = await Platform(f).PostAsync("/api/platform/tenants", Body(NewEmail(), "", null));
            Assert.Equal("Choose a known outlet type.", await Refused(response, "outlettype"));
        }

        [Fact]
        public async Task Create_WithCustomTypeName_Returns400()
        {
            using var f = Build();
            var response = await Platform(f).PostAsync("/api/platform/tenants", Body(NewEmail(), "custom", new[] { "tables" }));
            Assert.Equal("Choose a known outlet type.", await Refused(response, "outlettype"));
        }

        [Fact]
        public async Task Create_WithFeaturesButNoType_Returns400()
        {
            using var f = Build();
            var response = await Platform(f).PostAsync("/api/platform/tenants", Body(NewEmail(), null, new[] { "tables" }));
            Assert.Equal("Choose the outlet type before the features.", await Refused(response, "capabilities"));
        }

        [Theory]
        [InlineData(new[] { "qr-ordering" }, "Capability qr-ordering needs tables.")]
        [InlineData(new[] { "stock", "drone-delivery" }, "Unknown capability: drone-delivery")]
        [InlineData(new[] { "stock", "stock" }, "Capability stock is listed twice.")]
        public async Task Create_WithBadFeatures_Returns400_AndSavesNothing(string[] ticked, string message)
        {
            using var f = Build();
            var before = InDb(f, db => db.Tenants.IgnoreQueryFilters().Count());
            var email = NewEmail();
            var response = await Platform(f).PostAsync("/api/platform/tenants", Body(email, "restaurant", ticked));
            Assert.Equal(message, await Refused(response, "capabilities"));
            Assert.Equal(before, InDb(f, db => db.Tenants.IgnoreQueryFilters().Count()));
            Assert.False(InDb(f, db => db.Users.IgnoreQueryFilters().Any(u => u.Email == email)));
        }

        [Theory]
        [InlineData("admin")]
        [InlineData("manager")]
        public async Task Create_ByAnOwnerOrManager_Returns403_AndSavesNothing(string role)
        {
            using var f = Build();
            var before = InDb(f, db => db.Tenants.IgnoreQueryFilters().Count());
            var response = await As(f, role, "1").PostAsync("/api/platform/tenants", Body(NewEmail(), "dairy", new[] { "stock" }));
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            Assert.Equal(before, InDb(f, db => db.Tenants.IgnoreQueryFilters().Count()));
        }

        [Fact]
        public async Task TenantList_ShowsTheOutletType()
        {
            using var f = Build();
            var (id, _) = await Create(f, NewEmail(), "bakery", null);
            using var doc = JsonDocument.Parse(await Platform(f).GetStringAsync("/api/platform/tenants"));
            var row = doc.RootElement.EnumerateArray().Single(t => t.GetProperty("id").GetInt32() == id);
            Assert.Equal("bakery", row.GetProperty("outletType").GetString());
        }
    }
}
