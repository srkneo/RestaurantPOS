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
    // P6-06c (Mahesh, 15 Dec 2026): the platform owner fills the shared catalog in bulk from Open Food Facts. New barcodes
    // are added, earlier Open Food Facts rows refreshed, rows approved from shops or typed by the platform owner kept.
    public class RetailCatalogImportTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string Noodles = "8900000001019";
        private const string Biscuit = "8900000001026";
        private const string Soap = "8900000001033";
        private const string Tea = "8900000001040";
        private readonly WebApplicationFactory<Program> _factory;

        public RetailCatalogImportTests(WebApplicationFactory<Program> factory)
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

        private static void Seed(WebApplicationFactory<Program> f, params RetailCatalogItem[] items)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.RetailCatalogItems.AddRange(items);
            db.SaveChanges();
        }

        private static RetailCatalogItem Stored(WebApplicationFactory<Program> f, string barcode)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return db.RetailCatalogItems.AsNoTracking().Single(c => c.Barcode == barcode);
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response, HttpStatusCode expected)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.StatusCode == expected, $"expected {(int)expected}, got {(int)response.StatusCode}: {body}");
            using var doc = JsonDocument.Parse(body.Length == 0 ? "{}" : body);
            return doc.RootElement.Clone();
        }

        private static object Item(string barcode, string name, decimal gst = 5m, string? hsn = "1902", string? localName = null, decimal? mrp = null) => new
        {
            barcode, name, localName, brand = "Maggi", packSize = "70 g", unit = "pack", category = "Noodles, sauces and ready mixes", hsn, gstRate = gst, mrp,
        };

        private static object Body(params object[] items) => new { source = "off", items };

        // ---- Pure checks ----

        [Fact]
        public void Read_ChecksEachRow()
        {
            var ok = RetailCatalogImport.Read(1, new RetailCatalogImportItem(Noodles, " Maggi Masala Noodles 70 g ", null, "Maggi", "70 g", "PACK", null, "1902", 5m, 14.004m));
            Assert.Null(ok.Problem);
            Assert.Equal("Maggi Masala Noodles 70 g", ok.Item!.Name);
            Assert.Equal("pack", ok.Item.Unit);
            Assert.Equal(14m, ok.Item.LastMrp);
            Assert.Equal(RetailCatalogRules.FromOpenFoodFacts, ok.Item.Source);

            Assert.Equal("Row 2: 8900000001018 is not a valid 13-digit EAN barcode.",
                RetailCatalogImport.Read(2, new RetailCatalogImportItem("8900000001018", "X", null, null, null, null, null, null, 5m, null)).Problem);
            Assert.Equal("Row 3: no barcode is not a valid 13-digit EAN barcode.",
                RetailCatalogImport.Read(3, new RetailCatalogImportItem(" ", "X", null, null, null, null, null, null, 5m, null)).Problem);
            Assert.Equal($"Row 4 ({Noodles}): the GST rate is missing.",
                RetailCatalogImport.Read(4, new RetailCatalogImportItem(Noodles, "X", null, null, null, null, null, null, null, null)).Problem);
            Assert.Equal($"Row 5 ({Noodles}): GST rate must be one of the GST slabs.",
                RetailCatalogImport.Read(5, new RetailCatalogImportItem(Noodles, "X", null, null, null, null, null, null, 7m, null)).Problem);
            Assert.Equal($"Row 6 ({Noodles}): HSN must be 4, 6 or 8 digits.",
                RetailCatalogImport.Read(6, new RetailCatalogImportItem(Noodles, "X", null, null, null, null, null, "19A2", 5m, null)).Problem);
            Assert.Equal($"Row 7 ({Noodles}): Name must be 1 to 200 characters.",
                RetailCatalogImport.Read(7, new RetailCatalogImportItem(Noodles, "", null, null, null, null, null, null, 5m, null)).Problem);
            Assert.Equal("Row 8: empty.", RetailCatalogImport.Read(8, null).Problem);
        }

        [Fact]
        public void Check_RefusesBadRequests()
        {
            Assert.Equal("Send at least one product.", RetailCatalogImport.Check(null));
            Assert.Equal("Send at least one product.", RetailCatalogImport.Check(new RetailCatalogImportRequest("off", new List<RetailCatalogImportItem>())));
            Assert.Equal("Only Open Food Facts imports are supported (source \"off\").",
                RetailCatalogImport.Check(new RetailCatalogImportRequest("shop", new List<RetailCatalogImportItem> { new(Noodles, "X", null, null, null, null, null, null, 5m, null) })));
            var many = Enumerable.Range(0, RetailCatalogImport.MaxItems + 1).Select(_ => new RetailCatalogImportItem(Noodles, "X", null, null, null, null, null, null, 5m, null)).ToList();
            Assert.Equal("Send at most 1000 products at a time.", RetailCatalogImport.Check(new RetailCatalogImportRequest("off", many)));
        }

        // ---- Through the API ----

        [Fact]
        public async Task Import_AddsRefreshesAndKeeps()
        {
            var f = Build();
            Seed(f,
                new RetailCatalogItem { Barcode = Biscuit, Name = "Old OFF name", LocalName = "પારલે", Unit = "pack", GstRate = 18m, LastMrp = 10m, MrpSeenOn = new DateOnly(2026, 1, 1), Source = RetailCatalogRules.FromOpenFoodFacts },
                new RetailCatalogItem { Barcode = Soap, Name = "Checked soap name", Unit = "piece", GstRate = 5m, Source = RetailCatalogRules.FromShop },
                new RetailCatalogItem { Barcode = Tea, Name = "Typed tea name", Unit = "pack", GstRate = 5m });

            var result = await Read(await Platform(f).PostAsync("/api/catalog/import", Json(Body(
                Item(Noodles, "Maggi Masala Noodles 70 g", localName: "મેગી મસાલા નૂડલ્સ 70 ગ્રામ"),
                Item(Biscuit, "Parle-G Biscuits 100 g", hsn: "1905"),
                Item(Soap, "OFF soap name"),
                Item(Tea, "OFF tea name"),
                Item(Noodles, "Maggi again"),
                Item("123", "Bad code")))), HttpStatusCode.OK);

            Assert.Equal(1, result.GetProperty("added").GetInt32());
            Assert.Equal(1, result.GetProperty("updated").GetInt32());
            Assert.Equal(2, result.GetProperty("kept").GetInt32());
            Assert.Equal(2, result.GetProperty("rejected").GetInt32());
            Assert.Equal(new[]
            {
                $"Row 5: barcode {Noodles} is in the file twice; the first row is used.",
                "Row 6: 123 is not a valid 13-digit EAN barcode.",
            }, result.GetProperty("problems").EnumerateArray().Select(p => p.GetString()).ToArray());

            var noodles = Stored(f, Noodles);
            Assert.Equal("Maggi Masala Noodles 70 g", noodles.Name);
            Assert.Equal("મેગી મસાલા નૂડલ્સ 70 ગ્રામ", noodles.LocalName);
            Assert.Equal(RetailCatalogRules.FromOpenFoodFacts, noodles.Source);
            Assert.Null(noodles.LastMrp);

            // Refreshed, but the Gujarati name and the last MRP the import does not have are kept.
            var biscuit = Stored(f, Biscuit);
            Assert.Equal("Parle-G Biscuits 100 g", biscuit.Name);
            Assert.Equal("પારલે", biscuit.LocalName);
            Assert.Equal(5m, biscuit.GstRate);
            Assert.Equal("1905", biscuit.Hsn);
            Assert.Equal(10m, biscuit.LastMrp);

            Assert.Equal("Checked soap name", Stored(f, Soap).Name);
            Assert.Equal("Typed tea name", Stored(f, Tea).Name);
            Assert.Equal(RetailCatalogRules.FromPlatform, Stored(f, Tea).Source);

            // Shops find the new row, marked as Open Food Facts data.
            var found = await Read(await As(f, "admin").GetAsync($"/api/catalog/barcode/{Noodles}"), HttpStatusCode.OK);
            Assert.Equal("off", found.GetProperty("source").GetString());
            Assert.Equal("platform", (await Read(await As(f, "admin").GetAsync($"/api/catalog/barcode/{Tea}"), HttpStatusCode.OK)).GetProperty("source").GetString());
        }

        [Fact]
        public async Task Approve_MarksTheRowAsCheckedSoImportsKeepIt()
        {
            var f = Build();
            Seed(f, new RetailCatalogItem { Barcode = Biscuit, Name = "OFF biscuit", Unit = "pack", GstRate = 5m, Source = RetailCatalogRules.FromOpenFoodFacts });
            await Read(await As(f, "admin").PostAsync("/api/retail/products", Json(new
            {
                name = "Parle-G 100 g", hsn = "1905", gstRate = 5m, mrp = 10m, sellingPrice = 10m, unit = "pack", barcodes = new[] { Soap },
            })), HttpStatusCode.Created);
            var waiting = await Read(await Platform(f).GetAsync("/api/catalog/suggestions"), HttpStatusCode.OK);
            var id = waiting.EnumerateArray().Single(s => s.GetProperty("barcode").GetString() == Soap).GetProperty("id").GetInt32();
            var approved = await Read(await Platform(f).PostAsync($"/api/catalog/suggestions/{id}/approve", Json(new { })), HttpStatusCode.OK);
            Assert.Equal("shop", approved.GetProperty("source").GetString());

            var result = await Read(await Platform(f).PostAsync("/api/catalog/import", Json(Body(Item(Soap, "OFF name for it")))), HttpStatusCode.OK);
            Assert.Equal(1, result.GetProperty("kept").GetInt32());
            Assert.Equal("Parle-G 100 g", Stored(f, Soap).Name);
        }

        [Fact]
        public async Task Import_IsOnlyForThePlatformOwner()
        {
            var f = Build();
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "admin").PostAsync("/api/catalog/import", Json(Body(Item(Noodles, "X"))))).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "manager").PostAsync("/api/catalog/import", Json(Body(Item(Noodles, "X"))))).StatusCode);
            var empty = await Read(await Platform(f).PostAsync("/api/catalog/import", Json(new { source = "off", items = Array.Empty<object>() })), HttpStatusCode.BadRequest);
            Assert.Equal("Send at least one product.", empty.GetProperty("message").GetString());
            var source = await Read(await Platform(f).PostAsync("/api/catalog/import", Json(new { source = "web", items = new[] { Item(Noodles, "X") } })), HttpStatusCode.BadRequest);
            Assert.Equal("Only Open Food Facts imports are supported (source \"off\").", source.GetProperty("message").GetString());
            using var scope = f.Services.CreateScope();
            Assert.Empty(scope.ServiceProvider.GetRequiredService<AppDbContext>().RetailCatalogItems);
        }
    }
}
