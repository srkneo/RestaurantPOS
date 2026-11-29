using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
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
    // C8: GET /api/me/capabilities lists what the signed-in business may use, by the same rule as the C6 filter
    // (own list C3 AND plan C4 AND shop PC lease C5), in registry order. Only the caller's own business counts.
    public class MeCapabilitiesTests : IClassFixture<WebApplicationFactory<Program>>, IDisposable
    {
        private const string Path = "/api/me/capabilities";
        private readonly WebApplicationFactory<Program> _factory;
        private readonly ECDsa _key = ECDsa.Create(ECCurve.NamedCurves.nistP256);

        public MeCapabilitiesTests(WebApplicationFactory<Program> factory) => _factory = factory;

        public void Dispose() => _key.Dispose();

        private WebApplicationFactory<Program> Build(Dictionary<string, string?>? settings = null, bool testAuth = true)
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
                    if (testAuth)
                    {
                        services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                        services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
                    }
                });
            });
        }

        private static void SetTenant(WebApplicationFactory<Program> f, int id, string? capabilities, string? plan = null)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = db.Tenants.IgnoreQueryFilters().Single(t => t.Id == id);
            tenant.Capabilities = capabilities;
            tenant.Plan = plan;
            db.SaveChanges();
        }

        private static int AddTenant(WebApplicationFactory<Program> f, string name, string? capabilities)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = new Tenant { Name = name, IsActive = true, Capabilities = capabilities };
            db.Tenants.Add(tenant);
            db.SaveChanges();
            return tenant.Id;
        }

        private static async Task<(HttpStatusCode Status, List<string>? Keys)> Get(WebApplicationFactory<Program> f, string role = "admin",
            string tenant = "1", string? extraRole = null, string path = Path)
        {
            var client = f.CreateClient();
            using var request = new HttpRequestMessage(HttpMethod.Get, path);
            request.Headers.Add("X-Test-Role", role);
            request.Headers.Add("X-Test-Tenant", tenant);
            if (extraRole != null) request.Headers.Add("X-Test-Extra-Role", extraRole);
            var response = await client.SendAsync(request);
            if (response.StatusCode != HttpStatusCode.OK) return (response.StatusCode, null);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var keys = doc.RootElement.GetProperty("capabilities").EnumerateArray().Select(e => e.GetString()!).ToList();
            return (response.StatusCode, keys);
        }

        private void StoreLease(WebApplicationFactory<Program> f, string[]? capabilities)
        {
            var now = DateTime.UtcNow;
            var file = POSSystem.Platform.Licence.Sign(new LicencePayload("L1", "Anand Restaurant", "yearly", now, now.AddDays(7), now.AddDays(300), null, capabilities), _key);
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

        private Dictionary<string, string?> ShopPc() => new()
        {
            ["Licence:Required"] = "true",
            ["Licence:PublicKey"] = Convert.ToBase64String(_key.ExportSubjectPublicKeyInfo())
        };

        private static ClaimsPrincipal User(string? tenant, params string[] roles)
        {
            var claims = new List<Claim> { new Claim(ClaimTypes.Name, "test@pos.local") };
            foreach (var role in roles) claims.Add(new Claim(ClaimTypes.Role, role));
            if (tenant != null) claims.Add(new Claim("tenant_id", tenant));
            return new ClaimsPrincipal(new ClaimsIdentity(claims, "Test"));
        }

        private static async Task<IReadOnlyList<string>> For(WebApplicationFactory<Program> f, ClaimsPrincipal user)
        {
            using var scope = f.Services.CreateScope();
            var sp = scope.ServiceProvider;
            return await MeCapabilityEndpoints.For(user, sp.GetRequiredService<AppDbContext>(), sp.GetRequiredService<IConfiguration>(), sp.GetRequiredService<LicenceService>());
        }

        [Fact]
        public async Task NoList_GivesEveryCapability_InRegistryOrder()
        {
            using var f = Build();
            SetTenant(f, 1, null);
            var (status, keys) = await Get(f);
            Assert.Equal(HttpStatusCode.OK, status);
            Assert.Equal(Capabilities.Keys.ToList(), keys);
        }

        [Fact]
        public async Task OwnList_GivesExactlyThatList()
        {
            using var f = Build();
            var cloudKitchen = TenantCapabilities.ForType("cloud-kitchen");
            SetTenant(f, 1, cloudKitchen);
            var (status, keys) = await Get(f);
            Assert.Equal(HttpStatusCode.OK, status);
            Assert.Equal(TenantCapabilities.Parse(cloudKitchen).ToList(), keys);
            Assert.DoesNotContain(Capabilities.Tables, keys!);
            Assert.DoesNotContain(Capabilities.QrOrdering, keys!);
        }

        [Fact]
        public async Task EmptyList_GivesNothing()
        {
            using var f = Build();
            SetTenant(f, 1, "[]");
            var (status, keys) = await Get(f);
            Assert.Equal(HttpStatusCode.OK, status);
            Assert.Empty(keys!);
        }

        [Fact]
        public async Task EveryRole_AndASupportSession_GetTheSameList()
        {
            using var f = Build();
            SetTenant(f, 1, "[\"tables\",\"tokens\"]");
            foreach (var role in new[] { "admin", "manager", "cashier", "waiter", "kitchen" })
            {
                var (status, keys) = await Get(f, role);
                Assert.Equal(HttpStatusCode.OK, status);
                Assert.Equal(new[] { "tables", "tokens" }, keys);
            }
            var (supportStatus, supportKeys) = await Get(f, "admin", extraRole: "support");
            Assert.Equal(HttpStatusCode.OK, supportStatus);
            Assert.Equal(new[] { "tables", "tokens" }, supportKeys);
        }

        [Fact]
        public async Task Plan_LimitsTheList()
        {
            using var f = Build(new Dictionary<string, string?> { ["Plans:monthly:Capabilities"] = "tables,tokens,qr-ordering" });
            SetTenant(f, 1, null, "monthly");
            var (status, keys) = await Get(f);
            Assert.Equal(HttpStatusCode.OK, status);
            Assert.Equal(new[] { "tables", "tokens", "qr-ordering" }, keys);
        }

        [Fact]
        public async Task PlanWithoutTheDependency_DropsTheCapability()
        {
            using var f = Build(new Dictionary<string, string?> { ["Plans:monthly:Capabilities"] = "qr-ordering,tokens" });
            SetTenant(f, 1, null, "monthly");
            var (_, keys) = await Get(f);
            Assert.Equal(new[] { "tokens" }, keys);
        }

        [Fact]
        public async Task OnlyTheCallersOwnBusinessCounts()
        {
            using var f = Build();
            SetTenant(f, 1, null);
            var other = AddTenant(f, "Night Kitchen", "[]").ToString(System.Globalization.CultureInfo.InvariantCulture);
            var (_, otherKeys) = await Get(f, tenant: other);
            Assert.Empty(otherKeys!);
            var (_, askedForAnother) = await Get(f, tenant: other, path: Path + "?tenantId=1");
            Assert.Empty(askedForAnother!);
            var (_, ownKeys) = await Get(f);
            Assert.Equal(Capabilities.Keys.ToList(), ownKeys);
        }

        [Fact]
        public async Task PlatformOwner_GetsEveryCapability()
        {
            using var f = Build();
            SetTenant(f, 1, "[]");
            var (status, keys) = await Get(f, "platform");
            Assert.Equal(HttpStatusCode.OK, status);
            Assert.Equal(Capabilities.Keys.ToList(), keys);
        }

        [Fact]
        public async Task WithoutSignIn_Returns401()
        {
            using var f = Build(testAuth: false);
            var response = await f.CreateClient().GetAsync(Path);
            Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        }

        [Fact]
        public async Task CallerWithoutABusiness_GetsEveryCapability()
        {
            using var f = Build();
            Assert.Equal(Capabilities.Keys.ToList(), await For(f, User(null, "admin")));
            Assert.Equal(Capabilities.Keys.ToList(), await For(f, User("999999", "admin")));
        }

        [Fact]
        public async Task ShopPcLease_LimitsTheList_AndAnOldLeaseKeepsEverything()
        {
            using var f = Build(ShopPc());
            SetTenant(f, 1, null);
            StoreLease(f, new[] { "tables", "tokens" });
            Assert.Equal(new[] { "tables", "tokens" }, await For(f, User("1", "admin")));
            StoreLease(f, null);
            Assert.Equal(Capabilities.Keys.ToList(), await For(f, User("1", "admin")));
        }

        [Fact]
        public async Task NullUser_Throws()
        {
            using var f = Build();
            var error = await Assert.ThrowsAsync<ArgumentException>(() => For(f, null!));
            Assert.Equal("User is missing.", error.Message);
        }
    }
}
