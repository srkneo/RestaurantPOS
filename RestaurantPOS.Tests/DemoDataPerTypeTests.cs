using System;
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
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // C11: the platform Demo data button fills a menu and three orders that fit the business's outlet type.
    public class DemoDataPerTypeTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public DemoDataPerTypeTests(WebApplicationFactory<Program> factory) => _factory = factory;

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

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant, string outlet = "1")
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

        private static async Task<(int Tenant, int Outlet)> Create(WebApplicationFactory<Program> f, string type)
        {
            var created = await As(f, "platform", "0").PostAsync("/api/platform/tenants", Json(new
            {
                restaurantName = $"Demo {type}", outletName = "Main", ownerName = "Demo Owner", ownerEmail = $"demo.{type}@test.local", ownerPassword = "Owner#2026x", outletType = type
            }));
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            var tenantId = (await Read(created)).GetProperty("id").GetInt32();
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return (tenantId, db.Outlets.IgnoreQueryFilters().Where(o => o.TenantId == tenantId).Select(o => o.Id).First());
        }

        [Theory]
        [InlineData("restaurant")]
        [InlineData("cafe")]
        [InlineData("takeaway-counter")]
        [InlineData("cloud-kitchen")]
        [InlineData("bakery")]
        [InlineData("dairy")]
        [InlineData("sweet-shop")]
        [InlineData("ice-cream-parlour")]
        [InlineData("juice-bar")]
        [InlineData("tea-stall")]
        [InlineData("pan-shop")]
        [InlineData("food-truck")]
        [InlineData("fruit-veg-shop")]
        [InlineData("meat-fish-shop")]
        public async Task DemoData_FitsTheOutletType(string type)
        {
            using var f = Build();
            var (tenantId, outletId) = await Create(f, type);
            var filled = await As(f, "platform", "0").PostAsync($"/api/platform/tenants/{tenantId}/demo", Json(new { }));
            Assert.True(filled.IsSuccessStatusCode, await filled.Content.ReadAsStringAsync());
            var body = await Read(filled);
            Assert.Equal(DemoMenus.For(type).Count, body.GetProperty("items").GetInt32());
            Assert.Equal(3, body.GetProperty("orders").GetInt32());

            var manager = As(f, "manager", tenantId.ToString(), outletId.ToString());
            var menu = await manager.GetStringAsync("/api/menuitems");
            Assert.Contains(DemoMenus.For(type)[0].Name, menu);
            var report = await Read(await manager.GetAsync("/api/reports/sales"));
            Assert.Equal(3, report.GetProperty("billCount").GetInt32());
        }

        [Fact]
        public async Task Dairy_SellsByLitreAndKg_AndTheBillUsesTheMeasure()
        {
            using var f = Build();
            var (tenantId, outletId) = await Create(f, "dairy");
            Assert.True((await As(f, "platform", "0").PostAsync($"/api/platform/tenants/{tenantId}/demo", Json(new { }))).IsSuccessStatusCode);
            var menu = await As(f, "manager", tenantId.ToString(), outletId.ToString()).GetStringAsync("/api/menuitems");
            Assert.Contains("\"sellUnit\":\"litre\"", menu);
            Assert.Contains("\"sellUnit\":\"kg\"", menu);
            Assert.Contains("Paneer", menu);
            Assert.DoesNotContain("Gujarati Thali", menu);
        }

        [Fact]
        public async Task Bakery_FillsOnlyOnce_AndOnlyThePlatformMayFill()
        {
            using var f = Build();
            var (tenantId, outletId) = await Create(f, "bakery");
            var platform = As(f, "platform", "0");
            Assert.True((await platform.PostAsync($"/api/platform/tenants/{tenantId}/demo", Json(new { }))).IsSuccessStatusCode);
            Assert.Equal(HttpStatusCode.Conflict, (await platform.PostAsync($"/api/platform/tenants/{tenantId}/demo", Json(new { }))).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "admin", tenantId.ToString(), outletId.ToString())
                .PostAsync($"/api/platform/tenants/{tenantId}/demo", Json(new { }))).StatusCode);
        }
    }
}
