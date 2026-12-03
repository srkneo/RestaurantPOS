using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using POSSystem.Inventory;
using POSSystem.Reservations;
using Xunit;

namespace RestaurantPOS.Tests
{
    public class CapabilityMatrixTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public CapabilityMatrixTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private (WebApplicationFactory<Program> Factory, TimeZoneInfo Zone) Build(Dictionary<string, string?>? settings = null)
        {
            var dbName = Guid.NewGuid().ToString();
            var f = _factory.WithWebHostBuilder(builder =>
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
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var zone = BusinessClock.FindZone(db.Outlets.Single(o => o.Id == 1).TimeZone);
            return (f, zone);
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

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static IEnumerable<RouteEndpoint> Endpoints(WebApplicationFactory<Program> f) =>
            f.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>();

        private static string Url(RouteEndpoint e) =>
            Regex.Replace("/" + e.RoutePattern.RawText!.TrimStart('/'), @"\{[^}]+\}", "1");

        private static string Method(RouteEndpoint e) =>
            e.Metadata.GetMetadata<HttpMethodMetadata>()!.HttpMethods.First();

        private static string? RoleFor(RouteEndpoint e)
        {
            if (e.Metadata.GetMetadata<IAllowAnonymous>() != null) return null;
            var roles = e.Metadata.GetOrderedMetadata<IAuthorizeData>()
                .FirstOrDefault(a => !string.IsNullOrWhiteSpace(a.Roles))?.Roles;
            return string.IsNullOrWhiteSpace(roles)
                ? "admin"
                : roles.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)[0];
        }

        private static Task<HttpResponseMessage> Send(HttpClient c, string method, string url)
        {
            if (method == "GET" || method == "DELETE")
                return c.SendAsync(new HttpRequestMessage(new HttpMethod(method), url));
            var req = new HttpRequestMessage(new HttpMethod(method), url) { Content = Json(new { }) };
            return c.SendAsync(req);
        }

        private static string WithoutCapability(string key)
        {
            var excluded = new HashSet<string>(StringComparer.Ordinal) { key };
            bool added;
            do
            {
                added = false;
                foreach (var c in Capabilities.All)
                {
                    if (!excluded.Contains(c.Key) && c.DependsOn.Any(excluded.Contains))
                    {
                        excluded.Add(c.Key);
                        added = true;
                    }
                }
            } while (added);
            return TenantCapabilities.ToJson(Capabilities.Keys.Where(k => !excluded.Contains(k)));
        }

        public static IEnumerable<object[]> Keys => Capabilities.Keys.Select(k => new object[] { k });

        // Capabilities with no dedicated server endpoints (UI-only / mode switches):
        private static readonly HashSet<string> UiOnly = new(StringComparer.Ordinal)
        {
            Capabilities.KitchenScreen,  // reads shared order endpoints; screen hidden by C8
            Capabilities.Tokens,         // reads shared order endpoints; screen hidden by C8
            Capabilities.SellByWeight,   // menu item display/unit option on POS and menu form
            Capabilities.SimpleCounter   // POS mode setting controlled on the client
        };

        // QA2b closes these four known gaps behind RequireCapability:
        private static readonly HashSet<string> KnownGaps = new(StringComparer.Ordinal)
        {
            Capabilities.Combos,
            Capabilities.Shifts,
            Capabilities.CreditNotes,
            Capabilities.Expenses
        };

        [Theory]
        [MemberData(nameof(Keys))]
        public async Task Off_EveryEndpointOfTheCapabilityGives403WithItsMessage(string key)
        {
            var (f, _) = Build();
            using var _ = f;
            var tenantId = AddTenant(f, $"QA2-Off-{key}-{Guid.NewGuid():N}", WithoutCapability(key));
            var tenantHeader = tenantId.ToString(CultureInfo.InvariantCulture);

            var endpoints = Endpoints(f)
                .Where(e => e.Metadata.GetMetadata<CapabilityMetadata>()?.Key == key && RoleFor(e) != null)
                .ToList();

            foreach (var ep in endpoints)
            {
                var method = Method(ep);
                var role = RoleFor(ep)!;
                using var client = As(f, role, tenantHeader);
                var response = await Send(client, method, Url(ep));
                var body = await response.Content.ReadAsStringAsync();

                Assert.True(response.StatusCode == HttpStatusCode.Forbidden,
                    $"Expected 403 for {method} {ep.RoutePattern.RawText} as {role} without {key}, got {(int)response.StatusCode}: {body}");
                using var doc = JsonDocument.Parse(body);
                Assert.True(doc.RootElement.TryGetProperty("capability", out var capProp) && capProp.GetString() == key,
                    $"Expected capability '{key}' for {method} {ep.RoutePattern.RawText}, got: {body}");
                Assert.True(doc.RootElement.TryGetProperty("message", out var msgProp) && msgProp.GetString() == CapabilityFilter.Message(key),
                    $"Expected message '{CapabilityFilter.Message(key)}' for {method} {ep.RoutePattern.RawText}, got: {body}");
            }
        }

        [Theory]
        [MemberData(nameof(Keys))]
        public async Task On_NoEndpointIsRefusedForTheCapability(string key)
        {
            var (f, _) = Build();
            using var _ = f;
            var endpoints = Endpoints(f)
                .Where(e => e.Metadata.GetMetadata<CapabilityMetadata>()?.Key == key && RoleFor(e) != null)
                .ToList();

            foreach (var ep in endpoints)
            {
                var method = Method(ep);
                var role = RoleFor(ep)!;
                using var client = As(f, role, "1");
                var response = await Send(client, method, Url(ep));
                if (response.StatusCode == HttpStatusCode.Forbidden)
                {
                    var body = await response.Content.ReadAsStringAsync();
                    var refusedForCap = false;
                    if (!string.IsNullOrWhiteSpace(body))
                    {
                        using var doc = JsonDocument.Parse(body);
                        if (doc.RootElement.TryGetProperty("capability", out var cap) && cap.GetString() == key)
                            refusedForCap = true;
                    }
                    Assert.False(refusedForCap, $"Endpoint {method} {ep.RoutePattern.RawText} refused with capability '{key}' for tenant 1: {body}");
                }
            }
        }

