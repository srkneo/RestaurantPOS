using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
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
    // C7b: every /api/customers endpoint answers 403 with the C6 message when the caller's business does not have
    // the loyalty capability (its own list C3 or its plan C4). Businesses that have it work as before.
    public class LoyaltyCapabilityTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string Off = "Loyalty is not in your plan. Ask your provider to switch it on.";
        private const string OnlyLoyalty = "[\"loyalty\"]";
        private const string NoLoyalty = "[\"tables\",\"tokens\"]";
        private static readonly string[] CounterRoles = { "cashier", "manager", "admin" };
        private static readonly string[] ManagerRoles = { "manager", "admin" };
        private readonly WebApplicationFactory<Program> _factory;

        public LoyaltyCapabilityTests(WebApplicationFactory<Program> factory) => _factory = factory;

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

        private static List<string> StoredNames(WebApplicationFactory<Program> f)
        {
            using var scope = f.Services.CreateScope();
            return scope.ServiceProvider.GetRequiredService<AppDbContext>().Customers.IgnoreQueryFilters().AsNoTracking()
                .Select(c => c.Name).ToList();
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static object Guest(string name = "Asha Patel", string phone = "98250 12345") => new { name, phone, consent = true };

        private static async Task AssertOff(HttpResponseMessage response)
        {
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            Assert.Equal(Off, doc.RootElement.GetProperty("message").GetString());
            Assert.Equal("loyalty", doc.RootElement.GetProperty("capability").GetString());
        }

        private static async Task<int> Join(HttpClient client, string name = "Asha Patel", string phone = "98250 12345")
        {
            var created = await client.PostAsync("/api/customers", Json(Guest(name, phone)));
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            using var doc = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
            return doc.RootElement.GetProperty("id").GetInt32();
        }

        [Fact]
        public async Task FeatureOn_EveryCounterRole_UsesLoyalty()
        {
            using var f = Build();
            SetTenant(f, 1, OnlyLoyalty);
            var id = await Join(As(f, "cashier"));
            foreach (var role in CounterRoles)
            {
                var client = As(f, role);
                Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/customers")).StatusCode);
                Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/customers/by-phone?phone=9825012345")).StatusCode);
                Assert.Equal(HttpStatusCode.OK, (await client.GetAsync($"/api/customers/{id}/moves")).StatusCode);
                Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/customers/settings")).StatusCode);
            }
            Assert.Equal(HttpStatusCode.OK, (await As(f, "manager").PutAsync("/api/customers/settings", Json(new { enabled = true, rupeesPerPoint = 100, pointValue = 1 }))).StatusCode);
            Assert.Equal(HttpStatusCode.NoContent, (await As(f, "admin").DeleteAsync($"/api/customers/{id}")).StatusCode);
            Assert.Empty(StoredNames(f));
        }

        [Fact]
        public async Task OldBusinessWithoutAList_KeepsLoyalty()
        {
            using var f = Build();
            SetTenant(f, 1, null);
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").GetAsync("/api/customers")).StatusCode);
            await Join(As(f, "cashier"));
            Assert.Single(StoredNames(f));
        }

        [Fact]
        public async Task FeatureOff_EveryEndpoint_Gets403WithTheMessage()
        {
            using var f = Build();
            SetTenant(f, 1, OnlyLoyalty);
            var id = await Join(As(f, "cashier"));
            SetTenant(f, 1, NoLoyalty);
            foreach (var role in CounterRoles)
            {
                var client = As(f, role);
                await AssertOff(await client.GetAsync("/api/customers"));
                await AssertOff(await client.GetAsync("/api/customers?search=Asha"));
                await AssertOff(await client.GetAsync("/api/customers/by-phone?phone=9825012345"));
                await AssertOff(await client.PostAsync("/api/customers", Json(Guest("Ravi " + role, "9898989898"))));
                await AssertOff(await client.PutAsync($"/api/customers/{id}", Json(Guest("Changed"))));
                await AssertOff(await client.GetAsync($"/api/customers/{id}/moves"));
                await AssertOff(await client.GetAsync("/api/customers/settings"));
            }
            foreach (var role in ManagerRoles)
            {
                var client = As(f, role);
                await AssertOff(await client.PutAsync("/api/customers/settings", Json(new { enabled = true, rupeesPerPoint = 50, pointValue = 1 })));
                await AssertOff(await client.DeleteAsync($"/api/customers/{id}"));
            }
            Assert.Equal("Asha Patel", Assert.Single(StoredNames(f)));
        }

        [Fact]
        public async Task FeatureOff_WrongInput_StillGets403_Not400()
        {
            using var f = Build();
            SetTenant(f, 1, "[]");
            var client = As(f, "manager");
            await AssertOff(await client.PostAsync("/api/customers", Json(new { })));
            await AssertOff(await client.PostAsync("/api/customers", Json(new { name = "", phone = "12", consent = false })));
            await AssertOff(await client.PutAsync("/api/customers/settings", Json(new { enabled = true, rupeesPerPoint = -5, pointValue = 0 })));
            await AssertOff(await client.GetAsync("/api/customers/by-phone"));
            await AssertOff(await client.GetAsync("/api/customers/999999/moves"));
            await AssertOff(await client.DeleteAsync("/api/customers/999999"));
            Assert.Empty(StoredNames(f));
        }

        [Fact]
        public async Task WaiterAndKitchen_StillGetThePlain403_WhetherTheFeatureIsOnOrOff()
        {
            using var f = Build();
            foreach (var caps in new[] { OnlyLoyalty, "[]" })
            {
                SetTenant(f, 1, caps);
                foreach (var role in new[] { "waiter", "kitchen" })
                {
                    Assert.Equal(HttpStatusCode.Forbidden, (await As(f, role).GetAsync("/api/customers")).StatusCode);
                    Assert.Equal(HttpStatusCode.Forbidden, (await As(f, role).PostAsync("/api/customers", Json(Guest()))).StatusCode);
                }
                Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").PutAsync("/api/customers/settings", Json(new { enabled = true, rupeesPerPoint = 100, pointValue = 1 }))).StatusCode);
            }
            Assert.Empty(StoredNames(f));
        }

        [Fact]
        public async Task AnotherBusinessSwitchedOff_DoesNotChangeThisOne()
        {
            using var f = Build();
            SetTenant(f, 1, OnlyLoyalty);
            var other = AddTenant(f, "Night Kitchen", NoLoyalty).ToString(CultureInfo.InvariantCulture);
            await AssertOff(await As(f, "admin", other).GetAsync("/api/customers"));
            await AssertOff(await As(f, "cashier", other).PostAsync("/api/customers", Json(Guest())));
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").GetAsync("/api/customers")).StatusCode);
            await Join(As(f, "cashier"));
            Assert.Single(StoredNames(f));
        }

        [Fact]
        public async Task PlanWithoutLoyalty_Gets403_AndAPlanWithIt_Works()
        {
            using var f = Build(new Dictionary<string, string?>
            {
                ["Plans:monthly:Capabilities"] = "tables,stock",
                ["Plans:yearly:Capabilities"] = "tables,loyalty"
            });
            SetTenant(f, 1, null, "monthly");
            await AssertOff(await As(f, "admin").GetAsync("/api/customers"));
            await AssertOff(await As(f, "cashier").PostAsync("/api/customers", Json(Guest())));
            SetTenant(f, 1, null, "yearly");
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").GetAsync("/api/customers")).StatusCode);
            await Join(As(f, "cashier"));
        }

        [Fact]
        public async Task SwitchedBackOn_TheGuestsAreStillThere()
        {
            using var f = Build();
            SetTenant(f, 1, OnlyLoyalty);
            await Join(As(f, "cashier"));
            SetTenant(f, 1, NoLoyalty);
            await AssertOff(await As(f, "admin").GetAsync("/api/customers"));
            SetTenant(f, 1, OnlyLoyalty);
            var list = await As(f, "admin").GetAsync("/api/customers");
            Assert.Equal(HttpStatusCode.OK, list.StatusCode);
            using var doc = JsonDocument.Parse(await list.Content.ReadAsStringAsync());
            Assert.Equal("Asha Patel", Assert.Single(doc.RootElement.EnumerateArray()).GetProperty("name").GetString());
        }
    }
}
