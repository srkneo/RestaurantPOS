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
    // P6-06a (Mahesh, 15 Dec 2026): the starter list of grocery products (added by group, switched off until the prices are
    // checked), the price sheet (CSV for Excel, all rows checked before any change) and the grocery demo data.
    public class RetailStarterTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailStarterTests(WebApplicationFactory<Program> factory)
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
            client.DefaultRequestHeaders.Add("X-Test-User", $"{role}-1");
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

        private static int CountIn(string group) => RetailStarterCatalog.In(group).Count();

        private static async Task<int> CreateTenant(WebApplicationFactory<Program> f, string type)
        {
            var created = await As(f, "platform", "0").PostAsync("/api/platform/tenants", Json(new
            {
                restaurantName = $"Starter {type}", outletName = "Main", ownerName = "Demo Owner", ownerEmail = $"starter.{type}@test.local",
                ownerPassword = "Owner#2026x", outletType = type,
            }));
            return (await Read(created, HttpStatusCode.Created)).GetProperty("id").GetInt32();
        }

        [Fact]
        public void The_starter_list_is_complete_and_every_product_would_pass_the_product_checks()
        {
            Assert.Equal(15, RetailStarterCatalog.Groups.Count);
            Assert.True(RetailStarterCatalog.Items.Count >= 250, $"only {RetailStarterCatalog.Items.Count} starter products");
            Assert.Equal(RetailStarterCatalog.Groups.Count, RetailStarterCatalog.Groups.Select(g => g.Key).Distinct().Count());
            foreach (var group in RetailStarterCatalog.Groups)
            {
                Assert.True(CountIn(group.Key) >= 5, $"{group.Name} has only {CountIn(group.Key)} products");
                Assert.True(group.Name.Length <= 60);
            }
            var names = RetailStarterCatalog.Items.Select(i => i.Name.ToLowerInvariant()).ToList();
            Assert.Equal(names.Count, names.Distinct().Count());
            foreach (var item in RetailStarterCatalog.Items)
            {
                Assert.NotNull(RetailStarterCatalog.GroupOf(item.Group));
                Assert.Null(RetailRules.Check(item.Name, item.LocalName, null, item.Hsn, item.GstRate, item.Mrp, item.Mrp, null, item.Unit, Array.Empty<string>()));
                // Every local name is in Gujarati script.
                Assert.Contains(item.LocalName, c => c >= '઀' && c <= '૿');
                Assert.True(item.Brand is null or { Length: <= 100 });
                // Demo prices never pass the MRP.
                Assert.InRange(RetailStarter.SamplePrice(item), 0.01m, item.Mrp);
            }
            // Loose items are sold by kg or litre and carry no brand.
            Assert.All(RetailStarterCatalog.Items.Where(i => RetailRules.IsLoose(i.Unit)), i => Assert.Contains("loose", i.Name));
        }

        [Fact]
        public void Sample_prices_are_five_percent_under_the_mrp_in_rupees_and_a_group_must_be_known()
        {
            RetailStarterItem Item(string unit, decimal mrp) => new("staples", "X", "ક", null, unit, null, 5m, mrp);
            Assert.Equal(304m, RetailStarter.SamplePrice(Item("pack", 320m)));
            Assert.Equal(19m, RetailStarter.SamplePrice(Item("pack", 20m)));
            Assert.Equal(15m, RetailStarter.SamplePrice(Item("pack", 15m)));
            Assert.Equal(160m, RetailStarter.SamplePrice(Item("kg", 160m)));

            Assert.Null(RetailStarter.Check(new RetailStarterImportRequest(new List<string> { "dal", " oil " })));
            // Negative: nothing picked, or a group the list does not have.
            Assert.Equal("Pick at least one group of products.", RetailStarter.Check(null));
            Assert.Equal("Pick at least one group of products.", RetailStarter.Check(new RetailStarterImportRequest(new List<string> { " " })));
            Assert.Equal("There is no group of starter products called toys.", RetailStarter.Check(new RetailStarterImportRequest(new List<string> { "dal", "toys" })));
        }

        [Fact]
        public void The_price_sheet_reads_what_excel_saves()
        {
            var rows = RetailPriceSheet.Parse("﻿Id,Name,MRP\r\n1,\"Kellogg's Corn Flakes, 475 g\",210\r\n2,\"Say \"\"hi\"\"\",5\r\n\r\n");
            Assert.Equal(3, rows.Count);
            Assert.Equal(new[] { "1", "Kellogg's Corn Flakes, 475 g", "210" }, rows[1]);
            Assert.Equal("Say \"hi\"", rows[2][1]);
            var semi = RetailPriceSheet.Parse("Id;MRP;Selling price;On sale\n7;1,450.00;1400;YES\n");
            Assert.Equal(new[] { "7", "1,450.00", "1400", "YES" }, semi[1]);
            Assert.Equal("\"a,b\"", RetailPriceSheet.Field("a,b"));
            Assert.Equal("plain", RetailPriceSheet.Field("plain"));

            var (good, errors, problem) = RetailPriceSheet.Read("Id;MRP;Selling price;On sale\n7;₹1,450.00;1400;YES\n8;28;25;no\n");
            Assert.Null(problem);
            Assert.Empty(errors);
            Assert.Equal(new RetailPriceSheetRow(2, 7, 1450m, 1400m, null, true), good[0]);
            Assert.Equal(new RetailPriceSheetRow(3, 8, 28m, 25m, null, false), good[1]);
        }

        [Fact]
        public void A_bad_price_sheet_says_which_rows_are_wrong()
        {
            Assert.Equal("The file is empty. Download the price sheet, fill it in Excel and upload it again.", RetailPriceSheet.Read(" ").Problem);
            Assert.Equal("The first row must have the columns Id, MRP, Selling price and On sale, as in the downloaded sheet.",
                RetailPriceSheet.Read("Id,Name,Price\n1,Salt,25\n").Problem);
            Assert.Equal("The sheet has no products. Fill the rows under the first row.", RetailPriceSheet.Read(RetailPriceSheet.Header + "\n").Problem);

            var sheet = RetailPriceSheet.Header + "\n"
                + "1,Salt,,,pack,0,28,30,,yes\n"       // selling above MRP
                + "2,Rice,,,pack,5,0,0,,yes\n"         // no MRP
                + "3,Dal,,,kg,0,160,150,-2,yes\n"      // cost below 0
                + "4,Oil,,,piece,5,190,185,,maybe\n"   // on sale not yes or no
                + "abc,Tea,,,pack,5,290,280,,yes\n"    // not an id
                + "5,Ghee,,,piece,5,650,640,600,yes\n" // good
                + "5,Ghee,,,piece,5,650,640,600,yes\n" // twice
                + "6,Soap,,,piece,5,40,1.2.3,,no\n";   // not a number
            var (rows, errors, problem) = RetailPriceSheet.Read(sheet);
            Assert.Null(problem);
            Assert.Single(rows);
            Assert.Equal(new[]
            {
                "Row 2: The selling price cannot be more than the MRP.",
                "Row 3: Enter the MRP (more than 0).",
                "Row 4: The cost price cannot be below 0.",
                "Row 5: On sale must be yes or no.",
                "Row 6: The Id must be the number from the downloaded sheet.",
                "Row 8: Product 5 is in the sheet twice.",
                "Row 9: Enter the selling price (more than 0).",
            }, errors.Select(e => e.ToString()));
        }

        [Fact]
        public async Task The_owner_adds_starter_groups_once_and_they_wait_off_sale()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var groups = await Read(await owner.GetAsync("/api/retail/starter"));
            Assert.Equal(15, groups.GetArrayLength());
            var dal = groups.EnumerateArray().First(g => g.GetProperty("key").GetString() == "dal");
            Assert.Equal("Dal and pulses", dal.GetProperty("name").GetString());
            Assert.Equal(CountIn("dal"), dal.GetProperty("items").GetInt32());
            Assert.Equal(0, dal.GetProperty("added").GetInt32());

            var items = await Read(await owner.GetAsync("/api/retail/starter/dal"));
            Assert.Contains(items.EnumerateArray(), i => i.GetProperty("name").GetString() == "Toor dal loose" && i.GetProperty("localName").GetString() == "તુવેર દાળ છૂટી");

            var added = await Read(await owner.PostAsync("/api/retail/starter/import", Json(new { groups = new[] { "dal", "oil" } })));
            Assert.Equal(CountIn("dal") + CountIn("oil"), added.GetProperty("added").GetInt32());
            Assert.Equal(0, added.GetProperty("skipped").GetInt32());

            // Twice adds nothing; a group already partly there adds only what is missing.
            var again = await Read(await owner.PostAsync("/api/retail/starter/import", Json(new { groups = new[] { "dal" } })));
            Assert.Equal(0, again.GetProperty("added").GetInt32());
            Assert.Equal(CountIn("dal"), again.GetProperty("skipped").GetInt32());
            groups = await Read(await owner.GetAsync("/api/retail/starter"));
            Assert.Equal(CountIn("dal"), groups.EnumerateArray().First(g => g.GetProperty("key").GetString() == "dal").GetProperty("added").GetInt32());

            // Off sale at the sample MRP: the owner sees them, the counter does not.
            var all = await Read(await owner.GetAsync("/api/retail/products?all=true&q=Toor%20dal%20loose"));
            var toor = all.EnumerateArray().Single();
            Assert.False(toor.GetProperty("isActive").GetBoolean());
            Assert.Equal(160m, toor.GetProperty("mrp").GetDecimal());
            Assert.Equal("kg", toor.GetProperty("unit").GetString());
            Assert.Equal("Dal and pulses", toor.GetProperty("category").GetString());
            Assert.Equal("0713", toor.GetProperty("hsn").GetString());
            Assert.Equal(0, (await Read(await As(f, "cashier").GetAsync("/api/retail/products?q=Toor%20dal"))).GetArrayLength());
        }

        [Fact]
        public async Task Starter_products_are_for_owners_and_managers_with_a_known_group()
        {
            using var f = Build();
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").GetAsync("/api/retail/starter")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").PostAsync("/api/retail/starter/import", Json(new { groups = new[] { "dal" } }))).StatusCode);
            var manager = As(f, "manager");
            Assert.Equal("Pick at least one group of products.", await Message(await manager.PostAsync("/api/retail/starter/import", Json(new { groups = Array.Empty<string>() })), HttpStatusCode.BadRequest));
            Assert.Equal("There is no group of starter products called toys.", await Message(await manager.PostAsync("/api/retail/starter/import", Json(new { groups = new[] { "toys" } })), HttpStatusCode.BadRequest));
            Assert.Equal(HttpStatusCode.NotFound, (await manager.GetAsync("/api/retail/starter/toys")).StatusCode);
            Assert.Equal(0, (await Read(await manager.GetAsync("/api/retail/products?all=true"))).GetArrayLength());
        }

        [Fact]
        public async Task The_price_sheet_puts_checked_products_on_sale_and_a_bad_sheet_changes_nothing()
        {
            using var f = Build();
            var owner = As(f, "admin");
            await Read(await owner.PostAsync("/api/retail/starter/import", Json(new { groups = new[] { "dal" } })));

            var download = await owner.GetAsync("/api/retail/products/price-sheet.csv?waiting=true");
            Assert.Equal(HttpStatusCode.OK, download.StatusCode);
            Assert.Equal("text/csv", download.Content.Headers.ContentType!.MediaType);
            var bytes = await download.Content.ReadAsByteArrayAsync();
            Assert.Equal(new byte[] { 0xEF, 0xBB, 0xBF }, bytes.Take(3).ToArray());
            var text = Encoding.UTF8.GetString(bytes[3..]);
            var lines = text.TrimEnd('\n').Split('\n');
            Assert.Equal(RetailPriceSheet.Header, lines[0]);
            Assert.Equal(CountIn("dal") + 1, lines.Length);
            var toorLine = lines.Single(l => l.Contains(",Toor dal loose,"));
            Assert.Contains("તુવેર દાળ છૂટી", toorLine);
            Assert.EndsWith(",160.00,160.00,,no", toorLine);
            var toorId = toorLine.Split(',')[0];

            // The owner fills Toor dal: ₹150 a kg, cost ₹130, on sale.
            var sheet = RetailPriceSheet.Header + "\n" + $"{toorId},Toor dal loose,,Dal and pulses,kg,0,160,150,130,yes\n";
            var done = await Read(await owner.PostAsync("/api/retail/products/price-sheet", Json(new { csv = sheet })));
            Assert.Equal(1, done.GetProperty("updated").GetInt32());
            Assert.Equal(1, done.GetProperty("onSale").GetInt32());
            var counter = await Read(await As(f, "cashier").GetAsync("/api/retail/products?q=Toor%20dal%20loose"));
            Assert.Equal(150m, counter.EnumerateArray().Single().GetProperty("sellingPrice").GetDecimal());

            // Negative: one row above the MRP and an id of no product: nothing changes, both rows are named.
            var bad = RetailPriceSheet.Header + "\n" + $"{toorId},Toor dal loose,,,kg,0,160,170,,yes\n" + "99999,Ghost,,,kg,0,10,9,,yes\n";
            var refused = await Read(await owner.PostAsync("/api/retail/products/price-sheet", Json(new { csv = bad })), HttpStatusCode.BadRequest);
            Assert.Equal("Nothing was changed. Fix these rows and upload the sheet again.", refused.GetProperty("message").GetString());
            Assert.Equal(new[] { "Row 2: The selling price cannot be more than the MRP.", "Row 3: No product of this store has Id 99999." },
                refused.GetProperty("rows").EnumerateArray().Select(r => r.GetString()));
            counter = await Read(await As(f, "cashier").GetAsync("/api/retail/products?q=Toor%20dal%20loose"));
            Assert.Equal(150m, counter.EnumerateArray().Single().GetProperty("sellingPrice").GetDecimal());

            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").GetAsync("/api/retail/products/price-sheet.csv")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").PostAsync("/api/retail/products/price-sheet", Json(new { csv = sheet }))).StatusCode);
            Assert.Equal("The file is empty. Download the price sheet, fill it in Excel and upload it again.",
                await Message(await owner.PostAsync("/api/retail/products/price-sheet", Json(new { csv = "" })), HttpStatusCode.BadRequest));
        }

        [Fact]
        public async Task Grocery_demo_data_fills_an_empty_grocery_store_once_with_sample_prices()
        {
            using var f = Build();
            var tenantId = await CreateTenant(f, "grocery");
            var platform = As(f, "platform", "0");
            var filled = await Read(await platform.PostAsync($"/api/platform/tenants/{tenantId}/grocery-demo", Json(new { })));
            Assert.Equal(RetailStarterCatalog.Items.Count, filled.GetProperty("items").GetInt32());
            Assert.Equal(15, filled.GetProperty("categories").GetInt32());

            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var products = await db.RetailProducts.IgnoreQueryFilters().Where(p => p.TenantId == tenantId).ToListAsync();
                Assert.Equal(RetailStarterCatalog.Items.Count, products.Count);
                Assert.All(products, p => Assert.True(p.IsActive && p.SellingPrice <= p.Mrp));
                var salt = products.Single(p => p.Name == "Tata Salt 1 kg");
                Assert.Equal(28m, salt.Mrp);
                Assert.Equal(26m, salt.SellingPrice);
                Assert.Equal("ટાટા મીઠું 1 કિલો", salt.LocalName);
                // Another store gets none of them.
                Assert.False(await db.RetailProducts.IgnoreQueryFilters().AnyAsync(p => p.TenantId != tenantId && p.Name == "Tata Salt 1 kg"));
            }

            // Negative: only once, only for a grocery store, only the platform owner; the menu demo refuses a grocery store.
            Assert.Equal(HttpStatusCode.Conflict, (await platform.PostAsync($"/api/platform/tenants/{tenantId}/grocery-demo", Json(new { }))).StatusCode);
            var restaurant = await CreateTenant(f, "restaurant");
            Assert.Equal("Grocery demo data is only for a grocery store.",
                await Message(await platform.PostAsync($"/api/platform/tenants/{restaurant}/grocery-demo", Json(new { })), HttpStatusCode.BadRequest));
            Assert.Equal(HttpStatusCode.NotFound, (await platform.PostAsync("/api/platform/tenants/99999/grocery-demo", Json(new { }))).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "admin", tenantId.ToString()).PostAsync($"/api/platform/tenants/{tenantId}/grocery-demo", Json(new { }))).StatusCode);
            Assert.StartsWith("This is a grocery store.",
                await Message(await platform.PostAsync($"/api/platform/tenants/{tenantId}/demo", Json(new { })), HttpStatusCode.BadRequest));
        }
    }
}