        [Fact]
        public void EveryCapabilityIsCoveredOrListed()
        {
            var (f, _) = Build();
            using var _ = f;
            var covered = Endpoints(f)
                .Select(e => e.Metadata.GetMetadata<CapabilityMetadata>()?.Key)
                .Where(k => k != null)
                .ToHashSet(StringComparer.Ordinal)!;

            foreach (var key in Capabilities.Keys)
            {
                if (covered.Contains(key))
                {
                    Assert.False(UiOnly.Contains(key) || KnownGaps.Contains(key),
                        $"QA2: {key} is protected now - remove it from the list.");
                }
                else
                {
                    Assert.True(UiOnly.Contains(key) || KnownGaps.Contains(key),
                        $"QA2: capability {key} has no endpoint behind RequireCapability and is not listed as UI-only.");
                }
            }
        }

        [Fact]
        public void AnonymousCapabilityEndpointsAreListed()
        {
            var (f, _) = Build();
            using var _ = f;
            // QR guest and feedback guest routes use AllowAnonymous without RequireCapability (enforcing PlanCapabilities inside handlers).
            var expected = Array.Empty<string>();
            var actual = Endpoints(f)
                .Where(e => e.Metadata.GetMetadata<CapabilityMetadata>() != null && e.Metadata.GetMetadata<IAllowAnonymous>() != null)
                .Select(e => $"{Method(e)} {e.RoutePattern.RawText}")
                .OrderBy(s => s, StringComparer.Ordinal)
                .ToArray();

            Assert.Equal(expected, actual);
        }

        [Fact]
        public async Task PlatformIsNeverRefused()
        {
            var (f, _) = Build();
            using var _ = f;
            var byCapability = Endpoints(f)
                .Where(e => e.Metadata.GetMetadata<CapabilityMetadata>() != null)
                .OrderBy(e => e.RoutePattern.RawText, StringComparer.Ordinal)
                .GroupBy(e => e.Metadata.GetMetadata<CapabilityMetadata>()!.Key)
                .Select(g => g.First())
                .ToList();

            foreach (var ep in byCapability)
            {
                var key = ep.Metadata.GetMetadata<CapabilityMetadata>()!.Key;
                var tenantId = AddTenant(f, $"QA2-Plat-{key}-{Guid.NewGuid():N}", WithoutCapability(key));
                using var client = As(f, "platform", tenantId.ToString(CultureInfo.InvariantCulture));
                var response = await Send(client, Method(ep), Url(ep));
                if (response.StatusCode == HttpStatusCode.Forbidden)
                {
                    var body = await response.Content.ReadAsStringAsync();
                    var refusedForCap = false;
                    if (!string.IsNullOrWhiteSpace(body))
                    {
                        using var doc = JsonDocument.Parse(body);
                        if (doc.RootElement.TryGetProperty("capability", out var cap) && cap.GetString() == key)
                            refusedForCap = true;
                    }
                    Assert.False(refusedForCap, $"Platform role refused on {Method(ep)} {ep.RoutePattern.RawText}: {body}");
                }
            }
        }

        [Fact]
        public async Task AnotherBusinessesSwitchDoesNotLeak()
        {
            var (f, _) = Build();
            using var _ = f;
            var tenantA = AddTenant(f, $"QA2-A-{Guid.NewGuid():N}", WithoutCapability(Capabilities.Stock));
            var tenantB = AddTenant(f, $"QA2-B-{Guid.NewGuid():N}", TenantCapabilities.ToJson(Capabilities.Keys));

            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.CurrentTenantId = tenantA;
                db.StockItems.Add(new StockItem { Name = "QA2 Stock A", Unit = "kg", Quantity = 3m });
                db.SaveChanges();

                db.CurrentTenantId = tenantB;
                db.StockItems.Add(new StockItem { Name = "QA2 Stock B", Unit = "kg", Quantity = 7m });
                db.SaveChanges();
            }

            using var clientA = As(f, "admin", tenantA.ToString(CultureInfo.InvariantCulture));
            var resA = await clientA.GetAsync("/api/stock");
            Assert.Equal(HttpStatusCode.Forbidden, resA.StatusCode);
            var bodyA = await resA.Content.ReadAsStringAsync();
            using (var doc = JsonDocument.Parse(bodyA))
            {
                Assert.Equal(CapabilityFilter.Message(Capabilities.Stock), doc.RootElement.GetProperty("message").GetString());
            }

            using var clientB = As(f, "admin", tenantB.ToString(CultureInfo.InvariantCulture));
            var resB = await clientB.GetAsync("/api/stock");
            Assert.NotEqual(HttpStatusCode.Forbidden, resB.StatusCode);
            Assert.Equal(HttpStatusCode.OK, resB.StatusCode);
            var bodyB = await resB.Content.ReadAsStringAsync();
            Assert.Contains("QA2 Stock B", bodyB);
            Assert.DoesNotContain("QA2 Stock A", bodyB);
        }

        [Fact]
        public void UnknownCapabilityIsRejected()
        {
            var ex = Assert.Throws<ArgumentException>(() => new CapabilityFilter("nope"));
            Assert.Equal("Unknown capability: nope", ex.Message);
        }
    }
}
