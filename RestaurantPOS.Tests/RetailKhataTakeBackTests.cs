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
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // KHFIX1 (owner, 24 Dec 2026): a khata payment typed wrong is taken back; both lines stay.
    public class RetailKhataTakeBackTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailKhataTakeBackTests(WebApplicationFactory<Program> factory)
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

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1", string outlet = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            client.DefaultRequestHeaders.Add("X-Test-Outlet", outlet);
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

        private static async Task<string> Refused(HttpResponseMessage response) =>
            (await Read(response, HttpStatusCode.BadRequest)).GetProperty("message").GetString()!;

        private static async Task<int> AddSoap(HttpClient owner)
        {
            var added = await Read(await owner.PostAsync("/api/retail/products",
                Json(new { name = "Lifebuoy Soap", gstRate = 5m, mrp = 40m, sellingPrice = 40m, unit = "pack" })), HttpStatusCode.Created);
            return added.GetProperty("id").GetInt32();
        }

        private static async Task<int> AddCustomer(HttpClient owner, string name, string? phone, decimal limit)
        {
            var added = await Read(await owner.PostAsync("/api/retail/khata/customers", Json(new { name, phone, creditLimit = limit })), HttpStatusCode.Created);
            return added.GetProperty("id").GetInt32();
        }

        // Five soaps: a bill of 200.
        private static object Bill(int soap, int? customerId, decimal cash, decimal upi, decimal khata) =>
            new { lines = new[] { new { productId = soap, quantity = 5m } }, cash, upi, khata, customerId };

        private static async Task<JsonElement> Detail(HttpClient owner, int customer) => await Read(await owner.GetAsync($"/api/retail/khata/customers/{customer}"));

        private static Task<HttpResponseMessage> TakeBack(HttpClient c, int id, string? reason) => c.PostAsync($"/api/retail/khata/payments/{id}/take-back", Json(new { reason }));

        private static async Task<decimal> Expected(HttpClient c) =>
            (await Read(await c.GetAsync("/api/retail/shifts/current"))).GetProperty("shift").GetProperty("expectedCash").GetDecimal();

        [Fact]
        public async Task A_wrong_payment_goes_back_on_the_khata_and_out_of_the_open_drawer()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var ramesh = await AddCustomer(owner, "Ramesh", null, 500m);
            await Read(await owner.PostAsync("/api/retail/shifts/open", Json(new { openingCash = 100m })));
            await Read(await owner.PostAsync("/api/retail/sales", Json(Bill(await AddSoap(owner), ramesh, 0m, 0m, 200m))));
            await Read(await owner.PostAsync($"/api/retail/khata/customers/{ramesh}/payments", Json(new { amount = 150m, mode = "cash" })));
            Assert.Equal(250m, await Expected(owner));
            var payment = (await Detail(owner, ramesh)).GetProperty("entries")[0].GetProperty("id").GetInt32();

            var after = await Read(await TakeBack(owner, payment, " 15, not 150 "));
            Assert.Equal(200m, after.GetProperty("balance").GetDecimal());
            Assert.Equal(100m, await Expected(owner));
            var entries = (await Detail(owner, ramesh)).GetProperty("entries");
            Assert.Equal(-150m, entries[0].GetProperty("amount").GetDecimal());
            Assert.Equal("Correction: 15, not 150", entries[0].GetProperty("note").GetString());
            Assert.Equal(payment, entries[0].GetProperty("correctsId").GetInt32());
            Assert.True(entries[1].GetProperty("corrected").GetBoolean());

            await Read(await owner.PostAsync($"/api/retail/khata/customers/{ramesh}/payments", Json(new { amount = 15m, mode = "cash" })));
            Assert.Equal(115m, await Expected(owner));

            // Negative: only once, and never the correction itself.
            Assert.Equal(HttpStatusCode.Conflict, (await TakeBack(owner, payment, "again")).StatusCode);
            Assert.Equal("This line is a correction already.", await Refused(await TakeBack(owner, entries[0].GetProperty("id").GetInt32(), "x")));
        }

        [Fact]
        public async Task A_closed_shift_keeps_its_figures()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var ramesh = await AddCustomer(owner, "Ramesh", null, 500m);
            await Read(await owner.PostAsync("/api/retail/shifts/open", Json(new { openingCash = 0m })));
            await Read(await owner.PostAsync("/api/retail/sales", Json(Bill(await AddSoap(owner), ramesh, 0m, 0m, 200m))));
            await Read(await owner.PostAsync($"/api/retail/khata/customers/{ramesh}/payments", Json(new { amount = 100m, mode = "cash" })));
            var z = await Read(await owner.PostAsync("/api/retail/shifts/current/close", Json(new { counts = new Dictionary<string, int> { ["100"] = 1 } })));
            await Read(await owner.PostAsync("/api/retail/shifts/open", Json(new { openingCash = 50m })));
            var payment = (await Detail(owner, ramesh)).GetProperty("entries")[0].GetProperty("id").GetInt32();
            Assert.Equal(200m, (await Read(await TakeBack(owner, payment, "other customer"))).GetProperty("balance").GetDecimal());
            Assert.Equal(50m, await Expected(owner));
            Assert.Equal(100m, (await Read(await owner.GetAsync($"/api/retail/shifts/{z.GetProperty("id").GetInt32()}/report"))).GetProperty("khataCashIn").GetDecimal());
        }

        [Fact]
        public async Task A_reason_a_payment_and_the_owner_or_manager_are_needed()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var ramesh = await AddCustomer(owner, "Ramesh", null, 500m);
            await Read(await owner.PostAsync("/api/retail/sales", Json(Bill(await AddSoap(owner), ramesh, 0m, 0m, 200m))));
            await Read(await owner.PostAsync($"/api/retail/khata/customers/{ramesh}/payments", Json(new { amount = 100m, mode = "upi" })));
            var entries = (await Detail(owner, ramesh)).GetProperty("entries");
            var payment = entries[0].GetProperty("id").GetInt32();
            Assert.Equal("Write why the payment is taken back.", await Refused(await TakeBack(owner, payment, " ")));
            Assert.Equal("Keep the reason to 80 letters.", await Refused(await TakeBack(owner, payment, new string('a', 81))));
            Assert.Equal(HttpStatusCode.NotFound, (await TakeBack(owner, entries[1].GetProperty("id").GetInt32(), "a bill")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await TakeBack(As(f, "cashier"), payment, "x")).StatusCode);
        }
    }
}
