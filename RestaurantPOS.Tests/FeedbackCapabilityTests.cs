using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Billing;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // C7e: without the feedback capability (own list C3 or plan C4) bills carry no feedback QR, the guest link answers 404,
    // and the owner's list, CSV and switch answer 403 with the C6 message. Stored ratings are kept.
    public class FeedbackCapabilityTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string FeedbackOff = "Feedback is not in your plan. Ask your provider to switch it on.";
        private const string WithFeedback = "[\"tables\",\"feedback\"]";
        private const string NoFeedback = "[\"tables\",\"tokens\"]";
        private readonly WebApplicationFactory<Program> _factory;

        public FeedbackCapabilityTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private record Setup(WebApplicationFactory<Program> Factory, int TableId, int TeaId);

        // The owner switch (FeedbackOnBill) is on in every setup; the test adds its own table and menu item (lesson C7c).
        private Setup Build(Dictionary<string, string?>? settings = null)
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
            var outlet = db.Outlets.Single(o => o.Id == 1);
            var outletSettings = outlet.GetSettings();
            outletSettings.FeedbackOnBill = true;
            outlet.Settings = outletSettings.ToJson();
            var drinks = new MenuCategory { Name = "Drinks", SortOrder = 1 };
            db.MenuCategories.Add(drinks);
            var table = new RestaurantTable { TableNumber = "F7", QRCodeString = "c7e-f7", SortOrder = 97 };
            db.RestaurantTables.Add(table);
            db.SaveChanges();
            var tea = new MenuItem { Name = "Tea", Price = 20m, Category = "Drinks", CategoryId = drinks.Id, TaxRate = 5m };
            db.MenuItems.Add(tea);
            db.SaveChanges();
            return new Setup(f, table.Id, tea.Id);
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

        private static int RatingCount(WebApplicationFactory<Program> f)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return db.Set<GuestFeedback>().IgnoreQueryFilters().Count();
        }

        private static bool FeedbackSwitchOn(WebApplicationFactory<Program> f)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return db.Outlets.IgnoreQueryFilters().AsNoTracking().Single(o => o.Id == 1).GetSettings().FeedbackOnBill;
        }

        private static string GuestToken(WebApplicationFactory<Program> f, int tenantId, int billId) =>
            GuestFeedbackEndpoints.TokenFor(f.Services.GetRequiredService<IDataProtectionProvider>(), tenantId, billId);

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static async Task<int> BillId(Setup s)
        {
            var cashier = As(s.Factory, "cashier");
            var placed = await Read(await cashier.PostAsync("/api/orders", Json(new
            {
                table = s.TableId, clientOrderId = Guid.NewGuid(), items = new[] { new { menuItemId = s.TeaId, quantity = 2 } }
            })));
            var bill = await cashier.PostAsync($"/api/orders/{placed.GetProperty("orderId").GetInt32()}/bill", Json(new { }));
            Assert.Equal(HttpStatusCode.Created, bill.StatusCode);
            using var doc = JsonDocument.Parse(await bill.Content.ReadAsStringAsync());
            return doc.RootElement.GetProperty("id").GetInt32();
        }

        private static async Task<bool> FeedbackReady(WebApplicationFactory<Program> f) =>
            (await Read(await As(f, "cashier").GetAsync("/api/print-settings"))).GetProperty("feedbackReady").GetBoolean();

        private static async Task AssertFeedbackOff(HttpResponseMessage response)
        {
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            Assert.Equal(FeedbackOff, doc.RootElement.GetProperty("message").GetString());
            Assert.Equal("feedback", doc.RootElement.GetProperty("capability").GetString());
        }

        private static async Task AssertRoleRefused(HttpResponseMessage response)
        {
            Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
            Assert.True(string.IsNullOrEmpty(await response.Content.ReadAsStringAsync()));
        }

        [Fact]
        public async Task FeatureOn_GuestRatesAndTheOwnerSeesIt()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, WithFeedback);
            var billId = await BillId(s);
            var cashier = As(f, "cashier");
            Assert.True(await FeedbackReady(f));
            var token = (await Read(await cashier.GetAsync($"/api/bills/{billId}/feedback-link"))).GetProperty("token").GetString()!;
            Assert.Equal(HttpStatusCode.OK, (await cashier.GetAsync($"/api/bills/{billId}/feedback-qr.svg?origin=https://pos.example.com")).StatusCode);
            var guest = f.CreateClient();
            Assert.Equal(HttpStatusCode.OK, (await guest.GetAsync($"/api/feedback/{Uri.EscapeDataString(token)}")).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await guest.PostAsync($"/api/feedback/{Uri.EscapeDataString(token)}", Json(new { rating = 5, comment = "Very good tea" }))).StatusCode);
            Assert.Equal(1, (await Read(await As(f, "manager").GetAsync("/api/admin/feedback"))).GetProperty("count").GetInt32());
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").GetAsync("/api/admin/feedback.csv")).StatusCode);
            Assert.True((await Read(await As(f, "admin").GetAsync("/api/admin/feedback-setting"))).GetProperty("enabled").GetBoolean());
        }

        [Fact]
        public async Task OldBusinessWithoutAList_KeepsFeedback()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, null);
            var billId = await BillId(s);
            Assert.True(await FeedbackReady(f));
            Assert.Equal(HttpStatusCode.OK, (await As(f, "cashier").GetAsync($"/api/bills/{billId}/feedback-link")).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").GetAsync("/api/admin/feedback")).StatusCode);
        }

        [Fact]
        public async Task FeatureOff_BillHasNoFeedbackQr_AndTheGuestLinkIsGone()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, NoFeedback);
            var billId = await BillId(s);
            var cashier = As(f, "cashier");
            Assert.False(await FeedbackReady(f));
            Assert.Equal(HttpStatusCode.NotFound, (await cashier.GetAsync($"/api/bills/{billId}/feedback-link")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await cashier.GetAsync($"/api/bills/{billId}/feedback-qr.svg?origin=https://pos.example.com")).StatusCode);
            var token = Uri.EscapeDataString(GuestToken(f, 1, billId));
            var guest = f.CreateClient();
            Assert.Equal(HttpStatusCode.NotFound, (await guest.GetAsync($"/api/feedback/{token}")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await guest.PostAsync($"/api/feedback/{token}", Json(new { rating = 1, comment = "Cold" }))).StatusCode);
            Assert.Equal(0, RatingCount(f));
        }

        [Fact]
        public async Task FeatureOff_OwnerPagesAnswerThePlanMessage_AndTheSwitchStays()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, NoFeedback);
            await AssertFeedbackOff(await As(f, "admin").GetAsync("/api/admin/feedback"));
            await AssertFeedbackOff(await As(f, "manager").GetAsync("/api/admin/feedback.csv"));
            await AssertFeedbackOff(await As(f, "admin").GetAsync("/api/admin/feedback-setting"));
            await AssertFeedbackOff(await As(f, "admin").PutAsync("/api/admin/feedback-setting", Json(new { enabled = false })));
            Assert.True(FeedbackSwitchOn(f));
        }

        [Fact]
        public async Task StoredRatings_AreKept_AndComeBackWhenSwitchedOn()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, WithFeedback);
            var billId = await BillId(s);
            var token = Uri.EscapeDataString(GuestToken(f, 1, billId));
            Assert.Equal(HttpStatusCode.OK, (await f.CreateClient().PostAsync($"/api/feedback/{token}", Json(new { rating = 4 }))).StatusCode);
            SetTenant(f, 1, NoFeedback);
            await AssertFeedbackOff(await As(f, "admin").GetAsync("/api/admin/feedback"));
            Assert.Equal(1, RatingCount(f));
            SetTenant(f, 1, WithFeedback);
            Assert.Equal(1, (await Read(await As(f, "admin").GetAsync("/api/admin/feedback"))).GetProperty("count").GetInt32());
        }

        [Fact]
        public async Task WrongRole_GetsThePlainRole403First()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, NoFeedback);
            var billId = await BillId(s);
            await AssertRoleRefused(await As(f, "cashier").GetAsync("/api/admin/feedback"));
            await AssertRoleRefused(await As(f, "manager").PutAsync("/api/admin/feedback-setting", Json(new { enabled = false })));
            await AssertRoleRefused(await As(f, "waiter").GetAsync($"/api/bills/{billId}/feedback-link"));
            Assert.True(FeedbackSwitchOn(f));
        }

        [Fact]
        public async Task AnotherBusiness_KeepsItsOwnFeature_AndCannotUseThisBusinessesBill()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, WithFeedback);
            var other = AddTenant(f, "Dairy two", NoFeedback);
            await AssertFeedbackOff(await As(f, "admin", other.ToString()).GetAsync("/api/admin/feedback"));
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin").GetAsync("/api/admin/feedback")).StatusCode);
            var billId = await BillId(s);
            // A token signed for the other business with this business's bill id finds no bill.
            var wrong = Uri.EscapeDataString(GuestToken(f, other, billId));
            Assert.Equal(HttpStatusCode.NotFound, (await f.CreateClient().GetAsync($"/api/feedback/{wrong}")).StatusCode);
        }

        [Fact]
        public async Task PlanWithoutFeedback_NoQrAndThePlanMessage()
        {
            var s = Build(new Dictionary<string, string?> { ["Plans:monthly:Capabilities"] = "tables,tokens" });
            using var f = s.Factory;
            SetTenant(f, 1, null, "monthly");
            var billId = await BillId(s);
            Assert.False(await FeedbackReady(f));
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "cashier").GetAsync($"/api/bills/{billId}/feedback-link")).StatusCode);
            await AssertFeedbackOff(await As(f, "admin").GetAsync("/api/admin/feedback"));
        }

        [Fact]
        public async Task FeatureOn_WrongRatingAndTooLongComment_StillRefused()
        {
            var s = Build();
            using var f = s.Factory;
            SetTenant(f, 1, WithFeedback);
            var billId = await BillId(s);
            var token = Uri.EscapeDataString(GuestToken(f, 1, billId));
            var guest = f.CreateClient();
            Assert.Equal(HttpStatusCode.BadRequest, (await guest.PostAsync($"/api/feedback/{token}", Json(new { rating = 0 }))).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await guest.PostAsync($"/api/feedback/{token}", Json(new { rating = 3, comment = new string('a', 501) }))).StatusCode);
            Assert.Equal(0, RatingCount(f));
        }
    }
}
