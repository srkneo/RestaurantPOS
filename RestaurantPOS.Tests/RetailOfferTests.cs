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
    // RTL11a: offers on single products (buy 2 get 1 free, 3 for ₹100). The offer comes off its line before the bill
    // discount; only owners and managers change offers; one offer on a product at a time; loose goods get none.
    public class RetailOfferTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailOfferTests(WebApplicationFactory<Program> factory)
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

        private static async Task<HttpResponseMessage> OfferAsync(HttpClient client, object body) => await client.PostAsync("/api/retail/offers", Json(body));

        [Fact]
        public void Offer_saving_counts_whole_pieces_only()
        {
            var buyGet = new RetailOffer { Name = "Buy 2 get 1", Kind = RetailOffer.BuyGet, Buy = 2, Free = 1 };
            var multi = new RetailOffer { Name = "3 for 100", Kind = RetailOffer.Multi, Buy = 3, Price = 100m };
            Assert.Equal(0m, RetailOffers.SavingOf(buyGet, 35m, 2m));
            Assert.Equal(35m, RetailOffers.SavingOf(buyGet, 35m, 3m));
            Assert.Equal(70m, RetailOffers.SavingOf(buyGet, 35m, 7m));
            Assert.Equal(0m, RetailOffers.SavingOf(multi, 35m, 2m));
            Assert.Equal(10m, RetailOffers.SavingOf(multi, 35m, 7m));
            // A price at or below the offer price gives nothing; no offer gives nothing.
            Assert.Equal(0m, RetailOffers.SavingOf(multi, 33m, 6m));
            Assert.Equal(0m, RetailOffers.SavingOf(null, 35m, 9m));
            Assert.Equal(0m, RetailOffers.SavingOf(buyGet, 35m, 0m));
        }

        [Fact]
        public void Offer_comes_off_the_line_before_the_bill_discount()
        {
            var atta = new RetailProduct { Id = 1, Name = "Atta", Hsn = "1101", GstRate = 5m, Mrp = 310m, SellingPrice = 289m, Unit = "pack" };
            var soap = new RetailProduct { Id = 2, Name = "Soap", Hsn = "3401", GstRate = 18m, Mrp = 40m, SellingPrice = 35m };
            var sugar = new RetailProduct { Id = 3, Name = "Sugar", Hsn = "1701", GstRate = 5m, Mrp = 52m, SellingPrice = 52m, Unit = "kg" };
            var offers = new Dictionary<int, RetailOffer> { [2] = new RetailOffer { Name = "Buy 2 get 1", Kind = RetailOffer.BuyGet, RetailProductId = 2, Buy = 2, Free = 1 } };
            var sale = new RetailSale();
            RetailPricing.Fill(sale, new[] { new RetailPricedItem(atta, 2m), new RetailPricedItem(soap, 3m), new RetailPricedItem(sugar, 0.75m) },
                new RetailDiscount { Name = "Senior", Percent = 5m, MaxAmount = 50m }, offers);

            Assert.Equal(new[] { 578m, 70m, 39m }, sale.Lines.Select(l => l.Total).ToArray());
            Assert.Equal(new string?[] { null, "Buy 2 get 1", null }, sale.Lines.Select(l => l.OfferName).ToArray());
            Assert.Equal(new[] { 0m, 35m, 0m }, sale.Lines.Select(l => l.OfferSaving).ToArray());
            Assert.Equal(687m, sale.Gross);
            Assert.Equal(34.35m, sale.Discount);
            Assert.Equal(new[] { 522.95m, 56.36m, 35.29m }, sale.Lines.Select(l => l.Taxable).ToArray());
            Assert.Equal(new[] { 26.15m, 10.14m, 1.76m }, sale.Lines.Select(l => l.Tax).ToArray());
            Assert.Equal(653m, sale.Total);
            Assert.Equal(0.35m, sale.RoundOff);
            Assert.Equal(126m, sale.Saving);

            var dto = RetailPricing.ToDto(sale);
            Assert.Equal("Buy 2 get 1", dto.Lines[1].OfferName);
            Assert.Equal(35m, dto.Lines[1].OfferSaving);
            Assert.Equal(50m, dto.Lines[1].Saving);
        }

        [Fact]
        public async Task Owner_adds_offers_and_the_bill_uses_them()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var shop = await StockAsync(owner);
            var cashier = As(f, "cashier");

            var soapOffer = await OfferAsync(owner, new { name = "Buy 2 get 1", kind = "buyget", productId = shop.Soap, buy = 2, free = 1 });
            Assert.Equal(HttpStatusCode.Created, soapOffer.StatusCode);
            var soapOfferId = (await Read(soapOffer)).GetProperty("id").GetInt32();
            var attaOffer = await Read(await OfferAsync(owner, new { name = "2 for 560", kind = "multi", productId = shop.Atta, buy = 2, price = 560m }));
            Assert.Equal("Aashirvaad Atta 5 kg", attaOffer.GetProperty("productName").GetString());
            Assert.Equal(0, attaOffer.GetProperty("free").GetInt32());

            var quote = await Read(await cashier.PostAsync("/api/retail/sales/quote", Json(new { lines = Cart(shop) })));
            Assert.Equal(669m, quote.GetProperty("total").GetDecimal());
            Assert.Equal(110m, quote.GetProperty("saving").GetDecimal());
            var lines = quote.GetProperty("lines");
            Assert.Equal("2 for 560", lines[0].GetProperty("offerName").GetString());
            Assert.Equal(18m, lines[0].GetProperty("offerSaving").GetDecimal());
            Assert.Equal(70m, lines[1].GetProperty("total").GetDecimal());
            Assert.Equal(JsonValueKind.Null, lines[2].GetProperty("offerName").ValueKind);

            // A paid bill keeps the offer on its line.
            var paid = await Read(await cashier.PostAsync("/api/retail/sales", Json(new { lines = Cart(shop), cash = 700m })));
            Assert.Equal(31m, paid.GetProperty("change").GetDecimal());
            var again = await Read(await cashier.GetAsync($"/api/retail/sales/{paid.GetProperty("id").GetInt32()}"));
            Assert.Equal(35m, again.GetProperty("lines")[1].GetProperty("offerSaving").GetDecimal());

            // Cashiers see the offers that are on; switching one off ends it for new bills only.
            Assert.Equal(2, (await Read(await cashier.GetAsync("/api/retail/offers"))).GetArrayLength());
            var off = await Read(await owner.PutAsync($"/api/retail/offers/{soapOfferId}",
                Json(new { name = "Buy 2 get 1", kind = "buyget", productId = shop.Soap, buy = 2, free = 1, isActive = false })));
            Assert.False(off.GetProperty("isActive").GetBoolean());
            Assert.Equal(1, (await Read(await cashier.GetAsync("/api/retail/offers"))).GetArrayLength());
            Assert.Equal(1, (await Read(await cashier.GetAsync("/api/retail/offers?all=true"))).GetArrayLength());
            Assert.Equal(2, (await Read(await owner.GetAsync("/api/retail/offers?all=true"))).GetArrayLength());
            var after = await Read(await cashier.PostAsync("/api/retail/sales/quote", Json(new { lines = Cart(shop) })));
            Assert.Equal(704m, after.GetProperty("total").GetDecimal());
            var kept = await Read(await cashier.GetAsync($"/api/retail/sales/{paid.GetProperty("id").GetInt32()}"));
            Assert.Equal("Buy 2 get 1", kept.GetProperty("lines")[1].GetProperty("offerName").GetString());
        }

        [Fact]
        public async Task Bad_offers_are_refused()
        {
            using var f = Build();
            var owner = As(f, "admin");
            var shop = await StockAsync(owner);
            async Task<string> Refused(object body, HttpStatusCode code = HttpStatusCode.BadRequest) => await Message(await OfferAsync(owner, body), code);

            Assert.Equal(HttpStatusCode.Forbidden, (await OfferAsync(As(f, "cashier"), new { name = "Free soap", kind = "buyget", productId = shop.Soap, buy = 1, free = 1 })).StatusCode);
            Assert.Equal("Enter an offer name of at most 60 characters.", await Refused(new { name = " ", kind = "buyget", productId = shop.Soap, buy = 2, free = 1 }));
            Assert.Equal("Choose the kind of offer: buy and get free, or a price for many.", await Refused(new { name = "Half off", kind = "percent", productId = shop.Soap, buy = 2 }));
            Assert.Equal("Choose a product that is on sale.", await Refused(new { name = "Buy 2 get 1", kind = "buyget", productId = 999999, buy = 2, free = 1 }));
            Assert.Equal("Offers work only for products sold by the piece or pack.", await Refused(new { name = "Sugar deal", kind = "buyget", productId = shop.Sugar, buy = 2, free = 1 }));
            Assert.Equal("Buy and free must each be 1 to 99 pieces.", await Refused(new { name = "Buy 2 get 0", kind = "buyget", productId = shop.Soap, buy = 2, free = 0 }));
            Assert.Equal("Buy and free must each be 1 to 99 pieces.", await Refused(new { name = "Buy 100", kind = "buyget", productId = shop.Soap, buy = 100, free = 1 }));
            Assert.Equal("A price for many needs 2 to 99 pieces.", await Refused(new { name = "1 for 30", kind = "multi", productId = shop.Soap, buy = 1, price = 30m }));
            Assert.Equal("Enter the offer price (more than ₹0).", await Refused(new { name = "3 for free", kind = "multi", productId = shop.Soap, buy = 3, price = 0m }));
            Assert.Equal("The offer price can have at most 2 decimals.", await Refused(new { name = "3 for 99.999", kind = "multi", productId = shop.Soap, buy = 3, price = 99.999m }));
            Assert.Equal("The price for 3 must be below ₹105.00, what 3 cost now.", await Refused(new { name = "3 for 105", kind = "multi", productId = shop.Soap, buy = 3, price = 105m }));

            Assert.Equal(HttpStatusCode.Created, (await OfferAsync(owner, new { name = "3 for 100", kind = "multi", productId = shop.Soap, buy = 3, price = 100m })).StatusCode);
            Assert.Equal("Lux Soap 100 g already has an offer on. Switch that one off first.",
                await Refused(new { name = "Buy 2 get 1", kind = "buyget", productId = shop.Soap, buy = 2, free = 1 }, HttpStatusCode.Conflict));
            // A second offer can be kept switched off, and nothing changes on an offer that is not there.
            Assert.Equal(HttpStatusCode.Created, (await OfferAsync(owner, new { name = "Buy 2 get 1", kind = "buyget", productId = shop.Soap, buy = 2, free = 1, isActive = false })).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await owner.PutAsync("/api/retail/offers/999999", Json(new { name = "X", kind = "buyget", productId = shop.Soap, buy = 2, free = 1 }))).StatusCode);
        }
    }
}
