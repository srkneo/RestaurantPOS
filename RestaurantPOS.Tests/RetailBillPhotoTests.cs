using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Integrations;
using POSSystem.Retail;
using Xunit;

namespace RestaurantPOS.Tests
{
    // SBP1 (owner, 23 Dec 2026): a supplier's paper bill is read from photos; nothing is saved until the owner has checked it.
    public class RetailBillPhotoTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private static readonly byte[] Jpeg = { 0xFF, 0xD8, 0xFF, 0xE0, 0, 0, 0, 0, 0, 0, 0, 0 };
        private readonly WebApplicationFactory<Program> _factory;

        public RetailBillPhotoTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private sealed class FakeReader : IBillPhotoReader
        {
            public int Calls { get; private set; }
            public Func<BillPhoto> Answer { get; set; } = () => new BillPhoto("Shree Traders", "24ABCDE1234F1Z5", "ST-101", new DateOnly(2026, 12, 14), 900m, new[]
            {
                Line("AMUL BUTTER 100GM", 12, 48),
                Line("Some printed name", 5, 245, barcode: "8901234567890"),
                Line("PRLE G 80", 10, 9),
            });

            public Task<BillPhoto> ReadAsync(IReadOnlyList<PhotoFile> photos, CancellationToken ct)
            {
                Calls++;
                return Task.FromResult(Answer());
            }
        }

        private static BillPhotoLine Line(string name, decimal quantity, decimal rate, string? barcode = null) => new(name, barcode, quantity, rate, null, null, null, null);

