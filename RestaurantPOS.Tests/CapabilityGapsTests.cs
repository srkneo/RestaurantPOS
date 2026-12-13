using System;
using System.Collections.Generic;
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
    // QA2b: combos, shifts, credit notes and expenses are refused (403 with the capability message) when the business does not have them.
    public class CapabilityGapsTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public CapabilityGapsTests(WebApplicationFactory<Program> factory) => _factory = factory;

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

        private static void SetTenant(WebApplicationFactory<Program> f, string? capabilities)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = db.Tenants.IgnoreQueryFilters().Single(t => t.Id == 1);
            tenant.Capabilities = capabilities;
            db.SaveChanges();
        }

        private static string Without(string key)
        {
            var keys = new List<string>();
            foreach (var k in Capabilities.Keys) if (k != key) keys.Add(k);
            return TenantCapabilities.ToJson(keys);
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role)
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", "1");
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task AssertRefused(HttpResponseMessage res, string key)
        {
            var body = await res.Content.ReadAsStringAsync();
            Assert.True(res.StatusCode == HttpStatusCode.Forbidden, $"expected 403 for {key}, got {(int)res.StatusCode}: {body}");
            using var doc = JsonDocument.Parse(body);
            Assert.Equal(key, doc.RootElement.GetProperty("capability").GetString());
            Assert.Equal(CapabilityFilter.Message(key), doc.RootElement.GetProperty("message").GetString());
        }

        private static async Task<bool> RefusedFor(HttpResponseMessage res, string key)
        {
            if (res.StatusCode != HttpStatusCode.Forbidden) return false;
            var body = await res.Content.ReadAsStringAsync();
            if (string.IsNullOrWhiteSpace(body)) return false;
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.TryGetProperty("capability", out var cap) && cap.GetString() == key;
        }

        [Fact]
        public async Task TeaStall_ComboEndpointsAreRefused()
        {
            using var f = Build();
            SetTenant(f, TenantCapabilities.ForType(OutletTypes.TeaStall));
            var admin = As(f, "admin");
            await AssertRefused(await admin.GetAsync("/api/admin/menu/items/1/combo"), Capabilities.Combos);
            await AssertRefused(await admin.PutAsync("/api/admin/menu/items/1/combo", Json(new { parts = Array.Empty<object>() })), Capabilities.Combos);
            Assert.Equal("Combos is not in your plan. Ask your provider to switch it on.", CapabilityFilter.Message(Capabilities.Combos));
        }

        [Fact]
        public async Task PanShop_CreditNoteEndpointsAreRefused()
        {
            using var f = Build();
            SetTenant(f, TenantCapabilities.ForType(OutletTypes.PanShop));
            var manager = As(f, "manager");
            await AssertRefused(await manager.PostAsync("/api/bills/1/credit-note", Json(new { reason = "Returned", refundMethod = "Cash", version = 1 })), Capabilities.CreditNotes);
            await AssertRefused(await manager.GetAsync("/api/credit-notes"), Capabilities.CreditNotes);
            await AssertRefused(await As(f, "cashier").GetAsync("/api/credit-notes/1"), Capabilities.CreditNotes);
            Assert.Equal("Credit notes is not in your plan. Ask your provider to switch it on.", CapabilityFilter.Message(Capabilities.CreditNotes));
        }

        [Fact]
        public async Task NoShifts_ShiftEndpointsAreRefused()
        {
            using var f = Build();
            SetTenant(f, Without(Capabilities.Shifts));
            var cashier = As(f, "cashier");
            await AssertRefused(await cashier.GetAsync("/api/shifts/current"), Capabilities.Shifts);
            await AssertRefused(await cashier.PostAsync("/api/shifts/open", Json(new { openingCash = 500m })), Capabilities.Shifts);
            await AssertRefused(await As(f, "manager").GetAsync("/api/shifts"), Capabilities.Shifts);
        }

        [Fact]
        public async Task NoShifts_DayReportStillWorks()
        {
            using var f = Build();
            SetTenant(f, Without(Capabilities.Shifts));
            var res = await As(f, "manager").GetAsync("/api/reports/day");
            Assert.False(await RefusedFor(res, Capabilities.Shifts), await res.Content.ReadAsStringAsync());
        }

        [Fact]
        public async Task NoExpenses_ExpenseEndpointsAreRefused()
        {
            using var f = Build();
            SetTenant(f, Without(Capabilities.Expenses));
            var cashier = As(f, "cashier");
            await AssertRefused(await cashier.GetAsync("/api/expenses"), Capabilities.Expenses);
            await AssertRefused(await cashier.PostAsync("/api/expenses", Json(new { category = "Milk", amount = 120m, paidFrom = "Till" })), Capabilities.Expenses);
        }

        [Fact]
        public async Task TeaStall_KeepsShiftsAndExpenses()
        {
            using var f = Build();
            SetTenant(f, TenantCapabilities.ForType(OutletTypes.TeaStall));
            var cashier = As(f, "cashier");
            Assert.Equal(HttpStatusCode.OK, (await cashier.GetAsync("/api/shifts/current")).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await cashier.GetAsync("/api/expenses")).StatusCode);
        }

        [Fact]
        public async Task BusinessWithoutList_KeepsEverything()
        {
            using var f = Build();
            SetTenant(f, null);
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "admin").GetAsync("/api/admin/menu/items/999999/combo")).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await As(f, "manager").GetAsync("/api/credit-notes")).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await As(f, "cashier").GetAsync("/api/shifts/current")).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await As(f, "cashier").GetAsync("/api/expenses")).StatusCode);
        }

        [Fact]
        public async Task WrongRole_GetsTheRoleRefusalNotTheCapabilityOne()
        {
            using var f = Build();
            SetTenant(f, TenantCapabilities.ForType(OutletTypes.TeaStall));
            var res = await As(f, "kitchen").GetAsync("/api/admin/menu/items/1/combo");
            Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
            Assert.False(await RefusedFor(res, Capabilities.Combos));
        }

        [Fact]
        public async Task PlatformIsNotLimited()
        {
            using var f = Build();
            SetTenant(f, TenantCapabilities.ForType(OutletTypes.TeaStall));
            var platform = f.CreateClient();
            platform.DefaultRequestHeaders.Add("X-Test-Role", "platform");
            platform.DefaultRequestHeaders.Add("X-Test-Tenant", "1");
            var res = await platform.GetAsync("/api/credit-notes");
            Assert.False(await RefusedFor(res, Capabilities.CreditNotes));
        }
    }
}
