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
    // PAYFIX1 (owner, 24 Dec 2026): a grocery bill of today saved as cash was paid by UPI, or the other way round.
    public class RetailPaymentFixTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailPaymentFixTests(WebApplicationFactory<Program> factory)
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

        private const string GoodPassword = "Staff#2026x";

        private static async Task<string> AddManager(WebApplicationFactory<Program> f, string email, string name, string? pin)
        {
            var owner = As(f, "admin", "owner-1", "Owner");
            var id = (await Read(await owner.PostAsync("/api/staff", Json(new { email, displayName = name, role = "manager", password = GoodPassword, isDevice = false })),
                HttpStatusCode.Created)).GetProperty("id").GetString()!;
            if (pin != null) Assert.Equal(HttpStatusCode.NoContent, (await owner.PutAsync($"/api/staff/{id}/pin", Json(new { pin }))).StatusCode);
            return id;
        }

        private static async Task<int> AddProduct(HttpClient owner, string name, decimal price) =>
            (await Read(await owner.PostAsync("/api/retail/products",
                Json(new { name, gstRate = 5m, mrp = price, sellingPrice = price, unit = "pack" })), HttpStatusCode.Created)).GetProperty("id").GetInt32();

        private static object Lines(int productId, decimal quantity) => new[] { new { productId, quantity } };

        private static async Task<HttpResponseMessage> Fix(HttpClient c, int id, string? to, string? pin = null)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, $"/api/retail/sales/{id}/payment") { Content = Json(new { to }) };
            if (pin != null) request.Headers.Add("X-Manager-Pin", pin);
            return await c.SendAsync(request);
        }

        private static async Task<int> Sell(HttpClient c, int product, object money) =>
            (await Read(await c.PostAsync("/api/retail/sales", Json(money is (decimal cash, decimal upi) ? new { lines = Lines(product, 1), cash, upi } : money)))).GetProperty("id").GetInt32();

        private static decimal Money(JsonElement e, string name) => e.GetProperty(name).GetDecimal();

        [Fact]
        public async Task Cash_becomes_upi_and_back_and_the_drawer_follows()
        {
            using var f = Build();
            var owner = As(f, "admin", "owner-1", "Owner");
            var cashier = As(f, "cashier", "cashier-1", "Asha");
            await AddManager(f, "meena@test.local", "Meena", "4321");
            var atta = await AddProduct(owner, "Atta 5 kg", 289m);
            await Read(await cashier.PostAsync("/api/retail/shifts/open", Json(new { openingCash = 100m })));
            var id = await Sell(cashier, atta, (500m, 0m));

            Assert.Equal(HttpStatusCode.Forbidden, (await Fix(cashier, id, "upi")).StatusCode);
            var bill = await Read(await Fix(cashier, id, "upi", "4321"));
            Assert.Equal(0m, Money(bill, "cash"));
            Assert.Equal(289m, Money(bill, "upi"));
            Assert.Equal(0m, Money(bill, "change"));
            var shift = (await Read(await cashier.GetAsync("/api/retail/shifts/current"))).GetProperty("shift");
            Assert.Equal(100m, Money(shift, "expectedCash"));
            Assert.Equal(289m, Money(shift, "upiSales"));

            Assert.Equal("No cash was taken for this bill.", await Message(await Fix(owner, id, "upi"), HttpStatusCode.BadRequest));
            Assert.Equal(289m, Money(await Read(await Fix(owner, id, "cash")), "cash"));
            using var scope = f.Services.CreateScope();
            Assert.Contains(scope.ServiceProvider.GetRequiredService<AppDbContext>().AuditLogs.IgnoreQueryFilters().ToList(),
                a => a.Details!.Contains("Payment of 289.00 changed from Cash to UPI, allowed by Meena"));
            Assert.Equal(new[] { ("retail-sale", id, 289m, true), ("retail-sale", id, 289m, false) },
                scope.ServiceProvider.GetRequiredService<AppDbContext>().PaymentChanges.IgnoreQueryFilters().OrderBy(c => c.Id).ToList()
                    .Select(c => (c.Kind, c.DocumentId, c.Amount, c.ToUpi)));
        }

        [Fact]
        public async Task A_split_bill_moves_only_the_named_part()
        {
            using var f = Build();
            var owner = As(f, "admin", "owner-1", "Owner");
            var id = await Sell(owner, await AddProduct(owner, "Atta 5 kg", 289m), (100m, 189m));
            var bill = await Read(await Fix(owner, id, "cash"));
            Assert.Equal(289m, Money(bill, "cash"));
            Assert.Equal(0m, Money(bill, "upi"));
        }

        [Fact]
        public async Task A_counted_drawer_a_returned_item_another_day_and_wrong_input_are_refused()
        {
            using var f = Build();
            var owner = As(f, "admin", "owner-1", "Owner");
            var atta = await AddProduct(owner, "Atta 5 kg", 289m);
            await Read(await owner.PostAsync("/api/retail/shifts/open", Json(new { openingCash = 0m })));
            var id = await Sell(owner, atta, (289m, 0m));
            Assert.Equal("Choose Cash or UPI.", await Message(await Fix(owner, id, "card"), HttpStatusCode.BadRequest));
            Assert.Equal("This bill was not found.", await Message(await Fix(owner, 9999, "upi"), HttpStatusCode.NotFound));
            Assert.Equal(HttpStatusCode.Forbidden, (await Fix(As(f, "waiter", "w-1"), id, "upi")).StatusCode);
            Assert.Equal("This bill was not found.", await Message(await Fix(As(f, "admin", "owner-1", "Owner", outlet: "2"), id, "upi"), HttpStatusCode.NotFound));
            await Read(await owner.PostAsync("/api/retail/shifts/current/close", Json(new { counts = new Dictionary<string, int> { ["1"] = 289 } })));
            Assert.Equal("The shift of this bill is closed and its drawer was counted.", await Message(await Fix(owner, id, "upi"), HttpStatusCode.BadRequest));

            var second = await Sell(owner, atta, (289m, 0m));
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.RetailSales.IgnoreQueryFilters().Single(x => x.Id == second).PaidAt = DateTime.UtcNow.AddDays(-1);
                db.SaveChanges();
            }
            Assert.Equal("Only a bill of today can be changed.", await Message(await Fix(owner, second, "upi"), HttpStatusCode.BadRequest));
        }
    }
}
