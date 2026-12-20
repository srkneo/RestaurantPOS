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
    // RTL08b: khata. Only customers the owner adds can buy on khata, within their credit limit; payments and returns take
    // money off; cashiers can use khata at the counter but can't add customers or change limits.
    public class RetailKhataTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailKhataTests(WebApplicationFactory<Program> factory)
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

        private static async Task<decimal> Balance(HttpClient client, int customerId) =>
            (await Read(await client.GetAsync("/api/retail/khata/customers"))).EnumerateArray()
                .Single(c => c.GetProperty("id").GetInt32() == customerId).GetProperty("balance").GetDecimal();

        [Fact]
        public async Task A_bill_goes_on_khata_within_the_limit_and_payments_take_it_off()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var cashier = As(f, "cashier");
            var soap = await AddSoap(owner);
            var ramesh = await AddCustomer(owner, " Ramesh Patel ", "+91 98250 12345", 300m);

            var listed = (await Read(await cashier.GetAsync("/api/retail/khata/customers?q=9825"))).EnumerateArray().Single();
            Assert.Equal("Ramesh Patel", listed.GetProperty("name").GetString());
            Assert.Equal("9825012345", listed.GetProperty("phone").GetString());
            Assert.Equal(300m, listed.GetProperty("available").GetDecimal());

            var first = await Read(await cashier.PostAsync("/api/retail/sales", Json(Bill(soap, ramesh, 50m, 0m, 150m))));
            Assert.Equal(150m, first.GetProperty("khata").GetDecimal());
            Assert.Equal(ramesh, first.GetProperty("customerId").GetInt32());
            Assert.Equal(0m, first.GetProperty("change").GetDecimal());
            Assert.Equal(150m, await Balance(cashier, ramesh));

            // 200 more would pass the limit of 300 (negative).
            Assert.Equal("Ramesh Patel can take ₹150.00 more on khata. Take the rest in cash or UPI.",
                await Refused(await cashier.PostAsync("/api/retail/sales", Json(Bill(soap, ramesh, 0m, 0m, 200m)))));
            await Read(await cashier.PostAsync("/api/retail/sales", Json(Bill(soap, ramesh, 0m, 50m, 150m))));
            Assert.Equal(300m, await Balance(cashier, ramesh));

            var paid = await Read(await cashier.PostAsync($"/api/retail/khata/customers/{ramesh}/payments", Json(new { amount = 100m, mode = "cash", note = "Part" })));
            Assert.Equal(200m, paid.GetProperty("balance").GetDecimal());
            Assert.Equal(100m, paid.GetProperty("available").GetDecimal());
            Assert.Equal("Ramesh Patel owes ₹200.00. Take at most that.",
                await Refused(await cashier.PostAsync($"/api/retail/khata/customers/{ramesh}/payments", Json(new { amount = 250m, mode = "upi" }))));
            Assert.Equal("Choose how the money came: cash or UPI.",
                await Refused(await cashier.PostAsync($"/api/retail/khata/customers/{ramesh}/payments", Json(new { amount = 50m, mode = "card" }))));
            await Read(await cashier.PostAsync($"/api/retail/khata/customers/{ramesh}/payments", Json(new { amount = 200m, mode = "UPI" })));

            var detail = await Read(await owner.GetAsync($"/api/retail/khata/customers/{ramesh}"));
            Assert.Equal(0m, detail.GetProperty("customer").GetProperty("balance").GetDecimal());
            var entries = detail.GetProperty("entries");
            Assert.Equal(4, entries.GetArrayLength());
            Assert.Equal("payment", entries[0].GetProperty("kind").GetString());
            Assert.Equal("upi", entries[0].GetProperty("mode").GetString());
            Assert.Equal("bill", entries[3].GetProperty("kind").GetString());
            Assert.Equal(first.GetProperty("number").GetInt32(), entries[3].GetProperty("saleNumber").GetInt32());
        }

        [Fact]
        public async Task Khata_needs_an_active_customer_and_fits_the_bill()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var cashier = As(f, "cashier");
            var soap = await AddSoap(owner);
            var ramesh = await AddCustomer(owner, "Ramesh Patel", null, 1000m);

            Assert.Equal("Pick the customer whose khata this bill goes on.", await Refused(await cashier.PostAsync("/api/retail/sales", Json(Bill(soap, null, 100m, 0m, 100m)))));
            Assert.Equal("This customer can't buy on khata. Ask the owner.", await Refused(await cashier.PostAsync("/api/retail/sales", Json(Bill(soap, 999, 100m, 0m, 100m)))));
            Assert.Equal("The khata amount can't be more than what is left of the bill after UPI.", await Refused(await cashier.PostAsync("/api/retail/sales", Json(Bill(soap, ramesh, 0m, 100m, 150m)))));
            Assert.Equal("Use at most 2 decimals in the khata amount.", await Refused(await cashier.PostAsync("/api/retail/sales", Json(Bill(soap, ramesh, 100m, 0m, 99.999m)))));
            Assert.Equal("₹50.00 more is needed to pay this bill.", await Refused(await cashier.PostAsync("/api/retail/sales", Json(Bill(soap, ramesh, 50m, 0m, 100m)))));
            // FIX04: with part of the bill on khata there is no change (negative).
            Assert.Equal("Part of this bill is on khata, so there is no change: take at most ₹100.00 in cash.",
                await Refused(await cashier.PostAsync("/api/retail/sales", Json(Bill(soap, ramesh, 150m, 0m, 100m)))));
            Assert.Equal("Part of this bill is on khata, so there is no change: take at most ₹70.00 in cash.",
                await Refused(await cashier.PostAsync("/api/retail/sales", Json(Bill(soap, ramesh, 71m, 30m, 100m)))));

            await Read(await owner.PutAsync($"/api/retail/khata/customers/{ramesh}", Json(new { name = "Ramesh Patel", creditLimit = 1000m, isActive = false })));
            Assert.Equal("This customer can't buy on khata. Ask the owner.", await Refused(await cashier.PostAsync("/api/retail/sales", Json(Bill(soap, ramesh, 100m, 0m, 100m)))));
            Assert.Empty((await Read(await cashier.GetAsync("/api/retail/khata/customers?all=true"))).EnumerateArray());
            Assert.Single((await Read(await owner.GetAsync("/api/retail/khata/customers?all=true"))).EnumerateArray());
            Assert.Empty((await Read(await owner.GetAsync($"/api/retail/khata/customers/{ramesh}"))).GetProperty("entries").EnumerateArray());
        }

        [Fact]
        public async Task Only_owners_and_managers_add_customers_and_wrong_customers_are_refused()
        {
            using var f = Build();
            var owner = As(f, "admin");
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").PostAsync("/api/retail/khata/customers", Json(new { name = "Ramesh", creditLimit = 500m }))).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").GetAsync("/api/retail/khata/customers/1")).StatusCode);
            await AddCustomer(owner, "Ramesh Patel", "9825012345", 500m);

            var again = await Read(await owner.PostAsync("/api/retail/khata/customers", Json(new { name = "Suresh", phone = "98250-12345", creditLimit = 500m })), HttpStatusCode.Conflict);
            Assert.Equal("Another customer has this mobile number.", again.GetProperty("message").GetString());
            Assert.Equal("Type a 10-digit mobile number, or leave it empty.", await Refused(await owner.PostAsync("/api/retail/khata/customers", Json(new { name = "Suresh", phone = "12345", creditLimit = 500m }))));
            Assert.Equal("The credit limit must be more than ₹0, up to ₹1,00,000.", await Refused(await owner.PostAsync("/api/retail/khata/customers", Json(new { name = "Suresh", creditLimit = 0m }))));
            Assert.Equal("The credit limit must be more than ₹0, up to ₹1,00,000.", await Refused(await owner.PostAsync("/api/retail/khata/customers", Json(new { name = "Suresh", creditLimit = 100001m }))));
            Assert.Equal("Type the customer's name.", await Refused(await owner.PostAsync("/api/retail/khata/customers", Json(new { name = " ", creditLimit = 500m }))));

            var manager = As(f, "manager");
            await Read(await manager.PostAsync("/api/retail/khata/customers", Json(new { name = "Suresh Shah", phone = "9898989898", creditLimit = 800m })), HttpStatusCode.Created);
        }

        [Fact]
        public async Task A_return_from_a_khata_bill_can_come_off_the_khata()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var soap = await AddSoap(owner);
            var ramesh = await AddCustomer(owner, "Ramesh Patel", null, 500m);
            var onKhata = await Read(await owner.PostAsync("/api/retail/sales", Json(Bill(soap, ramesh, 50m, 0m, 150m))));
            var cashBill = await Read(await owner.PostAsync("/api/retail/sales", Json(Bill(soap, null, 200m, 0m, 0m))));
            var khataUrl = $"/api/retail/returns/bill/{onKhata.GetProperty("number").GetInt32()}";

            Assert.Equal("This bill was not on khata, so give the money back in cash.", await Refused(await owner.PostAsync($"/api/retail/returns/bill/{cashBill.GetProperty("number").GetInt32()}",
                Json(new { lines = new[] { new { position = 1, quantity = 1m } }, refund = "khata", reason = "Damaged" }))));
            Assert.Equal("Only ₹150.00 of this bill is on khata and not yet taken off. Give the rest in cash.", await Refused(await owner.PostAsync(khataUrl,
                Json(new { lines = new[] { new { position = 1, quantity = 5m } }, refund = "khata", reason = "Damaged" }))));
            var back = await Read(await owner.PostAsync(khataUrl, Json(new { lines = new[] { new { position = 1, quantity = 3m } }, refund = "khata", reason = "Damaged" })), HttpStatusCode.Created);
            Assert.Equal("khata", back.GetProperty("refund").GetString());
            Assert.Equal(30m, await Balance(owner, ramesh));
            var entries = (await Read(await owner.GetAsync($"/api/retail/khata/customers/{ramesh}"))).GetProperty("entries");
            Assert.Equal("return", entries[0].GetProperty("kind").GetString());
            Assert.Equal(120m, entries[0].GetProperty("amount").GetDecimal());
        }
    }
}
