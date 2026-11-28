using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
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
    // C6: RequireCapability("x") answers 403 with a clear message when the caller's business does not have x
    // (its own list C3 AND its plan C4 AND, on a shop PC, its signed lease C5). The endpoint then does not run.
    public class CapabilityFilterTests : IClassFixture<WebApplicationFactory<Program>>, IDisposable
    {
        private const string Ran = "endpoint ran";
        private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);
        private readonly WebApplicationFactory<Program> _factory;
        private readonly ECDsa _key = ECDsa.Create(ECCurve.NamedCurves.nistP256);

        public CapabilityFilterTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        public void Dispose() => _key.Dispose();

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
                });
            });
        }

        private Dictionary<string, string?> ShopPc() => new()
        {
            ["Licence:Required"] = "true",
            ["Licence:PublicKey"] = Convert.ToBase64String(_key.ExportSubjectPublicKeyInfo())
        };

        private static string AddTenant(WebApplicationFactory<Program> f, string name, string? capabilities, string? plan = null)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = new Tenant { Name = name, Capabilities = capabilities, Plan = plan };
            db.Tenants.Add(tenant);
            db.SaveChanges();
            return tenant.Id.ToString(System.Globalization.CultureInfo.InvariantCulture);
        }

        private static void StoreLease(WebApplicationFactory<Program> f, string[]? capabilities, ECDsa signer)
        {
            var now = DateTime.UtcNow;
            var file = POSSystem.Platform.Licence.Sign(new LicencePayload("L1", "Anand Restaurant", "yearly", now, now.AddDays(7), now.AddDays(300), null, capabilities), signer);
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var record = db.LicenceRecords.FirstOrDefault(x => x.Id == 1);
            if (record == null)
            {
                record = new LicenceRecord { Id = 1, DeviceId = "device-1", LastSeenUtc = now };
                db.LicenceRecords.Add(record);
            }
            record.Payload = file.Payload;
            record.Signature = file.Signature;
            db.SaveChanges();
        }

        private static ClaimsPrincipal User(string? tenant, params string[] roles)
        {
            var claims = new List<Claim> { new Claim(ClaimTypes.Name, "test@pos.local") };
            foreach (var role in roles) claims.Add(new Claim(ClaimTypes.Role, role));
            if (tenant != null) claims.Add(new Claim("tenant_id", tenant));
            return new ClaimsPrincipal(new ClaimsIdentity(claims, "Test"));
        }

        private static async Task<object?> Call(WebApplicationFactory<Program> f, string key, ClaimsPrincipal user)
        {
            using var scope = f.Services.CreateScope();
            var http = new DefaultHttpContext { RequestServices = scope.ServiceProvider, User = user };
            var context = new DefaultEndpointFilterInvocationContext(http);
            return await new CapabilityFilter(key).InvokeAsync(context, _ => ValueTask.FromResult<object?>(Ran));
        }

        private static void AssertBlocked(object? result, string key)
        {
            Assert.NotEqual<object?>(Ran, result);
            var status = Assert.IsAssignableFrom<IStatusCodeHttpResult>(result);
            Assert.Equal((int?)StatusCodes.Status403Forbidden, status.StatusCode);
            var value = Assert.IsAssignableFrom<IValueHttpResult>(result).Value;
            using var doc = JsonDocument.Parse(JsonSerializer.Serialize(value, Web));
            Assert.Equal(CapabilityFilter.Message(key), doc.RootElement.GetProperty("message").GetString());
            Assert.Equal(key, doc.RootElement.GetProperty("capability").GetString());
        }

        private sealed class FakeBuilder : IEndpointConventionBuilder
        {
            public List<Action<EndpointBuilder>> Conventions { get; } = new();
            public void Add(Action<EndpointBuilder> convention) => Conventions.Add(convention);
        }

        [Fact]
        public void Message_NamesTheFeature_WordForWord()
        {
            Assert.Equal("Reservations is not in your plan. Ask your provider to switch it on.", CapabilityFilter.Message(Capabilities.Reservations));
            Assert.Equal("Kitchen screen is not in your plan. Ask your provider to switch it on.", CapabilityFilter.Message(Capabilities.KitchenScreen));
        }

        [Theory]
        [InlineData(null)]
        [InlineData("")]
        [InlineData("night-club")]
        [InlineData("Tables")]
        public void UnknownCapability_Throws(string? key)
        {
            Assert.Equal($"Unknown capability: {key}", Assert.Throws<ArgumentException>(() => new CapabilityFilter(key!)).Message);
            Assert.Equal($"Unknown capability: {key}", Assert.Throws<ArgumentException>(() => new FakeBuilder().RequireCapability(key!)).Message);
        }

        [Fact]
        public void RequireCapability_AddsOneFilter_AndReturnsTheSameBuilder()
        {
            var builder = new FakeBuilder();
            Assert.Same(builder, builder.RequireCapability(Capabilities.Loyalty));
            Assert.Single(builder.Conventions);
            Assert.Equal(Capabilities.Loyalty, new CapabilityFilter(Capabilities.Loyalty).Key);
        }

        [Fact]
        public async Task BusinessWithTheCapability_RunsTheEndpoint()
        {
            using var f = Build();
            var id = AddTenant(f, "Anand Thali House", TenantCapabilities.ForType(OutletTypes.Restaurant));
            Assert.Equal(Ran, await Call(f, Capabilities.Tables, User(id, "admin")));
            Assert.Equal(Ran, await Call(f, Capabilities.Tables, User(id, "cashier")));
        }

        [Fact]
        public async Task BusinessWithoutTheCapability_Gets403_ForEveryRole()
        {
            using var f = Build();
            var id = AddTenant(f, "Night Kitchen", TenantCapabilities.ForType("cloud-kitchen"));
            foreach (var role in new[] { "admin", "manager", "cashier", "waiter", "kitchen" })
                AssertBlocked(await Call(f, Capabilities.Tables, User(id, role)), Capabilities.Tables);
            AssertBlocked(await Call(f, Capabilities.Reservations, User(id, "admin")), Capabilities.Reservations);
            Assert.Equal(Ran, await Call(f, Capabilities.KitchenScreen, User(id, "admin")));
        }

        [Fact]
        public async Task SupportSession_IsLimitedLikeTheOwner()
        {
            using var f = Build();
            var id = AddTenant(f, "Night Kitchen", TenantCapabilities.ForType("cloud-kitchen"));
            AssertBlocked(await Call(f, Capabilities.Tables, User(id, "admin", "support")), Capabilities.Tables);
        }

        [Fact]
        public async Task EmptyList_BlocksEverything_AndNoList_KeepsEverything()
        {
            using var f = Build();
            var none = AddTenant(f, "Nothing", "[]");
            var old = AddTenant(f, "Before C3", null);
            foreach (var key in Capabilities.Keys)
            {
                AssertBlocked(await Call(f, key, User(none, "admin")), key);
                Assert.Equal(Ran, await Call(f, key, User(old, "admin")));
            }
        }

        [Fact]
        public async Task OnlyTheCallersOwnBusinessCounts()
        {
            using var f = Build();
            var withTables = AddTenant(f, "Anand Thali House", TenantCapabilities.ForType(OutletTypes.Restaurant));
            var withoutTables = AddTenant(f, "Night Kitchen", TenantCapabilities.ForType("cloud-kitchen"));
            AssertBlocked(await Call(f, Capabilities.Tables, User(withoutTables, "admin")), Capabilities.Tables);
            Assert.Equal(Ran, await Call(f, Capabilities.Tables, User(withTables, "admin")));
        }

        [Fact]
        public async Task PlanWithoutTheCapability_Gets403()
        {
            using var f = Build(new Dictionary<string, string?> { ["Plans:monthly:Capabilities"] = "tables,stock" });
            var monthly = AddTenant(f, "Anand Thali House", null, "monthly");
            var free = AddTenant(f, "Free Shop", null, null);
            Assert.Equal(Ran, await Call(f, Capabilities.Tables, User(monthly, "admin")));
            Assert.Equal(Ran, await Call(f, Capabilities.Stock, User(monthly, "admin")));
            AssertBlocked(await Call(f, Capabilities.Loyalty, User(monthly, "admin")), Capabilities.Loyalty);
            AssertBlocked(await Call(f, Capabilities.Reservations, User(monthly, "admin")), Capabilities.Reservations);
            Assert.Equal(Ran, await Call(f, Capabilities.Loyalty, User(free, "admin")));
        }

        [Fact]
        public async Task PlanLeavingOutADependency_Blocks()
        {
            using var f = Build(new Dictionary<string, string?> { ["Plans:monthly:Capabilities"] = "reservations" });
            var id = AddTenant(f, "Anand Thali House", null, "monthly");
            AssertBlocked(await Call(f, Capabilities.Reservations, User(id, "admin")), Capabilities.Reservations);
            AssertBlocked(await Call(f, Capabilities.Tables, User(id, "admin")), Capabilities.Tables);
        }

        [Fact]
        public async Task CallsWithoutABusiness_AreNotLimitedHere()
        {
            using var f = Build();
            var id = AddTenant(f, "Nothing", "[]");
            Assert.Equal(Ran, await Call(f, Capabilities.Tables, User(id, "platform")));
            Assert.Equal(Ran, await Call(f, Capabilities.Tables, User("0", "platform")));
            Assert.Equal(Ran, await Call(f, Capabilities.Tables, User(null, "admin")));
            Assert.Equal(Ran, await Call(f, Capabilities.Tables, User("abc", "admin")));
            Assert.Equal(Ran, await Call(f, Capabilities.Tables, User("-5", "admin")));
            Assert.Equal(Ran, await Call(f, Capabilities.Tables, User("999999", "admin")));
            Assert.Equal(Ran, await Call(f, Capabilities.Tables, new ClaimsPrincipal(new ClaimsIdentity())));
        }

        [Fact]
        public async Task LeaseCapabilities_NullWhenNotAShopPc_OrNoValidLease()
        {
            using (var cloud = Build(new Dictionary<string, string?> { ["Licence:Required"] = "false" }))
                Assert.Null(await cloud.Services.GetRequiredService<LicenceService>().LeaseCapabilities());

            using var f = Build(ShopPc());
            var licence = f.Services.GetRequiredService<LicenceService>();
            Assert.Null(await licence.LeaseCapabilities());

            using (var other = ECDsa.Create(ECCurve.NamedCurves.nistP256))
                StoreLease(f, new[] { "tables" }, other); // signed with the wrong key
            Assert.Null(await licence.LeaseCapabilities());

            StoreLease(f, new[] { "stock", "tables" }, _key);
            Assert.Equal(new[] { "tables", "stock" }, (await licence.LeaseCapabilities())!.ToArray());

            StoreLease(f, null, _key); // lease signed before C5
            Assert.Equal(Capabilities.Keys.ToArray(), (await licence.LeaseCapabilities())!.ToArray());
        }

        [Fact]
        public async Task ShopPcLease_LimitsToo()
        {
            using var f = Build(ShopPc());
            var id = AddTenant(f, "Anand Thali House", null);
            StoreLease(f, new[] { "tables", "stock" }, _key);
            Assert.Equal(Ran, await Call(f, Capabilities.Tables, User(id, "cashier")));
            AssertBlocked(await Call(f, Capabilities.Loyalty, User(id, "cashier")), Capabilities.Loyalty);
        }

        [Fact]
        public async Task ShopPcLease_AndTheBusinessListBothCount()
        {
            using var f = Build(ShopPc());
            var id = AddTenant(f, "Night Kitchen", TenantCapabilities.ForType("cloud-kitchen"));
            StoreLease(f, null, _key);
            AssertBlocked(await Call(f, Capabilities.Tables, User(id, "admin")), Capabilities.Tables);
            Assert.Equal(Ran, await Call(f, Capabilities.KitchenScreen, User(id, "admin")));
        }
    }
}
