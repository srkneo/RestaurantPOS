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
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // RTL05b: the shared product catalog. Shops look a maker's barcode up; new products go to a review list that only
    // the platform owner decides; the catalog never holds selling or cost prices.
    public class RetailCatalogTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string Biscuit = "8901725200107";
        private const string Soap = "8901030865275";
        private const string Tea = "8901234000014";
        private readonly WebApplicationFactory<Program> _factory;

        public RetailCatalogTests(WebApplicationFactory<Program> factory)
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

        private static HttpClient Platform(WebApplicationFactory<Program> f) => As(f, AuthSetup.PlatformRole, "0");

        private static int AddTenant(WebApplicationFactory<Program> f, string name)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = new Tenant { Name = name, IsActive = true };
            db.Tenants.Add(tenant);
            db.SaveChanges();
            return tenant.Id;
        }

        private static void Seed(WebApplicationFactory<Program> f, params RetailCatalogItem[] items)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.RetailCatalogItems.AddRange(items);
            db.SaveChanges();
        }

        private static RetailCatalogItem Parle() => new()
        {
            Barcode = Biscuit, Name = "Parle-G Biscuits 100 g", LocalName = "પારલે જી બિસ્કિટ", Brand = "Parle", PackSize = "100 g",
            Unit = "pack", Category = "Snacks", Hsn = "1905", GstRate = 18m, LastMrp = 10m, MrpSeenOn = new DateOnly(2026, 12, 1),
        };

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response, HttpStatusCode expected)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.StatusCode == expected, $"expected {(int)expected}, got {(int)response.StatusCode}: {body}");
            using var doc = JsonDocument.Parse(body.Length == 0 ? "{}" : body);
            return doc.RootElement.Clone();
        }

        private static object Product(string name, params string[] barcodes) => new
        {
            name, hsn = "3401", gstRate = 18m, mrp = 45m, sellingPrice = 42m, costPrice = 36.5m, unit = "piece", barcodes,
        };

        private static async Task AddProduct(HttpClient client, object body) =>
            await Read(await client.PostAsync("/api/retail/products", Json(body)), HttpStatusCode.Created);

        [Fact]
        public async Task OFFA19d_the_offline_app_finds_a_maker_barcode_without_signing_in()
        {
            using var f = Build();
            Seed(f, Parle());
            var phone = f.CreateClient();
            static string Url(string code, string number = "") => $"{OfflineBarcode.Address}/{code}?phone={(number.Length == 0 ? new string('a', 32) : number)}";
            using var request = new HttpRequestMessage(HttpMethod.Get, Url(Biscuit));
            request.Headers.Add("Origin", OfflineApp.Origin);
            var answer = await phone.SendAsync(request);
            Assert.Equal(OfflineApp.Origin, answer.Headers.GetValues("Access-Control-Allow-Origin").Single());
            Assert.Equal("Parle-G Biscuits 100 g", (await Read(answer, HttpStatusCode.OK)).GetProperty("name").GetString());
            Assert.Equal(HttpStatusCode.NotFound, (await phone.GetAsync(Url(Tea))).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await phone.GetAsync(Url("12345"))).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await phone.GetAsync(Url(Biscuit, "x"))).StatusCode);
        }

        private static async Task<JsonElement> Waiting(WebApplicationFactory<Program> f) =>
            await Read(await Platform(f).GetAsync("/api/catalog/suggestions"), HttpStatusCode.OK);

        [Fact]
        public async Task A_maker_barcode_is_found_in_the_shared_catalog_without_any_selling_price()
        {
            using var f = Build();
            Seed(f, Parle());
            var manager = As(f, "manager");

            var found = await Read(await manager.GetAsync("/api/catalog/barcode/" + Biscuit), HttpStatusCode.OK);
            Assert.Equal("Parle-G Biscuits 100 g", found.GetProperty("name").GetString());
            Assert.Equal("Parle", found.GetProperty("brand").GetString());
            Assert.Equal(10m, found.GetProperty("lastMrp").GetDecimal());
            Assert.Equal("2026-12-01", found.GetProperty("mrpSeenOn").GetString());
            Assert.False(found.TryGetProperty("sellingPrice", out _));
            Assert.False(found.TryGetProperty("costPrice", out _));

            // Another shop sees the same catalog.
            var other = AddTenant(f, "Patel Kirana");
            Assert.Equal(HttpStatusCode.OK, (await As(f, "admin", other.ToString()).GetAsync("/api/catalog/barcode/" + Biscuit)).StatusCode);

            var missing = await Read(await manager.GetAsync("/api/catalog/barcode/" + Tea), HttpStatusCode.NotFound);
            Assert.Contains("not in the shared catalog", missing.GetProperty("message").GetString());
            Assert.Equal(HttpStatusCode.BadRequest, (await manager.GetAsync("/api/catalog/barcode/12345")).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await manager.GetAsync("/api/catalog/barcode/8901725200108")).StatusCode);
        }

        [Fact]
        public async Task The_catalog_is_searched_by_name_brand_local_name_and_barcode()
        {
            using var f = Build();
            Seed(f, Parle(), new RetailCatalogItem { Barcode = Tea, Name = "Wagh Bakri Tea 250 g", Brand = "Wagh Bakri", Unit = "pack", GstRate = 5m });
            var owner = As(f, "admin");

            async Task<string[]> Names(string q)
            {
                var rows = await Read(await owner.GetAsync("/api/catalog?q=" + Uri.EscapeDataString(q)), HttpStatusCode.OK);
                return rows.EnumerateArray().Select(r => r.GetProperty("name").GetString()!).ToArray();
            }

            Assert.Equal(new[] { "Wagh Bakri Tea 250 g" }, await Names("TEA"));
            Assert.Equal(new[] { "Parle-G Biscuits 100 g" }, await Names("parle"));
            Assert.Equal(new[] { "Parle-G Biscuits 100 g" }, await Names("બિસ્કિટ"));
            Assert.Equal(new[] { "Wagh Bakri Tea 250 g" }, await Names(Tea));
            Assert.Empty(await Names("rice"));
            Assert.Equal(HttpStatusCode.BadRequest, (await owner.GetAsync("/api/catalog?q=a")).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await owner.GetAsync("/api/catalog")).StatusCode);
        }

        [Fact]
        public async Task Cashiers_and_waiters_cannot_use_the_catalog_and_shops_cannot_review()
        {
            using var f = Build();
            Seed(f, Parle());
            foreach (var role in new[] { "cashier", "waiter", "kitchen" })
            {
                Assert.Equal(HttpStatusCode.Forbidden, (await As(f, role).GetAsync("/api/catalog/barcode/" + Biscuit)).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await As(f, role).GetAsync("/api/catalog?q=parle")).StatusCode);
            }
            foreach (var role in new[] { "admin", "manager" })
            {
                Assert.Equal(HttpStatusCode.Forbidden, (await As(f, role).GetAsync("/api/catalog/suggestions")).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await As(f, role).PostAsync("/api/catalog/suggestions/1/approve", Json(new { }))).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await As(f, role).PostAsync("/api/catalog/suggestions/1/reject", null)).StatusCode);
            }
        }

        [Fact]
        public async Task A_new_product_with_an_unknown_maker_barcode_waits_for_review_once_per_shop()
        {
            using var f = Build();
            Seed(f, Parle());
            var owner = As(f, "admin");
            await AddProduct(owner, Product("Lifebuoy Soap 100 g", Soap, "own-77"));
            await AddProduct(owner, Product("Loose Sugar", "SUGAR-1"));
            await AddProduct(owner, Product("Parle-G pack", Biscuit));

            var rows = await Waiting(f);
            var one = Assert.Single(rows.EnumerateArray());
            Assert.Equal(Soap, one.GetProperty("barcode").GetString());
            Assert.Equal("Lifebuoy Soap 100 g", one.GetProperty("name").GetString());
            Assert.Equal(45m, one.GetProperty("mrp").GetDecimal());
            Assert.Equal(1, one.GetProperty("fromTenantId").GetInt32());
            Assert.Equal("waiting", one.GetProperty("status").GetString());
            Assert.False(one.GetProperty("inCatalog").GetBoolean());
            Assert.False(one.TryGetProperty("sellingPrice", out _));
            Assert.False(one.TryGetProperty("costPrice", out _));

            // A second shop adding the same product makes a second row, with its shop name.
            var other = AddTenant(f, "Patel Kirana");
            await AddProduct(As(f, "admin", other.ToString()), Product("Lifebuoy 100g", Soap));
            rows = await Waiting(f);
            Assert.Equal(2, rows.GetArrayLength());
            // FIX02: the newest row comes first.
            Assert.Equal("Patel Kirana", rows[0].GetProperty("fromShop").GetString());
            Assert.Equal("Lifebuoy 100g", rows[0].GetProperty("name").GetString());
            Assert.Equal("Lifebuoy Soap 100 g", rows[1].GetProperty("name").GetString());

            Assert.Equal(HttpStatusCode.BadRequest, (await Platform(f).GetAsync("/api/catalog/suggestions?status=maybe")).StatusCode);
        }

        [Fact]
        public async Task Approving_puts_the_product_in_the_catalog_for_every_shop_and_answers_the_duplicates()
        {
            using var f = Build();
            var other = AddTenant(f, "Patel Kirana");
            await AddProduct(As(f, "admin"), Product("Lifebuoy Soap 100 g", Soap));
            await AddProduct(As(f, "admin", other.ToString()), Product("Lifebuoy 100g", Soap));
            // FIX02: the list is newest first, so pick the first shop's row by its name.
            var first = (await Waiting(f)).EnumerateArray().Single(r => r.GetProperty("name").GetString() == "Lifebuoy Soap 100 g").GetProperty("id").GetInt32();
            var platform = Platform(f);

            var bad = await Read(await platform.PostAsync($"/api/catalog/suggestions/{first}/approve", Json(new { gstRate = 7m })), HttpStatusCode.BadRequest);
            Assert.Contains("GST", bad.GetProperty("message").GetString());
            Assert.Equal(HttpStatusCode.BadRequest, (await platform.PostAsync($"/api/catalog/suggestions/{first}/approve", Json(new { hsn = "34A1" }))).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await platform.PostAsync($"/api/catalog/suggestions/{first}/approve", Json(new { mrp = -1m }))).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await platform.PostAsync($"/api/catalog/suggestions/{first}/approve", Json(new { unit = "box" }))).StatusCode);

            var approved = await Read(await platform.PostAsync($"/api/catalog/suggestions/{first}/approve",
                Json(new { brand = "Lifebuoy", packSize = "100 g", category = "Soaps" })), HttpStatusCode.OK);
            Assert.Equal("Lifebuoy Soap 100 g", approved.GetProperty("name").GetString());
            Assert.Equal(45m, approved.GetProperty("lastMrp").GetDecimal());

            Assert.Equal(0, (await Waiting(f)).GetArrayLength());
            var done = await Read(await platform.GetAsync("/api/catalog/suggestions?status=approved"), HttpStatusCode.OK);
            Assert.Equal(2, done.GetArrayLength());
            Assert.All(done.EnumerateArray(), r => Assert.True(r.GetProperty("inCatalog").GetBoolean()));

            var seen = await Read(await As(f, "manager", other.ToString()).GetAsync("/api/catalog/barcode/" + Soap), HttpStatusCode.OK);
            Assert.Equal("Lifebuoy", seen.GetProperty("brand").GetString());
            Assert.Equal("Soaps", seen.GetProperty("category").GetString());

            Assert.Equal(HttpStatusCode.Conflict, (await platform.PostAsync($"/api/catalog/suggestions/{first}/approve", Json(new { }))).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await platform.PostAsync("/api/catalog/suggestions/9999/approve", Json(new { }))).StatusCode);

            // Once in the catalog, a new shop product with that barcode makes no new suggestion.
            var third = AddTenant(f, "Shah Stores");
            await AddProduct(As(f, "admin", third.ToString()), Product("Lifebuoy", Soap));
            Assert.Equal(0, (await Waiting(f)).GetArrayLength());
        }

        [Fact]
        public async Task Rejecting_keeps_the_product_out_of_the_catalog()
        {
            using var f = Build();
            await AddProduct(As(f, "admin"), Product("Wagh Bakri Tea 250 g", Tea));
            var id = (await Waiting(f)).EnumerateArray().Single().GetProperty("id").GetInt32();
            var platform = Platform(f);

            Assert.Equal(HttpStatusCode.NoContent, (await platform.PostAsync($"/api/catalog/suggestions/{id}/reject", null)).StatusCode);
            Assert.Equal(HttpStatusCode.Conflict, (await platform.PostAsync($"/api/catalog/suggestions/{id}/reject", null)).StatusCode);
            Assert.Equal(HttpStatusCode.Conflict, (await platform.PostAsync($"/api/catalog/suggestions/{id}/approve", Json(new { }))).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await platform.PostAsync("/api/catalog/suggestions/9999/reject", null)).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "manager").GetAsync("/api/catalog/barcode/" + Tea)).StatusCode);
            var rejected = await Read(await platform.GetAsync("/api/catalog/suggestions?status=rejected"), HttpStatusCode.OK);
            Assert.Single(rejected.EnumerateArray());
        }
    }
}
