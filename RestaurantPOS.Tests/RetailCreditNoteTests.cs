using System;
using System.Globalization;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // P7-05a: every grocery return is a credit note with its own number per outlet and financial year, the GST of each line
    // taken from the bill line, and a CSV by GST rate for the accountant. Owners and managers only.
    public class RetailCreditNoteTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailCreditNoteTests(WebApplicationFactory<Program> factory)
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

        private static async Task<int> AddProduct(HttpClient owner, string name, string unit, decimal price)
        {
            var added = await Read(await owner.PostAsync("/api/retail/products",
                Json(new { name, gstRate = 5m, mrp = price, sellingPrice = price, unit })), HttpStatusCode.Created);
            return added.GetProperty("id").GetInt32();
        }

        private static async Task<decimal> OnHand(HttpClient owner, int productId) =>
            (await Read(await owner.GetAsync("/api/retail/stock"))).EnumerateArray()
                .Single(r => r.GetProperty("productId").GetInt32() == productId).GetProperty("onHand").GetDecimal();

        // Soap 3 x 40 and loose rice 2.5 kg x 60 with 10% off: soap's share of the discount is 12, so soap was paid 108
        // and rice 135. The bill is 243.
        private static async Task<(int Number, int Soap, int Rice)> PaidBill(HttpClient owner, decimal cash, decimal upi)
        {
            var soap = await AddProduct(owner, "Lifebuoy Soap", "pack", 40m);
            var rice = await AddProduct(owner, "Kolam Rice loose", "kg", 60m);
            var discount = await Read(await owner.PostAsync("/api/retail/discounts", Json(new { name = "Staff", percent = 10m })), HttpStatusCode.Created);
            var bill = await Read(await owner.PostAsync("/api/retail/sales", Json(new
            {
                lines = new object[] { new { productId = soap, quantity = 3m }, new { productId = rice, quantity = 2.5m } },
                discountId = discount.GetProperty("id").GetInt32(), cash, upi,
            })));
            Assert.Equal(243m, bill.GetProperty("total").GetDecimal());
            return (bill.GetProperty("number").GetInt32(), soap, rice);
        }

        private static object Back(string refund, string reason, params object[] lines) => new { lines, refund, reason };

        private static readonly Regex FirstNote = new(@"^CN/\d{2}-\d{2}/1$");

        private static decimal Number(string text) => decimal.Parse(text, CultureInfo.InvariantCulture);

        [Fact]
        public async Task Each_return_gets_the_next_credit_note_number()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var (number, _, _) = await PaidBill(owner, 243m, 0m);
            var url = $"/api/retail/returns/bill/{number}";

            var first = await Read(await owner.PostAsync(url, Json(Back("cash", "Damaged", new { position = 1, quantity = 1m }))), HttpStatusCode.Created);
            var second = await Read(await owner.PostAsync(url, Json(Back("cash", "Wrong item", new { position = 2, quantity = 1m }))), HttpStatusCode.Created);
            var one = first.GetProperty("creditNoteNo").GetString()!;
            Assert.Matches(FirstNote, one);
            Assert.Equal(one[..^1] + "2", second.GetProperty("creditNoteNo").GetString());

            var list = await Read(await owner.GetAsync("/api/retail/returns"));
            var row = list.EnumerateArray().Single(r => r.GetProperty("id").GetInt32() == first.GetProperty("id").GetInt32());
            Assert.Equal(one, row.GetProperty("creditNoteNo").GetString());
            Assert.Equal(one, RetailCreditNotes.Text(2000 + int.Parse(one.Substring(3, 2)), 1));
        }

        [Fact]
        public async Task The_credit_note_splits_the_gst_of_each_line_from_the_bill()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var (number, _, _) = await PaidBill(owner, 243m, 0m);
            var back = await Read(await owner.PostAsync($"/api/retail/returns/bill/{number}",
                Json(Back("cash", "Damaged pack", new { position = 1, quantity = 1m }, new { position = 2, quantity = 1.25m }))), HttpStatusCode.Created);

            var note = await Read(await owner.GetAsync($"/api/retail/returns/{back.GetProperty("id").GetInt32()}/credit-note"));
            Assert.Equal(back.GetProperty("creditNoteNo").GetString(), note.GetProperty("creditNoteNo").GetString());
            Assert.Equal(number, note.GetProperty("saleNumber").GetInt32());
            Assert.Equal("Damaged pack", note.GetProperty("reason").GetString());
            Assert.Equal(103.5m, note.GetProperty("total").GetDecimal());
            var lines = note.GetProperty("lines");
            Assert.Equal(2, lines.GetArrayLength());
            Assert.Equal(36m, lines[0].GetProperty("amount").GetDecimal());
            Assert.Equal(67.5m, lines[1].GetProperty("amount").GetDecimal());
            foreach (var line in lines.EnumerateArray())
            {
                var amount = line.GetProperty("amount").GetDecimal();
                var cgst = line.GetProperty("cgst").GetDecimal();
                var sgst = line.GetProperty("sgst").GetDecimal();
                Assert.Equal(5m, line.GetProperty("gstRate").GetDecimal());
                Assert.Equal(amount, line.GetProperty("taxable").GetDecimal() + cgst + sgst);
                // 5% GST inside the price: about 5/105 of the amount, half CGST and half SGST.
                Assert.InRange(cgst + sgst, amount * 5m / 105m - 0.02m, amount * 5m / 105m + 0.02m);
                Assert.InRange(cgst - sgst, -0.01m, 0.01m);
            }
            var taxes = note.GetProperty("taxes");
            Assert.Equal(1, taxes.GetArrayLength());
            Assert.Equal(103.5m, note.GetProperty("taxable").GetDecimal() + note.GetProperty("cgst").GetDecimal() + note.GetProperty("sgst").GetDecimal());
        }

        [Fact]
        public async Task The_csv_lists_each_credit_note_by_gst_rate_with_a_total()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var (number, _, _) = await PaidBill(owner, 243m, 0m);
            var url = $"/api/retail/returns/bill/{number}";
            await Read(await owner.PostAsync(url, Json(Back("cash", "Damaged, wet", new { position = 1, quantity = 1m }, new { position = 2, quantity = 1.25m }))), HttpStatusCode.Created);
            await Read(await owner.PostAsync(url, Json(Back("cash", "Wrong item", new { position = 1, quantity = 2m }))), HttpStatusCode.Created);

            var response = await owner.GetAsync("/api/retail/returns/credit-notes/csv");
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            Assert.Equal("text/csv", response.Content.Headers.ContentType!.MediaType);
            var rows = (await response.Content.ReadAsStringAsync()).Split('\n', StringSplitOptions.RemoveEmptyEntries);
            Assert.Equal("Credit note,Date,Bill,Bill date,Customer,Refund,GST rate,Taxable,CGST,SGST,Total,Reason", rows[0]);
            Assert.Equal(4, rows.Length);
            Assert.Matches(FirstNote, rows[1].Split(',')[0]);
            Assert.Contains(",Cash,5,", rows[1]);
            Assert.EndsWith(",103.50,\"Damaged, wet\"", rows[1]);
            Assert.EndsWith(",72.00,Wrong item", rows[2]);
            var total = rows[3].Split(',');
            Assert.Equal("Total", total[0]);
            Assert.Equal("175.50", total[10]);
            Assert.Equal(175.5m, Number(total[7]) + Number(total[8]) + Number(total[9]));
        }

        [Fact]
        public async Task Credit_notes_are_for_owners_and_managers_of_this_outlet_only()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var (number, _, _) = await PaidBill(owner, 243m, 0m);
            var back = await Read(await owner.PostAsync($"/api/retail/returns/bill/{number}",
                Json(Back("cash", "Damaged", new { position = 1, quantity = 1m }))), HttpStatusCode.Created);
            var url = $"/api/retail/returns/{back.GetProperty("id").GetInt32()}/credit-note";

            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").GetAsync(url)).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").GetAsync("/api/retail/returns/credit-notes/csv")).StatusCode);
            var missing = await Read(await owner.GetAsync("/api/retail/returns/999/credit-note"), HttpStatusCode.NotFound);
            Assert.Equal("No return has this number at this shop.", missing.GetProperty("message").GetString());
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "admin", outlet: "2").GetAsync(url)).StatusCode);
            Assert.Equal("Pick at most 92 days.", await Refused(await owner.GetAsync("/api/retail/returns/credit-notes/csv?from=2026-01-01&to=2026-12-01")));
            await Read(await As(f, "manager").GetAsync(url));
        }
    }
}
