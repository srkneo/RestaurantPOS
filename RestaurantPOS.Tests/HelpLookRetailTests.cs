using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Help;
using POSSystem.Platform;
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // HELP3 for a grocery shop: bills, bills on hold, products, prices, stock and what was taken off a bill.
    public class HelpLookRetailTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public HelpLookRetailTests(WebApplicationFactory<Program> factory)
        {
            var dbName = Guid.NewGuid().ToString();
            _factory = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
            }));
        }

        private HttpClient As(string role)
        {
            var client = _factory.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-User", "u-" + role);
            client.DefaultRequestHeaders.Add("X-Test-Name", role == "cashier" ? "Kiran" : "Owner");
            return client;
        }

        private async Task<HelpLookDto> Look(string path, string role = "admin") => (await As(role).GetFromJsonAsync<HelpLookDto>("/api/help/look/" + path))!;

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.IsSuccessStatusCode, $"{(int)response.StatusCode}: {body}");
            return JsonDocument.Parse(body).RootElement.Clone();
        }

        private async Task<int> Product(string name, decimal price, string unit = "piece", string? localName = null, string? shortCode = null, decimal? mrp = null) =>
            (await Read(await As("admin").PostAsJsonAsync("/api/retail/products", new { name, localName, shortCode, hsn = "1701", gstRate = 5m, mrp = mrp ?? price, sellingPrice = price, unit }))).GetProperty("id").GetInt32();

        private async Task<JsonElement> Sell(int product, decimal quantity, bool hold = false, string? holdName = null, int? discountId = null, decimal cash = 1000m) =>
            await Read(await As("cashier").PostAsJsonAsync("/api/retail/sales", new { lines = new[] { new { productId = product, quantity } }, hold, holdName, discountId, cash = hold ? (decimal?)null : cash }));

        private static LookFact Fact(HelpLookDto said, string key) => Assert.Single(said.Facts!, f => f.Key == key);

        [Fact]
        public async Task A_grocery_bill_by_its_number()
        {
            var sugar = await Product("Sugar loose", 52m, "kg");
            var discount = (await Read(await As("admin").PostAsJsonAsync("/api/retail/discounts", new { name = "Senior 5%", percent = 5m }))).GetProperty("id").GetInt32();
            var sale = await Sell(sugar, 2.5m, discountId: discount);
            var total = sale.GetProperty("total").GetDecimal();

            var said = await Look("bill?topic=paid&number=1", "cashier");
            Assert.Equal(("sale", "sale.paidBy", "Kiran", total), (said.Thing!.Kind, said.Facts![0].Key, said.Facts[0].By!, said.Facts[0].Amount!.Value));
            // The change goes back to the customer: only what stayed in the drawer is said.
            Assert.Equal(total, Fact(said, "pay.cash").Amount);
            Assert.Equal((1m, "2.5 x Sugar loose"), (Fact(said, "lines").Count!.Value, Fact(said, "lines").Text));
            var why = await Look($"bill?topic=discount&number={Uri.EscapeDataString(sale.GetProperty("billNo").GetString()!)}");
            Assert.Equal(("sale.discountBy", "Senior 5%", "Kiran"), (why.Facts![0].Key, why.Facts[0].Text, why.Facts[0].By));
            Assert.Equal(("missing", "1"), ((await Look("bill?number=120")).State, (await Look("bill?number=120")).Last));
            Assert.Equal("which", (await Look("bill?topic=paid", "cashier")).State);
        }

        [Fact]
        public async Task A_grocery_payment_that_was_put_right()
        {
            var sale = await Sell(await Product("Lux Soap", 35m), 2);
            var id = sale.GetProperty("id").GetInt32();
            await Read(await As("admin").PostAsJsonAsync($"/api/retail/sales/{id}/payment", new { to = "upi" }));
            var said = await Look("bill?topic=paid&number=1");
            Assert.Equal((70m, 70m), (Fact(said, "pay.upi").Amount!.Value, Fact(said, "pay.toUpiBy").Amount!.Value));
            Assert.Null(Fact(await Look("bill?topic=paid&number=1", "cashier"), "pay.toUpi").By);
            // Grocery bills keep no mobile number, so nothing is found by one.
            Assert.Equal("notYours", (await Look("sale/1?topic=paid", "waiter")).State);
        }

        [Fact]
        public async Task The_bills_on_hold()
        {
            var soap = await Product("Lux Soap", 35m);
            await Sell(soap, 2, hold: true, holdName: "Meena ben");
            await Sell(soap, 1, hold: true);
            var list = await Look("held", "cashier");
            Assert.Equal(("list", "Meena ben", 70m), (list.State, list.Things![0].Name, list.Things[0].Total!.Value));
            Assert.Equal(2, list.Things.Count);
            var one = await Look($"held/{list.Things[0].Id}", "cashier");
            Assert.Equal(("held", "sale.held", 70m), (one.Thing!.Kind, one.Facts![0].Key, one.Facts[0].Amount!.Value));
            // A bill on hold has no number, so it is never the answer to "bill 1".
            Assert.Equal("missing", (await Look("bill?number=1")).State);
            Assert.Equal("notYours", (await Look("held", "waiter")).State);
        }

        [Fact]
        public async Task Price_and_stock_of_a_product()
        {
            var atta = await Product("Aashirvaad Atta 5 kg", 289m, "pack", "આશીર્વાદ આટો", "ATT5", mrp: 310m);
            await Product("Fortune Atta 5 kg", 270m, "pack");
            await Read(await As("admin").PostAsJsonAsync($"/api/retail/stock/{atta}/count", new { counted = 7m }));

            var price = await Look("item?topic=price&name=aashirvaad", "cashier");
            Assert.Equal(("price.pack", 289m), (price.Facts![0].Key, price.Facts[0].Amount!.Value));
            Assert.Equal(310m, Fact(price, "price.mrp").Amount);
            Assert.Equal(atta, (await Look("item?topic=price&name=att5")).Thing!.Id);
            Assert.Equal(atta, (await Look("item?topic=price&name=" + Uri.EscapeDataString("આટો"))).Thing!.Id);
            Assert.Equal(("which", 2), ((await Look("item?topic=price&name=atta")).State, (await Look("item?topic=price&name=atta")).Things!.Count));

            var left = await Look("item?topic=stock&name=aashirvaad", "manager");
            Assert.Equal(("stock.left", 7m, "pack"), (left.Facts![0].Key, left.Facts[0].Count!.Value, left.Facts[0].Text!));
            // Stock is for the owner and the manager; the counter is told whom to ask.
            var counter = await Look("item?topic=stock&name=aashirvaad", "cashier");
            Assert.Equal("stock.askOwner", counter.Facts![0].Key);
            Assert.All(counter.Facts, f => Assert.Null(f.Count));
        }

        [Fact]
        public async Task A_rule_of_the_day_and_a_product_that_is_off()
        {
            var tea = await Product("Tea 250 g", 100m, mrp: 120m);
            await Read(await As("admin").PostAsJsonAsync("/api/retail/price-rules", new { name = "Diwali", scope = "product", productId = tea, kind = "fixed", price = 90m }));
            var said = await Look("item?topic=price&name=tea");
            Assert.Equal(new[] { ("price.today", 90m), ("price.normal", 100m), ("price.mrp", 120m) }, said.Facts!.Take(3).Select(f => (f.Key, f.Amount!.Value)));

            using (var scope = _factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.CurrentTenantId = 1;
                db.RetailProducts.Single(p => p.Id == tea).IsActive = false;
                db.SaveChanges();
            }
            Assert.Equal("missing", (await Look("item?topic=price&name=tea", "cashier")).State);
            Assert.Equal("missing", (await Look($"product/{tea}", "cashier")).State);
            Assert.Equal("product.off", (await Look("item?topic=state&name=tea", "manager")).Facts![0].Key);
        }

        [Fact]
        public async Task Who_took_something_off_a_bill()
        {
            var soap = await Product("Lux Soap", 35m);
            await Read(await As("cashier").PostAsJsonAsync("/api/retail/voids", new { kind = "line", productId = soap, quantity = 1m, amount = 35m }));
            var said = await Look("removed", "manager");
            Assert.Equal(("list", "removed", "Lux Soap", "Kiran", 35m), (said.State, said.Things![0].Kind, said.Things[0].Name, said.Things[0].Who!, said.Things[0].Total!.Value));
            Assert.Equal("notYours", (await Look("removed", "cashier")).State);
        }

        [Fact]
        public async Task A_shop_without_the_grocery_counter_gets_no_grocery_answers()
        {
            using (var scope = _factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.Tenants.IgnoreQueryFilters().Single(t => t.Id == 1).Capabilities = "[\"tables\",\"stock\"]";
                db.SaveChanges();
            }
            Assert.Equal("notYours", (await Look("held")).State);
            Assert.Equal("notYours", (await Look("removed")).State);
        }
    }
}
