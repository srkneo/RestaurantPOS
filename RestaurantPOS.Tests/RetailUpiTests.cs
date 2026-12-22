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
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // P6-03a (Mahesh, 15 Dec 2026): the customer screen at the grocery counter shows a UPI QR for the amount paid by UPI,
    // using the UPI ID the owner saved under Billing settings.
    public class RetailUpiTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailUpiTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private WebApplicationFactory<Program> Build()
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
            }));
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string user, string? name = null, string outlet = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", "1");
            client.DefaultRequestHeaders.Add("X-Test-Outlet", outlet);
            client.DefaultRequestHeaders.Add("X-Test-User", user);
            if (name != null) client.DefaultRequestHeaders.Add("X-Test-Name", name);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response, HttpStatusCode expected = HttpStatusCode.OK)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.StatusCode == expected, $"expected {(int)expected}, got {(int)response.StatusCode}: {body}");
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.Clone();
        }

        private static async Task<string> Message(HttpResponseMessage response, HttpStatusCode expected) =>
            (await Read(response, expected)).GetProperty("message").GetString()!;

        private static Task<HttpResponseMessage> SaveUpi(HttpClient owner, string? upiId, string? upiName = null) =>
            owner.PutAsync("/api/admin/billing-settings", Json(new { taxMode = "None", pricesIncludeTax = false, billPrefix = "INV", upiId, upiName }));

        [Fact]
        public void The_upi_link_carries_the_payee_amount_and_note()
        {
            Assert.Equal("upi://pay?pa=shop@okaxis&pn=Shree%20Kirana&am=120.50&cu=INR&tn=Bill%20%26%20thanks",
                RetailStoreEndpoints.UpiLink(" shop@okaxis ", "Shree Kirana", 120.5m, "Bill & thanks"));
            Assert.Null(RetailStoreEndpoints.CheckUpiAmount(0.01m));
            Assert.Null(RetailStoreEndpoints.CheckUpiAmount(1_000_000m));
            // Negative: nothing, 0, below 0, too much or more than 2 decimals.
            Assert.Equal("Send the amount to pay by UPI (more than ₹0, at most ₹10,00,000).", RetailStoreEndpoints.CheckUpiAmount(null));
            Assert.NotNull(RetailStoreEndpoints.CheckUpiAmount(0m));
            Assert.NotNull(RetailStoreEndpoints.CheckUpiAmount(-5m));
            Assert.NotNull(RetailStoreEndpoints.CheckUpiAmount(1_000_000.01m));
            Assert.Equal("Use at most 2 decimals in the amount.", RetailStoreEndpoints.CheckUpiAmount(10.555m));
        }

        [Fact]
        public async Task The_store_says_when_upi_is_ready_and_the_counter_gets_a_qr()
        {
            using var f = Build();
            var owner = As(f, "admin", "owner-1", "Owner");
            var cashier = As(f, "cashier", "cashier-1", "Asha");

            // No UPI ID yet: the store says so and the QR is refused with the place to add it (negative).
            Assert.False((await Read(await cashier.GetAsync("/api/retail/store"))).GetProperty("upiReady").GetBoolean());
            Assert.Equal("Add your UPI ID under Billing settings first.", await Message(await cashier.GetAsync("/api/retail/store/upi-qr.svg?amount=120.50"), HttpStatusCode.NotFound));

            await Read(await SaveUpi(owner, "shreekirana@okaxis", "Shree Kirana"));
            Assert.True((await Read(await cashier.GetAsync("/api/retail/store"))).GetProperty("upiReady").GetBoolean());
            var qr = await cashier.GetAsync("/api/retail/store/upi-qr.svg?amount=120.50");
            Assert.Equal(HttpStatusCode.OK, qr.StatusCode);
            Assert.Equal("image/svg+xml", qr.Content.Headers.ContentType?.MediaType);
            Assert.Contains("<svg", await qr.Content.ReadAsStringAsync());
            // A manager at the counter gets it too.
            Assert.Equal(HttpStatusCode.OK, (await As(f, "manager", "manager-1", "Meena").GetAsync("/api/retail/store/upi-qr.svg?amount=5")).StatusCode);
        }

        [Fact]
        public async Task A_bad_amount_or_a_user_outside_the_counter_is_refused()
        {
            using var f = Build();
            var owner = As(f, "admin", "owner-1", "Owner");
            await Read(await SaveUpi(owner, "shreekirana@okaxis"));
            var cashier = As(f, "cashier", "cashier-1", "Asha");
            Assert.Equal("Send the amount to pay by UPI (more than ₹0, at most ₹10,00,000).", await Message(await cashier.GetAsync("/api/retail/store/upi-qr.svg"), HttpStatusCode.BadRequest));
            Assert.Equal("Send the amount to pay by UPI (more than ₹0, at most ₹10,00,000).", await Message(await cashier.GetAsync("/api/retail/store/upi-qr.svg?amount=0"), HttpStatusCode.BadRequest));
            Assert.Equal("Use at most 2 decimals in the amount.", await Message(await cashier.GetAsync("/api/retail/store/upi-qr.svg?amount=1.005"), HttpStatusCode.BadRequest));
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "kitchen", "kitchen-1", "Cook").GetAsync("/api/retail/store/upi-qr.svg?amount=10")).StatusCode);
            // The UPI ID is cleared again: the QR goes away.
            await Read(await SaveUpi(owner, null));
            Assert.Equal(HttpStatusCode.NotFound, (await cashier.GetAsync("/api/retail/store/upi-qr.svg?amount=10")).StatusCode);
        }
    }
}
