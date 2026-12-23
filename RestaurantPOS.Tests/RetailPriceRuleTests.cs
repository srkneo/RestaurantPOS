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
    // P6-05a (Mahesh, 15 Dec 2026): the owner's price rules: a fixed price or a percent off the MRP, for one product, a category
    // or a brand, between dates. Rules only lower prices, never above the MRP, and the bill uses the lowest.
    public class RetailPriceRuleTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailPriceRuleTests(WebApplicationFactory<Program> factory)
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

        private static readonly DateOnly Today = DateOnly.FromDateTime(DateTime.UtcNow);

        private static RetailProduct Lifebuoy() => new()
        {
            Id = 1, Name = "Lifebuoy Soap 100 g", Category = "Soap", Brand = "Lifebuoy", Hsn = "3401", GstRate = 18m, Mrp = 40m, SellingPrice = 38m,
        };

        private static RetailPriceRule Rule(int id, string name, string scope, string kind, decimal? price = null, decimal? percent = null,
            int? productId = null, string? category = null, string? brand = null) =>
            new() { Id = id, Name = name, Scope = scope, Kind = kind, Price = price, PercentOff = percent, RetailProductId = productId, Category = category, Brand = brand };

        private static RetailPriceRuleRequest Req(string scope = "product", string kind = "fixed", decimal? price = 36m, decimal? percent = null,
            DateOnly? startsOn = null, DateOnly? endsOn = null, bool? isActive = null, string? name = "Soap week", string? category = null, string? brand = null) =>
            new(name, scope, 1, category, brand, kind, price, percent, startsOn, endsOn, isActive);

        private static async Task<int> AddProduct(HttpClient owner, string name, string unit, decimal mrp, decimal price, string category, string brand, string shortCode) =>
            (await Read(await owner.PostAsync("/api/retail/products", Json(new
            {
                name, gstRate = 5m, mrp, sellingPrice = price, unit, category, brand, shortCode,
            })), HttpStatusCode.Created)).GetProperty("id").GetInt32();

        private static Task<HttpResponseMessage> AddRule(HttpClient owner, object body) => owner.PostAsync("/api/retail/price-rules", Json(body));

        [Fact]
        public void The_lowest_rule_below_the_selling_price_wins_and_never_passes_the_mrp()
        {
            var soap = Lifebuoy();
            var week = Rule(1, "Soap week", "category", "percent", percent: 8m, category: " soap ");
            var fixedPrice = Rule(2, "Lifebuoy 35", "product", "fixed", price: 35m, productId: 1);
            var small = Rule(3, "Lifebuoy 5%", "brand", "percent", percent: 5m, brand: "LIFEBUOY");
            Assert.Equal(36.80m, RetailPriceRules.PriceOf(week, soap));
            Assert.Equal(new RetailRulePrice(36.80m, "Soap week"), RetailPriceRules.Best(new[] { week, small }, soap));
            Assert.Equal(new RetailRulePrice(35m, "Lifebuoy 35"), RetailPriceRules.Best(new[] { week, fixedPrice, small }, soap));
            // Negative: 5% off the MRP is ₹38.00, not below the selling price, so it changes nothing; another category or brand
            // does not match; a fixed price above the MRP is held to the MRP.
            Assert.Null(RetailPriceRules.Best(new[] { small }, soap));
            Assert.Null(RetailPriceRules.Best(new[] { Rule(4, "Atta", "category", "percent", percent: 20m, category: "Atta") }, soap));
            Assert.Null(RetailPriceRules.Best(new[] { Rule(5, "Dove", "brand", "percent", percent: 20m, brand: "Dove") }, soap));
            Assert.Equal(40m, RetailPriceRules.PriceOf(Rule(6, "High", "product", "fixed", price: 45m, productId: 1), soap));
        }

        [Fact]
        public void A_rule_runs_only_between_its_days_and_while_it_is_on()
        {
            var rule = Rule(1, "Soap week", "category", "percent", percent: 8m, category: "Soap");
            Assert.Equal("on", RetailPriceRules.StateOf(rule, Today));
            rule.StartsOn = Today;
            rule.EndsOn = Today;
            Assert.Equal("on", RetailPriceRules.StateOf(rule, Today));
            rule.StartsOn = Today.AddDays(1);
            rule.EndsOn = null;
            Assert.Equal("later", RetailPriceRules.StateOf(rule, Today));
            rule.StartsOn = null;
            rule.EndsOn = Today.AddDays(-1);
            Assert.Equal("ended", RetailPriceRules.StateOf(rule, Today));
            rule.IsActive = false;
            Assert.Equal("off", RetailPriceRules.StateOf(rule, Today));
        }

        [Fact]
        public void The_bill_uses_the_rule_price_and_an_offer_comes_off_after_it()
        {
            var soap = Lifebuoy();
            var offers = new Dictionary<int, RetailOffer> { [1] = new RetailOffer { Name = "3 for 110", Kind = RetailOffer.Multi, RetailProductId = 1, Buy = 3, Price = 110m } };
            var sale = new RetailSale();
            RetailPricing.Fill(sale, new[] { new RetailPricedItem(soap, 3m, 36.80m, "Soap week") }, null, offers);
            var line = Assert.Single(sale.Lines);
            Assert.Equal(36.80m, line.Price);
            Assert.Equal(0.40m, line.OfferSaving);
            Assert.Equal(110m, line.Total);
            Assert.Equal(110m, sale.Total);
            Assert.Equal(10m, sale.Saving);
            Assert.Equal(38m, new RetailPricedItem(soap, 1m).Price);
        }

        [Fact]
        public void Bad_rules_are_refused()
        {
            var soap = Lifebuoy();
            Assert.Null(RetailPriceRules.Check(Req(), soap, Today));
            Assert.Null(RetailPriceRules.Check(Req("category", "percent", null, 8m, category: "Soap"), null, Today));
            // Negative cases.
            Assert.Equal("Enter a rule name of at most 60 characters.", RetailPriceRules.Check(Req(name: " "), soap, Today));
            Assert.Equal("Choose what the rule is for: one product, a category or a brand.", RetailPriceRules.Check(Req("shelf"), soap, Today));
            Assert.Equal("Choose a product that is on sale.", RetailPriceRules.Check(Req(), null, Today));
            Assert.Equal("Enter the category, at most 60 characters.", RetailPriceRules.Check(Req("category", "percent", null, 8m), null, Today));
            Assert.Equal("Enter the brand, at most 100 characters.", RetailPriceRules.Check(Req("brand", "percent", null, 8m), null, Today));
            Assert.Equal("A fixed price works for one product only. For a category or a brand, take a percent off the MRP.",
                RetailPriceRules.Check(Req("category", "fixed", 30m, category: "Soap"), null, Today));
            Assert.Equal("Enter the rule price (more than ₹0).", RetailPriceRules.Check(Req(price: 0m), soap, Today));
            Assert.Equal("The rule price can have at most 2 decimals.", RetailPriceRules.Check(Req(price: 36.555m), soap, Today));
            Assert.Equal("The rule price can't be more than the MRP of ₹40.00.", RetailPriceRules.Check(Req(price: 41m), soap, Today));
            Assert.Equal("The rule price must be below the selling price of ₹38.00. Rules only lower prices.", RetailPriceRules.Check(Req(price: 38m), soap, Today));
            Assert.Equal("Take more than 0% and at most 90% off the MRP.", RetailPriceRules.Check(Req(kind: "percent", price: null, percent: 0m), soap, Today));
            Assert.Equal("Take more than 0% and at most 90% off the MRP.", RetailPriceRules.Check(Req(kind: "percent", price: null, percent: 95m), soap, Today));
            Assert.Equal("Choose the kind of rule: a fixed price, or a percent off the MRP.", RetailPriceRules.Check(Req(kind: "free"), soap, Today));
            Assert.Equal("The last day can't be before the first day.", RetailPriceRules.Check(Req(startsOn: Today.AddDays(3), endsOn: Today.AddDays(1)), soap, Today));
            Assert.Equal("The last day has already passed. Pick today or a later day, or switch the rule off.",
                RetailPriceRules.Check(Req(endsOn: Today.AddDays(-1)), soap, Today));
            // Switching a rule off is always allowed, even when its price is no longer below the selling price or its days have passed.
            Assert.Null(RetailPriceRules.Check(Req(price: 38m, endsOn: Today.AddDays(-1), isActive: false), soap, Today));
        }

        [Fact]
        public async Task Owner_rules_set_todays_price_at_the_counter_and_on_the_bill()
        {
            using var f = Build();
            var owner = As(f, "admin", "owner-1", "Owner");
            var cashier = As(f, "cashier", "cashier-1", "Asha");
            var lifebuoy = await AddProduct(owner, "Lifebuoy Soap 100 g", "piece", 40m, 38m, "Soap", "Lifebuoy", "LB1");
            var dove = await AddProduct(owner, "Dove Soap 75 g", "piece", 60m, 58m, "Soap", "Dove", "DV1");
            var atta = await AddProduct(owner, "Aashirvaad Atta 5 kg", "pack", 310m, 289m, "Atta", "Aashirvaad", "AT5");

            var week = await Read(await AddRule(owner, new { name = "Soap week", scope = "category", category = "Soap", kind = "percent", percent = 8m }), HttpStatusCode.Created);
            Assert.Equal("on", week.GetProperty("state").GetString());
            Assert.Equal(2, week.GetProperty("products").GetInt32());
            await Read(await AddRule(owner, new { name = "Atta deal", scope = "product", productId = atta, kind = "fixed", price = 279m }), HttpStatusCode.Created);
            await Read(await AddRule(owner, new { name = "Lifebuoy 5%", scope = "brand", brand = "Lifebuoy", kind = "percent", percent = 5m }), HttpStatusCode.Created);
            var later = await Read(await AddRule(owner, new
            {
                name = "Diwali atta", scope = "category", category = "Atta", kind = "percent", percent = 15m, startsOn = Today.AddDays(5).ToString("yyyy-MM-dd"),
            }), HttpStatusCode.Created);
            Assert.Equal("later", later.GetProperty("state").GetString());

            // The counter sees today's price on a scan and in the search; the product keeps its own selling price.
            var scanned = await Read(await cashier.GetAsync("/api/retail/products/code/LB1"));
            Assert.Equal(36.80m, scanned.GetProperty("todayPrice").GetDecimal());
            Assert.Equal("Soap week", scanned.GetProperty("priceRule").GetString());
            Assert.Equal(38m, scanned.GetProperty("sellingPrice").GetDecimal());
            Assert.Equal("Soap", scanned.GetProperty("category").GetString());
            var found = await Read(await cashier.GetAsync("/api/retail/products?q=dove"));
            Assert.Equal(55.20m, found[0].GetProperty("todayPrice").GetDecimal());

            // The bill: 3 Lifebuoy at ₹36.80, 1 Dove at ₹55.20, 2 atta at ₹279 = ₹723.60, rounded to ₹724; the Diwali rule waits.
            var cart = new[] { new { productId = lifebuoy, quantity = 3m }, new { productId = dove, quantity = 1m }, new { productId = atta, quantity = 2m } };
            var quote = await Read(await cashier.PostAsync("/api/retail/sales/quote", Json(new { lines = cart })));
            Assert.Equal(new[] { 36.80m, 55.20m, 279m }, quote.GetProperty("lines").EnumerateArray().Select(l => l.GetProperty("price").GetDecimal()).ToArray());
            Assert.Equal(724m, quote.GetProperty("total").GetDecimal());
            Assert.Equal(76m, quote.GetProperty("saving").GetDecimal());
            var paid = await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = cart, cash = 800m })));
            Assert.Equal(76m, paid.GetProperty("change").GetDecimal());

            // The owner's list: rules on today first, then the ones that start later.
            var rules = await Read(await owner.GetAsync("/api/retail/price-rules"));
            Assert.Equal(new[] { "Atta deal", "Lifebuoy 5%", "Soap week", "Diwali atta" }, rules.EnumerateArray().Select(r => r.GetProperty("name").GetString()).ToArray());
            var groups = await Read(await owner.GetAsync("/api/retail/price-rules/groups"));
            Assert.Equal(new[] { "Atta", "Soap" }, groups.GetProperty("categories").EnumerateArray().Select(c => c.GetString()).ToArray());
            Assert.Equal(new[] { "Aashirvaad", "Dove", "Lifebuoy" }, groups.GetProperty("brands").EnumerateArray().Select(c => c.GetString()).ToArray());

            // Switching the soap rule off ends it for new bills; the paid bill keeps its prices.
            var off = await Read(await owner.PutAsync($"/api/retail/price-rules/{week.GetProperty("id").GetInt32()}",
                Json(new { name = "Soap week", scope = "category", category = "Soap", kind = "percent", percent = 8m, isActive = false })));
            Assert.Equal("off", off.GetProperty("state").GetString());
            Assert.Equal(3, (await Read(await owner.GetAsync("/api/retail/price-rules"))).GetArrayLength());
            Assert.Equal(4, (await Read(await owner.GetAsync("/api/retail/price-rules?all=true"))).GetArrayLength());
            var after = await Read(await cashier.GetAsync("/api/retail/products/code/LB1"));
            Assert.Equal(JsonValueKind.Null, after.GetProperty("todayPrice").ValueKind);
            var again = await Read(await cashier.GetAsync($"/api/retail/sales/{paid.GetProperty("id").GetInt32()}"));
            Assert.Equal(36.80m, again.GetProperty("lines")[0].GetProperty("price").GetDecimal());
        }

        [Fact]
        public async Task Cashiers_cannot_see_or_change_rules_and_bad_rules_are_refused()
        {
            using var f = Build();
            var owner = As(f, "admin", "owner-1", "Owner");
            var cashier = As(f, "cashier", "cashier-1", "Asha");
            var lifebuoy = await AddProduct(owner, "Lifebuoy Soap 100 g", "piece", 40m, 38m, "Soap", "Lifebuoy", "LB1");

            // Negative: a cashier cannot list or add rules.
            Assert.Equal(HttpStatusCode.Forbidden, (await cashier.GetAsync("/api/retail/price-rules")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await AddRule(cashier, new { name = "Mine", scope = "product", productId = lifebuoy, kind = "fixed", price = 30m })).StatusCode);
            // Negative: rules that would raise a price, or a fixed price for a whole category, are refused.
            Assert.Equal("The rule price must be below the selling price of ₹38.00. Rules only lower prices.",
                await Message(await AddRule(owner, new { name = "Up", scope = "product", productId = lifebuoy, kind = "fixed", price = 39m }), HttpStatusCode.BadRequest));
            Assert.Equal("A fixed price works for one product only. For a category or a brand, take a percent off the MRP.",
                await Message(await AddRule(owner, new { name = "Soaps 30", scope = "category", category = "Soap", kind = "fixed", price = 30m }), HttpStatusCode.BadRequest));
            Assert.Equal("Choose a product that is on sale.",
                await Message(await AddRule(owner, new { name = "Ghost", scope = "product", productId = 9999, kind = "fixed", price = 10m }), HttpStatusCode.BadRequest));
            Assert.Equal(HttpStatusCode.NotFound, (await owner.PutAsync("/api/retail/price-rules/9999",
                Json(new { name = "Soap week", scope = "category", category = "Soap", kind = "percent", percent = 8m }))).StatusCode);
            // Negative: a category or brand longer than the product form allows.
            Assert.Equal("The category can have at most 60 characters.", await Message(await owner.PostAsync("/api/retail/products",
                Json(new { name = "Long", gstRate = 5m, mrp = 10m, sellingPrice = 10m, unit = "piece", category = new string('c', 61) })), HttpStatusCode.BadRequest));
            Assert.Equal("The brand can have at most 100 characters.", await Message(await owner.PostAsync("/api/retail/products",
                Json(new { name = "Long", gstRate = 5m, mrp = 10m, sellingPrice = 10m, unit = "piece", brand = new string('b', 101) })), HttpStatusCode.BadRequest));
            Assert.Empty((await Read(await owner.GetAsync("/api/retail/price-rules?all=true"))).EnumerateArray());
        }
    }
}