        private WebApplicationFactory<Program> Build(IBillPhotoReader reader)
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                services.RemoveAll(typeof(IBillPhotoReader));
                services.AddSingleton(reader);
                services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
            }));
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role)
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", "1");
            client.DefaultRequestHeaders.Add("X-Test-Outlet", "1");
            client.DefaultRequestHeaders.Add("X-Test-User", "1");
            return client;
        }

        private static async Task Shop(WebApplicationFactory<Program> f)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await db.Database.EnsureCreatedAsync();
            RetailProduct New(int id, string name, bool active = true) => new() { Id = id, TenantId = 1, Name = name, Mrp = 60, SellingPrice = 55, Unit = "pcs", IsActive = active };
            db.RetailProducts.AddRange(New(801, "Amul Butter 100 g"), New(802, "Amul Butter 500 g"), New(803, "Atta 5 kg"), New(804, "Parle G Biscuit 80 g"), New(805, "Amul Butter 100 gm old", active: false));
            db.RetailBarcodes.Add(new RetailBarcode { Id = 801, TenantId = 1, RetailProductId = 803, Code = "8901234567890" });
            await db.SaveChangesAsync();
        }

        private static MultipartFormDataContent Photos(params byte[][] photos)
        {
            var form = new MultipartFormDataContent();
            foreach (var bytes in photos)
            {
                var part = new ByteArrayContent(bytes);
                part.Headers.ContentType = new MediaTypeHeaderValue("image/jpeg");
                form.Add(part, "photos", "bill.jpg");
            }
            return form;
        }

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            return await response.Content.ReadFromJsonAsync<JsonElement>();
        }

        [Fact]
        public async Task ABill_IsMatchedByBarcodeAndName_AndAPickedNameIsKnownTheNextTime()
        {
            using var f = Build(new FakeReader());
            await Shop(f);
            var manager = As(f, "manager");
            var bill = await Read(await manager.PostAsync("/api/retail/purchases/photo", Photos(Jpeg, Jpeg)));
            Assert.Equal("ST-101", bill.GetProperty("billNo").GetString());
            Assert.Equal("2026-12-14", bill.GetProperty("billDate").GetString());
            Assert.Equal(29, bill.GetProperty("leftToday").GetInt32());
            var lines = bill.GetProperty("lines").EnumerateArray().ToList();
            Assert.Equal(801, lines[0].GetProperty("product").GetProperty("id").GetInt32());
            Assert.Equal(803, lines[1].GetProperty("product").GetProperty("id").GetInt32());
            // Not sure: the owner picks from the near names.
            Assert.Equal(JsonValueKind.Null, lines[2].GetProperty("product").ValueKind);
            Assert.Equal(804, lines[2].GetProperty("choices")[0].GetProperty("id").GetInt32());
            using (var scope = f.Services.CreateScope())
                Assert.Equal(0, await scope.ServiceProvider.GetRequiredService<AppDbContext>().RetailPurchases.IgnoreQueryFilters().CountAsync());

            Assert.Equal(HttpStatusCode.NoContent, (await manager.PostAsJsonAsync("/api/retail/purchases/photo/names", new { names = new[] { new { name = " PRLE  G 80 ", productId = 804 }, new { name = "other", productId = 99999 } } })).StatusCode);
            var next = await Read(await manager.PostAsync("/api/retail/purchases/photo", Photos(Jpeg)));
            Assert.Equal(804, next.GetProperty("lines")[2].GetProperty("product").GetProperty("id").GetInt32());
        }

        [Fact]
        public async Task ManyNames_KeepTheNewest_WithinTheColumn()
        {
            using var f = Build(new FakeReader());
            await Shop(f);
            var names = Enumerable.Range(1, 20).Select(n => new { name = $"{new string('x', 90)} {n}", productId = 801 }).ToArray();
            Assert.Equal(HttpStatusCode.NoContent, (await As(f, "admin").PostAsJsonAsync("/api/retail/purchases/photo/names", new { names })).StatusCode);
            using var scope = f.Services.CreateScope();
            var kept = (await scope.ServiceProvider.GetRequiredService<AppDbContext>().RetailProducts.IgnoreQueryFilters().SingleAsync(p => p.Id == 801)).BillNames!;
            Assert.True(kept.Length <= 1000);
            Assert.EndsWith(" 20", kept.Split('\n')[0]);
        }

        [Fact]
        public async Task WrongFiles_Cashiers_AndTooManyBills_AreRefused()
        {
            var reader = new FakeReader();
            using var f = Build(reader);
            await Shop(f);
            var owner = As(f, "admin");
            const string address = "/api/retail/purchases/photo";
            Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsync(address, Photos(Encoding.UTF8.GetBytes("%PDF-1.7 not a photo")))).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsync(address, Photos(Jpeg, Jpeg, Jpeg, Jpeg, Jpeg))).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await owner.PostAsJsonAsync(address, new { })).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").PostAsync(address, Photos(Jpeg))).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").PostAsJsonAsync(address + "/names", new { })).StatusCode);
            Assert.Equal(0, reader.Calls);

            for (var i = 0; i < RetailBillPhotoEndpoints.PerDay; i++) Assert.Equal(HttpStatusCode.OK, (await owner.PostAsync(address, Photos(Jpeg))).StatusCode);
            Assert.Equal(HttpStatusCode.TooManyRequests, (await owner.PostAsync(address, Photos(Jpeg))).StatusCode);
            Assert.Equal(RetailBillPhotoEndpoints.PerDay, reader.Calls);
        }

        [Fact]
        public async Task ProblemsOfTheReader_AreTold()
        {
            var reader = new FakeReader();
            using var f = Build(reader);
            await Shop(f);
            var owner = As(f, "admin");
            async Task<HttpStatusCode> Status(Func<BillPhoto> answer)
            {
                reader.Answer = answer;
                return (await owner.PostAsync("/api/retail/purchases/photo", Photos(Jpeg))).StatusCode;
            }
            Assert.Equal(HttpStatusCode.ServiceUnavailable, await Status(() => throw new PhotoReadException("no key", notSetUp: true)));
            Assert.Equal(HttpStatusCode.BadGateway, await Status(() => throw new PhotoReadException("busy")));
            Assert.Equal(HttpStatusCode.UnprocessableEntity, await Status(() => new BillPhoto(null, null, null, null, null, Array.Empty<BillPhotoLine>())));
        }

        // ---------- OFFA20e: the offline Android app, nobody signed in ----------

        private static string Offline(char phone) => $"{OfflineBillPhoto.Address}?phone={new string(phone, 32)}";

        [Fact]
        public async Task OfflineBill_NeedsNoSignIn_AndSaysNothingAboutShopsHere()
        {
            using var f = Build(new FakeReader());
            await Shop(f);
            using var request = new HttpRequestMessage(HttpMethod.Post, Offline('a')) { Content = Photos(Jpeg, Jpeg) };
            request.Headers.Add("Origin", OfflineApp.Origin);
            var response = await f.CreateClient().SendAsync(request);
            Assert.Equal(OfflineApp.Origin, response.Headers.GetValues("Access-Control-Allow-Origin").Single());
            var bill = await Read(response);
            Assert.Equal(("ST-101", "2026-12-14", OfflineBillPhoto.PerPhone - 1), (bill.GetProperty("billNo").GetString(), bill.GetProperty("billDate").GetString(), bill.GetProperty("leftToday").GetInt32()));
            var second = bill.GetProperty("lines")[1];
            Assert.Equal(("8901234567890", 245m), (second.GetProperty("barcode").GetString(), second.GetProperty("rate").GetDecimal()));
            Assert.False(second.TryGetProperty("product", out _));
        }

        [Fact]
        public async Task OfflineBill_WrongPhonesFilesAndTooMany_AreRefused()
        {
            var reader = new FakeReader();
            using var plain = Build(reader);
            using var f = plain.WithWebHostBuilder(b => b.UseSetting("OfflineApp:BillScansPerDay", "12").UseSetting("RateLimits:LoginPerMinute", "1000"));
            var client = f.CreateClient();
            Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsync($"{OfflineBillPhoto.Address}?phone=x", Photos(Jpeg))).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsync(Offline('a'), Photos(Encoding.UTF8.GetBytes("%PDF-1.7 not a photo")))).StatusCode);
            Assert.Equal(0, reader.Calls);
            for (var i = 0; i < OfflineBillPhoto.PerPhone; i++) Assert.Equal(HttpStatusCode.OK, (await client.PostAsync(Offline('a'), Photos(Jpeg))).StatusCode);
            Assert.Equal(HttpStatusCode.TooManyRequests, (await client.PostAsync(Offline('a'), Photos(Jpeg))).StatusCode);
            for (var i = 0; i < 2; i++) Assert.Equal(HttpStatusCode.OK, (await client.PostAsync(Offline('b'), Photos(Jpeg))).StatusCode);
            Assert.Equal(HttpStatusCode.TooManyRequests, (await client.PostAsync(Offline('c'), Photos(Jpeg))).StatusCode);
        }

        [Fact]
        public async Task OfflineBill_ProblemsOfTheReader_AreTold_AndNotSetUpTakesNoBill()
        {
            var reader = new FakeReader { Answer = () => throw new PhotoReadException("no key", notSetUp: true) };
            using var plain = Build(reader);
            using var f = plain.WithWebHostBuilder(b => b.UseSetting("RateLimits:LoginPerMinute", "1000"));
            var client = f.CreateClient();
            for (var i = 0; i <= OfflineBillPhoto.PerPhone; i++) Assert.Equal(HttpStatusCode.ServiceUnavailable, (await client.PostAsync(Offline('a'), Photos(Jpeg))).StatusCode);
            reader.Answer = () => throw new PhotoReadException("busy");
            Assert.Equal(HttpStatusCode.BadGateway, (await client.PostAsync(Offline('a'), Photos(Jpeg))).StatusCode);
            reader.Answer = () => new BillPhoto(null, null, null, null, null, Array.Empty<BillPhotoLine>());
            Assert.Equal(HttpStatusCode.UnprocessableEntity, (await client.PostAsync(Offline('a'), Photos(Jpeg))).StatusCode);
        }

        [Fact]
        public async Task WithoutAKey_NothingIsSent()
        {
            var reader = new GeminiBillPhotoReader(new HttpClient(), new ConfigurationBuilder().Build());
            var problem = await Assert.ThrowsAsync<PhotoReadException>(() => reader.ReadAsync(new[] { new PhotoFile(Jpeg, "image/jpeg") }, CancellationToken.None));
            Assert.True(problem.NotSetUp);
        }

        private static string Answer(object bill) => JsonSerializer.Serialize(new { candidates = new[] { new { content = new { parts = new[] { new { text = JsonSerializer.Serialize(bill) } } } } } });

        [Fact]
        public void TheAnswer_IsReadWithFreeGoodsDiscountAndMonthExpiry()
        {
            var bill = GeminiBillPhotoReader.Parse(Answer(new
            {
                supplier = " Shree  Traders ", gstin = "", billNo = "ST-101", billDate = "2026-12-14", total = 1134,
                lines = new object[]
                {
                    // 10 paid, 2 free, 960 after the discount: 80 for each.
                    new { name = "Oil 1L", quantity = 10, freeQuantity = 2, rate = 100, amount = 960, mrp = 120, gstRate = 5, batchNo = "B7", expiry = "2027-02", barcode = "8901234567890" },
                    new { name = "Loose sugar", quantity = 2.5, rate = 41.5, gstRate = -1, barcode = "1701", expiry = "soon" },
                    new { name = "", quantity = 1, rate = 5 },
                    new { name = "No price", quantity = 1, rate = 0 },
                    new { name = "No quantity", quantity = 0, rate = 5 },
                }
            }));
            Assert.Equal(("Shree Traders", null, "ST-101", new DateOnly(2026, 12, 14), 1134m), (bill.Supplier, bill.Gstin, bill.BillNo, bill.BillDate!.Value, bill.Total!.Value));
            Assert.Equal(new[]
            {
                new BillPhotoLine("Oil 1L", "8901234567890", 12, 80, 120, 5, "B7", new DateOnly(2027, 2, 28)),
                new BillPhotoLine("Loose sugar", null, 2.5m, 41.5m, null, null, null, null),
            }, bill.Lines);
        }

        [Theory]
        [InlineData("{}")]
        [InlineData("{\"candidates\":[]}")]
        [InlineData("{\"candidates\":[{\"finishReason\":\"SAFETY\"}]}")]
        [InlineData("not json")]
        [InlineData("{\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"Sorry\"}]}}]}")]
        public void AnAnswerThatIsNoBill_IsAProblem(string body) => Assert.Throws<PhotoReadException>(() => GeminiBillPhotoReader.Parse(body));

        [Theory]
        [InlineData("AMUL BUTTER 100GM", "Amul Butter 100 g", true)]
        [InlineData("Tata Salt 1kg", "Tata Salt 1 Kgs", true)]
        [InlineData("ગોળ 500g", "ગોળ 500 ગ્રામ", true)]
        [InlineData("Amul Butter 500g", "Amul Butter 100 g", false)]
        [InlineData("Fortune Oil 1 l", "Atta 5 kg", false)]
        public void Names_AreTheSame_OnlyWithTheSameSize(string bill, string product, bool same) =>
            Assert.Equal(same, BillNameMatch.Score(BillNameMatch.Words(bill), BillNameMatch.Words(product)) >= BillNameMatch.Sure);

        [Theory]
        [InlineData(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1 }, "image/png")]
        [InlineData(new byte[] { 0xFF, 0xD8, 0xFF, 0xE0 }, "image/jpeg")]
        [InlineData(new byte[] { 0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50 }, "image/webp")]
        [InlineData(new byte[] { 0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45 }, null)]
        [InlineData(new byte[] { 0x25, 0x50, 0x44, 0x46 }, null)]
        [InlineData(new byte[0], null)]
        public void ThePictureTypeComesFromTheContent(byte[] bytes, string? type) => Assert.Equal(type, PhotoFile.TypeOf(bytes));
    }
}
