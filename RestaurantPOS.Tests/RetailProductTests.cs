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
    // RTL01: grocery products with several barcodes, MRP, HSN and GST; found by scan, short code or name (also Gujarati).
    public class RetailProductTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string Ean = "8901030865275";
        private const string Ean2 = "8906174001015";
        private readonly WebApplicationFactory<Program> _factory;

        public RetailProductTests(WebApplicationFactory<Program> factory)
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

        private static int AddTenant(WebApplicationFactory<Program> f, string name)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = new Tenant { Name = name, IsActive = true };
            db.Tenants.Add(tenant);
            db.SaveChanges();
            return tenant.Id;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static async Task<string> Message(HttpResponseMessage response, HttpStatusCode expected)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.StatusCode == expected, $"expected {(int)expected}, got {(int)response.StatusCode}: {body}");
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.GetProperty("message").GetString()!;
        }

        private static object Atta(params string[] barcodes) => new
        {
            name = "Aashirvaad Atta 5 kg", localName = "આશીર્વાદ આટો", shortCode = "atta5", hsn = "1101", gstRate = 5m,
            mrp = 310m, sellingPrice = 289m, costPrice = 262.5m, unit = "pack", barcodes,
        };

        private static async Task<JsonElement> AddAsync(HttpClient client, object body)
        {
            var res = await client.PostAsync("/api/retail/products", Json(body));
            Assert.True(res.StatusCode == HttpStatusCode.Created, await res.Content.ReadAsStringAsync());
            return await Read(res);
        }

        [Fact]
        public async Task A_product_is_found_by_every_barcode_its_short_code_and_its_names()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var added = await AddAsync(owner, Atta(Ean, "own-0012"));
            Assert.Equal("ATTA5", added.GetProperty("shortCode").GetString());
            Assert.Equal(21m, added.GetProperty("saving").GetDecimal());
            Assert.Equal(new[] { Ean, "OWN-0012" }, added.GetProperty("barcodes").EnumerateArray().Select(b => b.GetString()).ToArray());

            var cashier = As(f, "cashier");
            foreach (var code in new[] { Ean, "own-0012", "ATTA5", " atta5 " })
            {
                var found = await Read(await cashier.GetAsync($"/api/retail/products/code/{Uri.EscapeDataString(code)}"));
                Assert.Equal("Aashirvaad Atta 5 kg", found.GetProperty("name").GetString());
                // Cashiers never see what the shop paid.
                Assert.Equal(JsonValueKind.Null, found.GetProperty("costPrice").ValueKind);
            }
            Assert.Equal(262.5m, (await Read(await owner.GetAsync($"/api/retail/products/code/{Ean}"))).GetProperty("costPrice").GetDecimal());

            foreach (var q in new[] { "atta", "ATTA 5", "આટો", "atta5", Ean })
            {
                var list = await Read(await cashier.GetAsync($"/api/retail/products?q={Uri.EscapeDataString(q)}"));
                Assert.Single(list.EnumerateArray());
            }
            Assert.Empty((await Read(await cashier.GetAsync("/api/retail/products?q=sugar"))).EnumerateArray());
            var notFound = await cashier.GetAsync("/api/retail/products/code/8901234567890");
            Assert.Equal("No product has this barcode or short code.", await Message(notFound, HttpStatusCode.NotFound));
        }

        [Theory]
        [InlineData("sellingPrice", 320, "The selling price cannot be more than the MRP.")]
        [InlineData("gstRate", 7, "Choose a GST rate: 0, 0.25, 1.5, 3, 5, 12, 18, 28 or 40%.")]
        [InlineData("mrp", 0, "Enter the MRP (more than 0).")]
        [InlineData("costPrice", -1, "The cost price cannot be below 0.")]
        public async Task Wrong_prices_and_rates_are_refused(string field, double value, string expected)
        {
            using var f = Build();
            var body = JsonSerializer.Deserialize<Dictionary<string, object?>>(JsonSerializer.Serialize(Atta(Ean)))!;
            body[field] = (decimal)value;
            Assert.Equal(expected, await Message(await As(f, "admin").PostAsync("/api/retail/products", Json(body)), HttpStatusCode.BadRequest));
        }

        [Fact]
        public async Task Wrong_codes_units_and_names_are_refused()
        {
            using var f = Build();
            var owner = As(f, "manager");
            Assert.Equal("Barcode 8901030865270 is not a valid EAN-13 code. Check the last digit.",
                await Message(await owner.PostAsync("/api/retail/products", Json(Atta("8901030865270"))), HttpStatusCode.BadRequest));
            Assert.Equal("Barcode AB must be 3 to 32 letters, digits or dashes.",
                await Message(await owner.PostAsync("/api/retail/products", Json(Atta("ab"))), HttpStatusCode.BadRequest));
            Assert.Equal("The same barcode is in the list twice.",
                await Message(await owner.PostAsync("/api/retail/products", Json(Atta(Ean, Ean))), HttpStatusCode.BadRequest));
            Assert.Equal("Choose a unit: piece, kg, litre or pack.",
                await Message(await owner.PostAsync("/api/retail/products", Json(new { name = "Sugar", gstRate = 5m, mrp = 50m, sellingPrice = 45m, unit = "dozen" })), HttpStatusCode.BadRequest));
            Assert.Equal("The HSN code must be 4, 6 or 8 digits.",
                await Message(await owner.PostAsync("/api/retail/products", Json(new { name = "Sugar", hsn = "17", gstRate = 5m, mrp = 50m, sellingPrice = 45m })), HttpStatusCode.BadRequest));
            Assert.Equal("Enter the product name.",
                await Message(await owner.PostAsync("/api/retail/products", Json(new { name = " ", gstRate = 5m, mrp = 50m, sellingPrice = 45m })), HttpStatusCode.BadRequest));
        }

        [Fact]
        public async Task A_barcode_or_short_code_belongs_to_one_product_only()
        {
            using var f = Build();
            var owner = As(f, "admin");
            await AddAsync(owner, Atta(Ean));
            var sameBarcode = await owner.PostAsync("/api/retail/products", Json(new { name = "Fake atta", gstRate = 5m, mrp = 300m, sellingPrice = 280m, barcodes = new[] { Ean } }));
            Assert.Equal($"Barcode {Ean} is already on Aashirvaad Atta 5 kg.", await Message(sameBarcode, HttpStatusCode.Conflict));
            var sameShort = await owner.PostAsync("/api/retail/products", Json(new { name = "Other", shortCode = "ATTA5", gstRate = 5m, mrp = 30m, sellingPrice = 30m }));
            Assert.Equal("Short code ATTA5 is already used by another product.", await Message(sameShort, HttpStatusCode.Conflict));
        }

        [Fact]
        public async Task Changing_a_product_replaces_its_barcodes_and_a_switched_off_product_is_not_sold()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var id = (await AddAsync(owner, Atta(Ean, "OWN-1"))).GetProperty("id").GetInt32();
            var changed = await owner.PutAsync($"/api/retail/products/{id}", Json(new
            {
                name = "Aashirvaad Atta 5 kg", gstRate = 5m, mrp = 315m, sellingPrice = 299m, unit = "pack", barcodes = new[] { Ean2, "OWN-1" },
            }));
            Assert.True(changed.IsSuccessStatusCode, await changed.Content.ReadAsStringAsync());
            var cashier = As(f, "cashier");
            Assert.Equal(HttpStatusCode.NotFound, (await cashier.GetAsync($"/api/retail/products/code/{Ean}")).StatusCode);
            Assert.Equal(299m, (await Read(await cashier.GetAsync($"/api/retail/products/code/{Ean2}"))).GetProperty("sellingPrice").GetDecimal());
            using (var scope = f.Services.CreateScope())
                Assert.Equal(2, scope.ServiceProvider.GetRequiredService<AppDbContext>().RetailBarcodes.Count());

            var off = await owner.PutAsync($"/api/retail/products/{id}", Json(new
            {
                name = "Aashirvaad Atta 5 kg", gstRate = 5m, mrp = 315m, sellingPrice = 299m, unit = "pack", isActive = false, barcodes = new[] { Ean2 },
            }));
            Assert.True(off.IsSuccessStatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await cashier.GetAsync($"/api/retail/products/code/{Ean2}")).StatusCode);
            Assert.Empty((await Read(await cashier.GetAsync("/api/retail/products?q=atta"))).EnumerateArray());
            Assert.Single((await Read(await owner.GetAsync("/api/retail/products?q=atta&all=true"))).EnumerateArray());
            Assert.Equal(HttpStatusCode.NotFound, (await owner.PutAsync("/api/retail/products/9999", Json(Atta()))).StatusCode);
        }

        [Fact]
        public async Task Cashiers_and_waiters_cannot_change_products_and_another_business_sees_nothing()
        {
            using var f = Build();
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").PostAsync("/api/retail/products", Json(Atta(Ean)))).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "waiter").GetAsync("/api/retail/products")).StatusCode);
            var id = (await AddAsync(As(f, "admin"), Atta(Ean))).GetProperty("id").GetInt32();

            var other = AddTenant(f, "Other shop " + Guid.NewGuid().ToString("N")[..6]).ToString();
            var theirs = As(f, "admin", other);
            Assert.Equal(HttpStatusCode.NotFound, (await theirs.GetAsync($"/api/retail/products/code/{Ean}")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await theirs.GetAsync($"/api/retail/products/{id}")).StatusCode);
            Assert.Empty((await Read(await theirs.GetAsync("/api/retail/products"))).EnumerateArray());
            // The same maker's barcode can be on a product in another business.
            await AddAsync(theirs, Atta(Ean));
        }

        [Fact]
        public void Ean13_check_digit()
        {
            Assert.True(RetailRules.ValidEan13(Ean));
            Assert.True(RetailRules.ValidEan13("8901234567890"));
            Assert.False(RetailRules.ValidEan13("8901234567891"));
            Assert.False(RetailRules.ValidEan13("890123456789"));
            Assert.Null(RetailRules.CheckCode("OWN-1"));
            Assert.True(RetailRules.IsLoose("kg"));
            Assert.False(RetailRules.IsLoose("pack"));
        }
    }
}
