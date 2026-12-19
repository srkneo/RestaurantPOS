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
using POSSystem.Models;
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // RTL03: grocery bills. Prices include GST, a bill discount is shared over the lines, GST is summed per HSN code,
    // the bill is rounded to the rupee, payment is cash and/or UPI only, and bills can be held and resumed.
    public class RetailSaleTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailSaleTests(WebApplicationFactory<Program> factory)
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
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.IsSuccessStatusCode, $"{(int)response.StatusCode}: {body}");
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.Clone();
        }

        private static async Task<string> Message(HttpResponseMessage response, HttpStatusCode expected)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.StatusCode == expected, $"expected {(int)expected}, got {(int)response.StatusCode}: {body}");
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.GetProperty("message").GetString()!;
        }

        private sealed record Shop(int Atta, int Soap, int Sugar);

        private static async Task<Shop> StockAsync(HttpClient owner)
        {
            async Task<int> Add(object body) => (await Read(await owner.PostAsync("/api/retail/products", Json(body)))).GetProperty("id").GetInt32();
            var atta = await Add(new { name = "Aashirvaad Atta 5 kg", hsn = "1101", gstRate = 5m, mrp = 310m, sellingPrice = 289m, costPrice = 262m, unit = "pack", barcodes = new[] { "8901030865275" } });
            var soap = await Add(new { name = "Lux Soap 100 g", hsn = "3401", gstRate = 18m, mrp = 40m, sellingPrice = 35m, unit = "piece" });
            var sugar = await Add(new { name = "Sugar loose", localName = "ખાંડ", shortCode = "SUG1", hsn = "1701", gstRate = 5m, mrp = 52m, sellingPrice = 52m, unit = "kg" });
            return new Shop(atta, soap, sugar);
        }

        private static object[] Cart(Shop s) => new object[]
        {
            new { productId = s.Atta, quantity = 2m }, new { productId = s.Soap, quantity = 3m }, new { productId = s.Sugar, quantity = 0.75m },
        };

        private static async Task<int> DiscountAsync(HttpClient owner, decimal percent = 5m, decimal? maxAmount = 50m, string name = "Senior citizen 5%")
            => (await Read(await owner.PostAsync("/api/retail/discounts", Json(new { name, percent, maxAmount })))).GetProperty("id").GetInt32();

        [Fact]
        public void Bill_maths_shares_the_discount_sums_gst_per_hsn_and_rounds_to_the_rupee()
        {
            var atta = new RetailProduct { Id = 1, Name = "Atta", Hsn = "1101", GstRate = 5m, Mrp = 310m, SellingPrice = 289m, Unit = "pack" };
            var soap = new RetailProduct { Id = 2, Name = "Soap", Hsn = "3401", GstRate = 18m, Mrp = 40m, SellingPrice = 35m };
            var sugar = new RetailProduct { Id = 3, Name = "Sugar", Hsn = "1701", GstRate = 5m, Mrp = 52m, SellingPrice = 52m, Unit = "kg" };
            var sale = new RetailSale();
            RetailPricing.Fill(sale, new[] { new RetailPricedItem(atta, 2m), new RetailPricedItem(soap, 3m), new RetailPricedItem(sugar, 0.75m) },
                new RetailDiscount { Name = "Senior", Percent = 5m, MaxAmount = 50m });

            Assert.Equal(722m, sale.Gross);
            Assert.Equal(36.10m, sale.Discount);
            Assert.Equal(new[] { 522.95m, 84.53m, 35.29m }, sale.Lines.Select(l => l.Taxable).ToArray());
            Assert.Equal(new[] { 26.15m, 15.22m, 1.76m }, sale.Lines.Select(l => l.Tax).ToArray());
            Assert.Equal(686m, sale.Total);
            Assert.Equal(0.10m, sale.RoundOff);
            Assert.Equal(779m, sale.MrpTotal);
            Assert.Equal(93m, sale.Saving);

            var hsn = RetailPricing.HsnRows(sale.Lines);
            Assert.Equal(new[] { "1101", "1701", "3401" }, hsn.Select(h => h.Hsn).ToArray());
            Assert.Equal(new RetailHsnRowDto("1101", 5m, 522.95m, 13.08m, 13.07m), hsn[0]);
            Assert.Equal(new RetailHsnRowDto("3401", 18m, 84.53m, 7.61m, 7.61m), hsn[2]);

            // A cap stops a big discount; no discount leaves the bill as it is.
            Assert.Equal(50m, RetailPricing.DiscountOf(2000m, new RetailDiscount { Percent = 10m, MaxAmount = 50m }));
            Assert.Equal(0m, RetailPricing.DiscountOf(722m, null));
        }

        [Fact]
        public async Task A_bill_is_paid_with_cash_and_upi_and_numbered()
        {
            using var f = Build();
            var shop = await StockAsync(As(f, "admin"));
            var cashier = As(f, "cashier");

            var quote = await Read(await cashier.PostAsync("/api/retail/sales/quote", Json(new { lines = Cart(shop) })));
            Assert.Equal(722m, quote.GetProperty("total").GetDecimal());
            Assert.Equal(57m, quote.GetProperty("saving").GetDecimal());
            Assert.Equal(JsonValueKind.Null, quote.GetProperty("id").ValueKind);
            using (var scope = f.Services.CreateScope())
                Assert.Equal(0, scope.ServiceProvider.GetRequiredService<AppDbContext>().RetailSales.Count());

            var paid = await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = Cart(shop), cash = 500m, upi = 300m })));
            Assert.Equal("paid", paid.GetProperty("status").GetString());
            Assert.Equal(1, paid.GetProperty("number").GetInt32());
            Assert.Equal(78m, paid.GetProperty("change").GetDecimal());
            Assert.Equal(3, paid.GetProperty("hsn").GetArrayLength());
            var first = paid.GetProperty("lines")[0];
            Assert.Equal(42m, first.GetProperty("saving").GetDecimal());
            Assert.DoesNotContain("costPrice", paid.GetRawText());

            var second = await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = new[] { new { productId = shop.Soap, quantity = 1m } }, upi = 35m })));
            Assert.Equal(2, second.GetProperty("number").GetInt32());
            Assert.Equal(0m, second.GetProperty("change").GetDecimal());

            // A paid bill reads back as it was paid, even after the price changes.
            await Read(await As(f, "admin").PutAsync($"/api/retail/products/{shop.Soap}", Json(new { name = "Lux Soap 100 g", hsn = "3401", gstRate = 18m, mrp = 40m, sellingPrice = 38m })));
            var again = await Read(await cashier.GetAsync($"/api/retail/sales/{second.GetProperty("id").GetInt32()}"));
            Assert.Equal(35m, again.GetProperty("total").GetDecimal());
            Assert.Equal("Lux Soap 100 g", again.GetProperty("lines")[0].GetProperty("name").GetString());
        }

        [Fact]
        public async Task Wrong_payments_and_quantities_are_refused()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var shop = await StockAsync(owner);
            var cashier = As(f, "cashier");
            async Task<string> Refused(object body) => await Message(await cashier.PostAsync("/api/retail/sales", Json(body)), HttpStatusCode.BadRequest);

            Assert.Equal("The UPI amount cannot be more than the bill.", await Refused(new { lines = Cart(shop), upi = 800m }));
            Assert.Equal("₹22.00 more is needed to pay this bill.", await Refused(new { lines = Cart(shop), cash = 700m }));
            // There is no card payment: a card amount is ignored and the bill is still unpaid.
            Assert.Equal("₹722.00 more is needed to pay this bill.", await Refused(new { lines = Cart(shop), card = 722m }));
            Assert.Equal("Amounts cannot be below 0.", await Refused(new { lines = Cart(shop), cash = 800m, upi = -1m }));
            Assert.Equal("Scan at least one product.", await Refused(new { lines = Array.Empty<object>(), cash = 10m }));
            Assert.Equal("Lux Soap 100 g is sold by the piece, so its quantity must be a whole number.",
                await Refused(new { lines = new[] { new { productId = shop.Soap, quantity = 1.5m } }, cash = 100m }));
            Assert.Equal("The quantity of Sugar loose can have at most 3 decimals.",
                await Refused(new { lines = new[] { new { productId = shop.Sugar, quantity = 0.1234m } }, cash = 100m }));
            Assert.Equal("Enter a quantity of Sugar loose between 0 and 9999.",
                await Refused(new { lines = new[] { new { productId = shop.Sugar, quantity = 0m } }, cash = 100m }));
            Assert.Equal("This discount is not available. Ask the owner.", await Refused(new { lines = Cart(shop), discountId = 999, cash = 800m }));

            await Read(await owner.PutAsync($"/api/retail/products/{shop.Soap}", Json(new { name = "Lux Soap 100 g", gstRate = 18m, mrp = 40m, sellingPrice = 35m, isActive = false })));
            Assert.Equal("A product on this bill is no longer on sale. Remove it and scan again.", await Refused(new { lines = Cart(shop), cash = 800m }));
            using var scope = f.Services.CreateScope();
            Assert.Equal(0, scope.ServiceProvider.GetRequiredService<AppDbContext>().RetailSales.Count());
        }

        [Fact]
        public async Task Bills_can_be_held_resumed_at_todays_price_and_removed()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var shop = await StockAsync(owner);
            var cashier = As(f, "cashier");

            var first = await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = Cart(shop), hold = true, holdName = "Lady in red saree" })));
            var second = await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = new[] { new { productId = shop.Soap, quantity = 2m } }, hold = true })));
            Assert.Equal("held", first.GetProperty("status").GetString());
            Assert.Equal(JsonValueKind.Null, first.GetProperty("number").ValueKind);
            Assert.Equal("Held bill 2", second.GetProperty("holdName").GetString());

            var held = await Read(await cashier.GetAsync("/api/retail/sales/held"));
            Assert.Equal(new[] { "Lady in red saree", "Held bill 2" }, held.EnumerateArray().Select(h => h.GetProperty("holdName").GetString()).ToArray());
            Assert.Equal(3, held[0].GetProperty("lines").GetInt32());

            // The price went up while the bill was held: the bill is paid at today's price.
            await Read(await owner.PutAsync($"/api/retail/products/{shop.Soap}", Json(new { name = "Lux Soap 100 g", hsn = "3401", gstRate = 18m, mrp = 40m, sellingPrice = 38m })));
            var secondId = second.GetProperty("id").GetInt32();
            var paid = await Read(await cashier.PostAsync("/api/retail/sales", Json(new { heldSaleId = secondId, lines = new[] { new { productId = shop.Soap, quantity = 2m } }, cash = 100m })));
            Assert.Equal(secondId, paid.GetProperty("id").GetInt32());
            Assert.Equal(1, paid.GetProperty("number").GetInt32());
            Assert.Equal(76m, paid.GetProperty("total").GetDecimal());
            Assert.Equal(24m, paid.GetProperty("change").GetDecimal());

            Assert.Equal("This held bill is already paid.", await Message(
                await cashier.PostAsync("/api/retail/sales", Json(new { heldSaleId = secondId, lines = new[] { new { productId = shop.Soap, quantity = 2m } }, cash = 100m })), HttpStatusCode.Conflict));
            Assert.Equal("A paid bill cannot be removed.", await Message(await cashier.DeleteAsync($"/api/retail/sales/{secondId}"), HttpStatusCode.Conflict));
            Assert.Equal(HttpStatusCode.NoContent, (await cashier.DeleteAsync($"/api/retail/sales/{first.GetProperty("id").GetInt32()}")).StatusCode);
            Assert.Empty((await Read(await cashier.GetAsync("/api/retail/sales/held"))).EnumerateArray());
            using var scope = f.Services.CreateScope();
            Assert.Equal(1, scope.ServiceProvider.GetRequiredService<AppDbContext>().RetailSaleLines.Count());
        }

        [Fact]
        public async Task At_most_twenty_bills_are_held()
        {
            using var f = Build();
            var shop = await StockAsync(As(f, "admin"));
            var cashier = As(f, "cashier");
            var line = new[] { new { productId = shop.Soap, quantity = 1m } };
            for (var i = 0; i < RetailSaleEndpoints.MaxHeld; i++)
                await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = line, hold = true })));
            Assert.Equal("At most 20 bills can be held. Pay or remove one first.",
                await Message(await cashier.PostAsync("/api/retail/sales", Json(new { lines = line, hold = true })), HttpStatusCode.BadRequest));
        }

        [Fact]
        public async Task Cashiers_give_only_the_owners_discounts()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var shop = await StockAsync(owner);
            var cashier = As(f, "cashier");
            var senior = await DiscountAsync(owner);
            var staff = await DiscountAsync(owner, 10m, null, "Staff 10%");

            Assert.Equal(HttpStatusCode.Forbidden, (await cashier.PostAsync("/api/retail/discounts", Json(new { name = "My own 50%", percent = 50m }))).StatusCode);
            Assert.Equal("The discount must be more than 0% and at most 90%.",
                await Message(await owner.PostAsync("/api/retail/discounts", Json(new { name = "Too much", percent = 95m })), HttpStatusCode.BadRequest));
            Assert.Equal("The largest discount must be more than ₹0, or empty for no limit.",
                await Message(await owner.PostAsync("/api/retail/discounts", Json(new { name = "Odd", percent = 5m, maxAmount = 0m })), HttpStatusCode.BadRequest));

            var bill = await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = Cart(shop), discountId = senior, cash = 700m })));
            Assert.Equal(686m, bill.GetProperty("total").GetDecimal());
            Assert.Equal("Senior citizen 5%", bill.GetProperty("discountName").GetString());
            Assert.Equal(36.10m, bill.GetProperty("discount").GetDecimal());

            await Read(await owner.PutAsync($"/api/retail/discounts/{staff}", Json(new { name = "Staff 10%", percent = 10m, isActive = false })));
            Assert.Single((await Read(await cashier.GetAsync("/api/retail/discounts?all=true"))).EnumerateArray());
            Assert.Equal(2, (await Read(await owner.GetAsync("/api/retail/discounts?all=true"))).GetArrayLength());
            Assert.Equal("This discount is not available. Ask the owner.",
                await Message(await cashier.PostAsync("/api/retail/sales", Json(new { lines = Cart(shop), discountId = staff, cash = 700m })), HttpStatusCode.BadRequest));
        }

        [Fact]
        public async Task Another_business_cannot_see_or_pay_a_bill_and_waiters_cannot_bill()
        {
            using var f = Build();
            var shop = await StockAsync(As(f, "admin"));
            var held = await Read(await As(f, "cashier").PostAsync("/api/retail/sales", Json(new { lines = Cart(shop), hold = true })));
            var heldId = held.GetProperty("id").GetInt32();

            int other;
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var tenant = new Tenant { Name = "Other shop " + Guid.NewGuid().ToString("N")[..6], IsActive = true };
                db.Tenants.Add(tenant);
                db.SaveChanges();
                other = tenant.Id;
            }
            var theirs = As(f, "cashier", other.ToString());
            Assert.Equal(HttpStatusCode.NotFound, (await theirs.GetAsync($"/api/retail/sales/{heldId}")).StatusCode);
            Assert.Empty((await Read(await theirs.GetAsync("/api/retail/sales/held"))).EnumerateArray());
            Assert.Equal(HttpStatusCode.NotFound, (await theirs.DeleteAsync($"/api/retail/sales/{heldId}")).StatusCode);
            Assert.Equal("A product on this bill is no longer on sale. Remove it and scan again.",
                await Message(await theirs.PostAsync("/api/retail/sales", Json(new { lines = Cart(shop), cash = 800m })), HttpStatusCode.BadRequest));
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "waiter").PostAsync("/api/retail/sales", Json(new { lines = Cart(shop), cash = 800m }))).StatusCode);
        }
    }
}
