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
    public class TokenCallTests : IClassFixture<WebApplicationFactory<Program>>
    {
        public TokenCallTests(WebApplicationFactory<Program> factory) => _factory = factory;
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

        private static (int TenantId, int OutletId) SeedBusiness(WebApplicationFactory<Program> f, string outletType)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = new Tenant
            {
                Name = $"TokenCall {outletType} {Guid.NewGuid():N}"[..32],
                IsActive = true,
                OutletType = outletType,
                Capabilities = TenantCapabilities.ForType(outletType),
            };
            db.Tenants.Add(tenant);
            db.SaveChanges();

            var json = OutletTypes.ApplyPreset(outletType, OutletSettings.Parse("{}")).ToJson();
            var outlet = new Outlet { TenantId = tenant.Id, Name = "Main", Settings = json };
            db.Outlets.Add(outlet);
            db.SaveChanges();
            return (tenant.Id, outlet.Id);
        }

        private static async Task<int> CreateOrder(WebApplicationFactory<Program> f, int tenantId, int outletId, bool markReady)
        {
            int itemId;
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.CurrentTenantId = tenantId;
                db.CurrentOutletId = outletId;
                var cat = new MenuCategory { Name = "Cat " + Guid.NewGuid().ToString("N")[..6], SortOrder = 1, IsActive = true };
                db.MenuCategories.Add(cat);
                await db.SaveChangesAsync();
                var item = new MenuItem { Name = "Vada Pav", Price = 25m, Category = cat.Name, CategoryId = cat.Id, IsVeg = true, IsAvailable = true, TaxRate = 5m };
                db.MenuItems.Add(item);
                await db.SaveChangesAsync();
                itemId = item.Id;
            }

            var cashier = As(f, "cashier", tenantId.ToString(), outletId.ToString());
            var placed = await Read(await cashier.PostAsync("/api/orders", Json(new
            {
                orderType = "Takeaway",
                customerName = "Guest",
                items = new[] { new { menuItemId = itemId, quantity = 1 } }
            })));
            var orderId = placed.GetProperty("orderId").GetInt32();
            if (markReady)
            {
                var kitchen = As(f, "kitchen", tenantId.ToString(), outletId.ToString());
                var readyRes = await kitchen.PutAsync($"/api/orders/{orderId}/status", Json(new { status = "Ready" }));
                Assert.Equal(HttpStatusCode.OK, readyRes.StatusCode);
            }
            return orderId;
        }

        private static object SettingsPayload(string? tokenSound = null, string? tokenVoiceLanguage = null) => new
        {
            timeZone = "Asia/Kolkata", businessDayStartHour = 4, dineInEnabled = false, takeawayEnabled = true, defaultOrderType = "Takeaway",
            takeawayNeedsName = false, maxItemQuantity = 50, firstToken = 1, kitchenScreenEnabled = true, simpleCounter = false,
            tokenSound, tokenVoiceLanguage
        };

        [Fact]
        public async Task KitchenAndCashier_CanCallReadyOrder_SetsCalledAt_AndReturnsItInOrders()
        {
            using var f = Build();
            var (tId, oId) = SeedBusiness(f, OutletTypes.TakeawayCounter);
            var orderId = await CreateOrder(f, tId, oId, markReady: true);

            var beforeList = await Read(await As(f, "kitchen", tId.ToString(), oId.ToString()).GetAsync("/api/orders"));
            Assert.Equal(JsonValueKind.Null, beforeList[0].GetProperty("calledAt").ValueKind);

            var kitchenCall = await As(f, "kitchen", tId.ToString(), oId.ToString()).PostAsync($"/api/tokens/{orderId}/call", Json(new { }));
            Assert.Equal(HttpStatusCode.OK, kitchenCall.StatusCode);
            var body = await Read(kitchenCall);
            Assert.Equal(orderId, body.GetProperty("orderId").GetInt32());
            Assert.NotEqual(JsonValueKind.Null, body.GetProperty("calledAt").ValueKind);

            // Reset CalledAt older than 10s so cashier can also call again.
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var row = await db.KitchenOrders.IgnoreQueryFilters().SingleAsync(o => o.Id == orderId);
                row.CalledAt = DateTime.UtcNow.AddSeconds(-15);
                await db.SaveChangesAsync();
            }

            var cashierCall = await As(f, "cashier", tId.ToString(), oId.ToString()).PostAsync($"/api/tokens/{orderId}/call", Json(new { }));
            Assert.Equal(HttpStatusCode.OK, cashierCall.StatusCode);

            var afterList = await Read(await As(f, "cashier", tId.ToString(), oId.ToString()).GetAsync("/api/orders"));
            Assert.NotEqual(JsonValueKind.Null, afterList[0].GetProperty("calledAt").ValueKind);
        }

        [Fact]
        public async Task CallNonReadyOrder_Returns409NotReady()
        {
            using var f = Build();
            var (tId, oId) = SeedBusiness(f, OutletTypes.TakeawayCounter);
            var orderId = await CreateOrder(f, tId, oId, markReady: false);

            var res = await As(f, "kitchen", tId.ToString(), oId.ToString()).PostAsync($"/api/tokens/{orderId}/call", Json(new { }));
            Assert.Equal(HttpStatusCode.Conflict, res.StatusCode);
            var body = await Read(res);
            Assert.Equal("not-ready", body.GetProperty("code").GetString());
            Assert.Equal("Only a ready token can be called.", body.GetProperty("message").GetString());
        }

        [Fact]
        public async Task CallTwiceWithin10Seconds_Returns429CallTooSoon()
        {
            using var f = Build();
            var (tId, oId) = SeedBusiness(f, OutletTypes.TakeawayCounter);
            var orderId = await CreateOrder(f, tId, oId, markReady: true);

            var kitchen = As(f, "kitchen", tId.ToString(), oId.ToString());
            Assert.Equal(HttpStatusCode.OK, (await kitchen.PostAsync($"/api/tokens/{orderId}/call", Json(new { }))).StatusCode);

            var second = await kitchen.PostAsync($"/api/tokens/{orderId}/call", Json(new { }));
            Assert.Equal(HttpStatusCode.TooManyRequests, second.StatusCode);
            var body = await Read(second);
            Assert.Equal("call-too-soon", body.GetProperty("code").GetString());
        }

        [Fact]
        public async Task AnotherBusinessAndWaiterAndWithoutTokens_AreRefused()
        {
            using var f = Build();
            var (tA, oA) = SeedBusiness(f, OutletTypes.TakeawayCounter);
            var (tB, oB) = SeedBusiness(f, OutletTypes.TakeawayCounter);
            var (tDairy, oDairy) = SeedBusiness(f, OutletTypes.Dairy);

            var orderB = await CreateOrder(f, tB, oB, markReady: true);

            // Another business cannot call business B's ready token
            var crossRes = await As(f, "admin", tA.ToString(), oA.ToString()).PostAsync($"/api/tokens/{orderB}/call", Json(new { }));
            Assert.Equal(HttpStatusCode.NotFound, crossRes.StatusCode);

            // Waiter cannot call
            var waiterRes = await As(f, "waiter", tB.ToString(), oB.ToString()).PostAsync($"/api/tokens/{orderB}/call", Json(new { }));
            Assert.Equal(HttpStatusCode.Forbidden, waiterRes.StatusCode);

            // Business without Tokens capability gets C6 403
            var noCapRes = await As(f, "admin", tDairy.ToString(), oDairy.ToString()).PostAsync($"/api/tokens/{orderB}/call", Json(new { }));
            Assert.Equal(HttpStatusCode.Forbidden, noCapRes.StatusCode);
            var body = await Read(noCapRes);
            Assert.Equal(Capabilities.Tokens, body.GetProperty("capability").GetString());
            Assert.Equal(CapabilityFilter.Message(Capabilities.Tokens), body.GetProperty("message").GetString());
        }

        [Fact]
        public async Task TokenSoundSettings_DefaultsSaveAndValidation()
        {
            using var f = Build();
            var (t1, o1) = SeedBusiness(f, OutletTypes.TakeawayCounter);
            var (t2, o2) = SeedBusiness(f, OutletTypes.TakeawayCounter);

            var initial = await Read(await As(f, "admin", t1.ToString(), o1.ToString()).GetAsync("/api/admin/settings"));
            Assert.Equal("voice", initial.GetProperty("tokenSound").GetString());
            Assert.Equal("en", initial.GetProperty("tokenVoiceLanguage").GetString());

            var storeInitial = await Read(await As(f, "cashier", t1.ToString(), o1.ToString()).GetAsync("/api/store/settings"));
            Assert.Equal("voice", storeInitial.GetProperty("tokenSound").GetString());
            Assert.Equal("en", storeInitial.GetProperty("tokenVoiceLanguage").GetString());

            var badSound = await As(f, "admin", t1.ToString(), o1.ToString()).PutAsync("/api/admin/settings", Json(SettingsPayload("loud", "en")));
            Assert.Equal(HttpStatusCode.BadRequest, badSound.StatusCode);

            var badLang = await As(f, "admin", t1.ToString(), o1.ToString()).PutAsync("/api/admin/settings", Json(SettingsPayload("voice", "fr")));
            Assert.Equal(HttpStatusCode.BadRequest, badLang.StatusCode);

            var saved = await As(f, "admin", t1.ToString(), o1.ToString()).PutAsync("/api/admin/settings", Json(SettingsPayload("chime", "hi")));
            Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
            var body = await Read(saved);
            Assert.Equal("chime", body.GetProperty("tokenSound").GetString());
            Assert.Equal("hi", body.GetProperty("tokenVoiceLanguage").GetString());

            // Other business untouched
            var other = await Read(await As(f, "admin", t2.ToString(), o2.ToString()).GetAsync("/api/store/settings"));
            Assert.Equal("voice", other.GetProperty("tokenSound").GetString());
            Assert.Equal("en", other.GetProperty("tokenVoiceLanguage").GetString());
        }
    }
}
