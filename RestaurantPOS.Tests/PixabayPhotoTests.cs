using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using POSSystem.Data;
using POSSystem.Menu;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    public class PixabayPhotoTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public PixabayPhotoTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private static readonly byte[] PngBytes = { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4 };

        private class RecordingHandler : HttpMessageHandler
        {
            private readonly Func<HttpRequestMessage, HttpResponseMessage> _responder;
            public List<string> Urls { get; } = new();

            public RecordingHandler(Func<HttpRequestMessage, HttpResponseMessage> responder) => _responder = responder;

            protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
            {
                Urls.Add(request.RequestUri!.ToString());
                return Task.FromResult(_responder(request));
            }
        }

        private class CapturingLoggerProvider : ILoggerProvider
        {
            public List<string> Lines { get; } = new();
            public ILogger CreateLogger(string categoryName) => new CapturingLogger(Lines);
            public void Dispose() { }

            private sealed class CapturingLogger : ILogger
            {
                private readonly List<string> _lines;
                public CapturingLogger(List<string> lines) => _lines = lines;
                public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
                public bool IsEnabled(LogLevel logLevel) => true;
                public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) =>
                    _lines.Add(formatter(state, exception) + (exception == null ? "" : " " + exception.Message));
            }
        }

        private WebApplicationFactory<Program> Build(
            string? apiKey,
            RecordingHandler? handler = null,
            CapturingLoggerProvider? logger = null,
            string? photoLimitPerMin = null)
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder =>
            {
                builder.UseSetting("Pixabay:ApiKey", apiKey ?? "");
                if (!string.IsNullOrEmpty(photoLimitPerMin))
                    builder.UseSetting("RateLimits:PhotoSearchPerMinute", photoLimitPerMin);
                builder.ConfigureServices(services =>
                {
                    if (logger != null) services.AddSingleton<ILoggerProvider>(logger);
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                    services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                    services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
                    if (handler != null)
                    {
                        services.RemoveAll(typeof(IPixabayClient));
                        services.AddSingleton<IPixabayClient>(sp =>
                            new PixabayClient(new HttpClient(handler), sp.GetRequiredService<Microsoft.Extensions.Configuration.IConfiguration>(),
                                sp.GetRequiredService<ILogger<PixabayClient>>()));
                    }
                });
            });
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1")
        {
            var c = f.CreateClient();
            c.DefaultRequestHeaders.Add("X-Test-Role", role);
            c.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            return c;
        }

        private static (int ItemId, int OtherItemId) Seed(WebApplicationFactory<Program> f)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var cat = new MenuCategory { Name = "PixCat", SortOrder = 1 };
            db.MenuCategories.Add(cat);
            db.SaveChanges();
            var item = new MenuItem { Name = "Masala Dosa", Price = 100m, Category = cat.Name, CategoryId = cat.Id };
            db.MenuItems.Add(item);
            db.SaveChanges();

            var t2 = new Tenant { Name = "Other Biz", IsActive = true };
            db.Tenants.Add(t2);
            db.SaveChanges();
            var o2 = new Outlet { TenantId = t2.Id, Name = "Main" };
            db.Outlets.Add(o2);
            db.SaveChanges();
            db.CurrentTenantId = t2.Id;
            db.CurrentOutletId = o2.Id;
            var cat2 = new MenuCategory { Name = "OtherPix", SortOrder = 1 };
            db.MenuCategories.Add(cat2);
            db.SaveChanges();
            var item2 = new MenuItem { Name = "Other Dosa", Price = 90m, Category = cat2.Name, CategoryId = cat2.Id };
            db.MenuItems.Add(item2);
            db.SaveChanges();
            db.CurrentTenantId = 1;
            db.CurrentOutletId = 1;
            return (item.Id, item2.Id);
        }

        [Fact]
        public async Task PhotoSearch_HandlesMissingKeyValidationCachingErrorsAndRedaction()
        {
            // No key -> 409 photos-not-set-up
            using (var noKey = Build(null))
            {
                var res = await As(noKey, "admin").GetAsync("/api/admin/menu/photo-search?q=dosa");
                Assert.Equal(HttpStatusCode.Conflict, res.StatusCode);
                var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync()).RootElement;
                Assert.Equal("photos-not-set-up", doc.GetProperty("code").GetString());
            }

            const string secretKey = "super-secret-pixabay-key-999";
            var handler = new RecordingHandler(_ => new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(JsonSerializer.Serialize(new
                {
                    hits = new[]
                    {
                        new { id = 123, previewURL = "https://cdn.pixabay.com/photo/p1_150.jpg", user = "ChefAnand", pageURL = "https://pixabay.com/photos/dosa-123/" },
                    },
                }), Encoding.UTF8, "application/json"),
            });
            var logs = new CapturingLoggerProvider();

            using var f = Build(secretKey, handler, logs);
            var manager = As(f, "manager");

            // q too short -> 400
            Assert.Equal(HttpStatusCode.BadRequest, (await manager.GetAsync("/api/admin/menu/photo-search?q=a")).StatusCode);
            // Cashier -> 403
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").GetAsync("/api/admin/menu/photo-search?q=dosa")).StatusCode);

            // Search maps fields and sends secretKey ONLY in request URL to pixabay.com
            var first = await manager.GetAsync("/api/admin/menu/photo-search?q=dosa");
            Assert.Equal(HttpStatusCode.OK, first.StatusCode);
            var body = await first.Content.ReadAsStringAsync();
            Assert.DoesNotContain(secretKey, body);
            var hits = JsonDocument.Parse(body).RootElement.EnumerateArray().ToList();
            Assert.Single(hits);
            Assert.Equal(123, hits[0].GetProperty("id").GetInt32());
            Assert.Equal("https://cdn.pixabay.com/photo/p1_150.jpg", hits[0].GetProperty("thumb").GetString());
            Assert.Equal("ChefAnand", hits[0].GetProperty("user").GetString());
            Assert.Equal("https://pixabay.com/photos/dosa-123/", hits[0].GetProperty("pageUrl").GetString());
            Assert.Single(handler.Urls);
            Assert.StartsWith($"https://pixabay.com/api/?key={secretKey}&", handler.Urls[0]);

            // Second identical search is served from 24h cache (no second HTTP call)
            var second = await manager.GetAsync("/api/admin/menu/photo-search?q=dosa");
            Assert.Equal(HttpStatusCode.OK, second.StatusCode);
            Assert.Single(handler.Urls);

            // Key never appears in any logged output
            Assert.DoesNotContain(logs.Lines, line => line.Contains(secretKey, StringComparison.Ordinal));
        }

        [Fact]
        public async Task PhotoSearch_MapsPixabay429To503_And500To502_AndRedactsKey()
        {
            const string secretKey = "redact-me-key-123";
            var logs = new CapturingLoggerProvider();
            var handler429 = new RecordingHandler(_ => new HttpResponseMessage((HttpStatusCode)429));
            using (var f = Build(secretKey, handler429, logs))
            {
                var res = await As(f, "admin").GetAsync("/api/admin/menu/photo-search?q=idli");
                Assert.Equal(HttpStatusCode.ServiceUnavailable, res.StatusCode);
                var msg = JsonDocument.Parse(await res.Content.ReadAsStringAsync()).RootElement.GetProperty("message").GetString();
                Assert.Equal("Too many photo searches right now. Try again in a minute.", msg);
                Assert.DoesNotContain(logs.Lines, line => line.Contains(secretKey, StringComparison.Ordinal));
            }

            var handler500 = new RecordingHandler(_ => new HttpResponseMessage(HttpStatusCode.InternalServerError));
            using (var f = Build(secretKey, handler500, logs))
            {
                var res = await As(f, "admin").GetAsync("/api/admin/menu/photo-search?q=poha");
                Assert.Equal(HttpStatusCode.BadGateway, res.StatusCode);
                var msg = JsonDocument.Parse(await res.Content.ReadAsStringAsync()).RootElement.GetProperty("message").GetString();
                Assert.Equal("Photo search is not available right now. Try again or upload a photo.", msg);
                Assert.DoesNotContain(logs.Lines, line => line.Contains(secretKey, StringComparison.Ordinal));
            }
        }

        [Fact]
        public async Task PickPixabayPhoto_ValidatesHostSizeRolesIsolationAndSavesBytesAndCredit()
        {
            const string secretKey = "pick-secret-777";
            var mode = "ok";
            var handler = new RecordingHandler(req =>
            {
                var url = req.RequestUri!.ToString();
                if (url.StartsWith("https://pixabay.com/api/", StringComparison.Ordinal))
                {
                    var imgUrl = mode switch
                    {
                        "bad-host" => "https://evil.example.com/p.png",
                        "too-big" => "https://cdn.pixabay.com/photo/huge.png",
                        _ => "https://cdn.pixabay.com/photo/ok.png",
                    };
                    return new HttpResponseMessage(HttpStatusCode.OK)
                    {
                        Content = new StringContent(JsonSerializer.Serialize(new
                        {
                            hits = new[] { new { id = 55, webformatURL = imgUrl, user = "Priya", pageURL = "https://pixabay.com/photos/dosa-55/" } },
                        }), Encoding.UTF8, "application/json"),
                    };
                }
                if (mode == "too-big")
                {
                    var big = new byte[301 * 1024];
                    Array.Copy(PngBytes, big, PngBytes.Length);
                    return new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(big) };
                }
                return new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(PngBytes) };
            });

            using var f = Build(secretKey, handler);
            var (itemId, otherItemId) = Seed(f);
            var admin = As(f, "admin");

            // Bad host -> 400 and nothing downloaded/saved
            mode = "bad-host";
            var badHost = await admin.PostAsJsonAsync($"/api/admin/menu/items/{itemId}/photo/pixabay", new { photoId = 55 });
            Assert.Equal(HttpStatusCode.BadRequest, badHost.StatusCode);
            Assert.Single(handler.Urls); // Never requested evil.example.com

            // 301 KB -> 400
            mode = "too-big";
            var tooBig = await admin.PostAsJsonAsync($"/api/admin/menu/items/{itemId}/photo/pixabay", new { photoId = 55 });
            Assert.Equal(HttpStatusCode.BadRequest, tooBig.StatusCode);

            // Cashier -> 403; another business's item -> 404
            mode = "ok";
            Assert.Equal(HttpStatusCode.Forbidden, (await As(f, "cashier").PostAsJsonAsync($"/api/admin/menu/items/{itemId}/photo/pixabay", new { photoId = 55 })).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await admin.PostAsJsonAsync($"/api/admin/menu/items/{otherItemId}/photo/pixabay", new { photoId = 55 })).StatusCode);

            // Happy path -> saves bytes + Credit "Image by Priya on Pixabay" + CreditUrl
            var ok = await admin.PostAsJsonAsync($"/api/admin/menu/items/{itemId}/photo/pixabay", new { photoId = 55 });
            Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var saved = await db.MenuItemPhotos.SingleAsync(p => p.MenuItemId == itemId);
            Assert.Equal(PngBytes, saved.Bytes);
            Assert.Equal("Image by Priya on Pixabay", saved.Credit);
            Assert.Equal("https://pixabay.com/photos/dosa-55/", saved.CreditUrl);

            // Admin DTO also exposes credit
            var adminItems = JsonDocument.Parse(await (await admin.GetAsync("/api/admin/menu/items")).Content.ReadAsStringAsync()).RootElement;
            var itemJson = adminItems.EnumerateArray().Single(x => x.GetProperty("id").GetInt32() == itemId);
            Assert.Equal("Image by Priya on Pixabay", itemJson.GetProperty("photoCredit").GetString());
        }

        // OFFA20a: the offline Android app keeps its shop in the phone, so nobody signs in here. It gets the photos and keeps them itself.
        [Fact]
        public async Task The_offline_app_searches_and_picks_without_a_sign_in_within_its_limit()
        {
            var handler = new RecordingHandler(req =>
            {
                var url = req.RequestUri!.ToString();
                if (url.Contains("cdn.pixabay.com")) return new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(PngBytes) };
                if (url.Contains("broken")) return new HttpResponseMessage(HttpStatusCode.InternalServerError);
                const string hits = "{\"hits\":[{\"id\":55,\"previewURL\":\"https://cdn.pixabay.com/55.png\",\"webformatURL\":\"https://cdn.pixabay.com/55_640.png\",\"user\":\"Priya\",\"pageURL\":\"https://pixabay.com/photos/dosa-55/\"}]}";
                return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(hits, Encoding.UTF8, "application/json") };
            });
            var app = Build("key-1", handler, photoLimitPerMin: "1000").CreateClient();
            app.DefaultRequestHeaders.Add("Origin", OfflineMenuScan.AppOrigin);
            var phone = Guid.NewGuid().ToString("N");
            async Task<(HttpStatusCode Code, JsonElement Body)> Get(string address)
            {
                var res = await app.GetAsync(OfflineMenuPhotos.Address + address);
                Assert.Equal(OfflineMenuScan.AppOrigin, res.Headers.GetValues("Access-Control-Allow-Origin").Single());
                return (res.StatusCode, JsonDocument.Parse(await res.Content.ReadAsStringAsync()).RootElement);
            }
            string Says((HttpStatusCode Code, JsonElement Body) answer) => $"{(int)answer.Code} {answer.Body.GetProperty("message").GetString()}";

            var (code, hits) = await Get($"?q=Masala%20Dosa&phone={phone}");
            Assert.Equal((HttpStatusCode.OK, 55), (code, hits.EnumerateArray().Single().GetProperty("id").GetInt32()));
            await Get($"?q=masala%20dosa&phone={phone}");
            Assert.Single(handler.Urls); // the same words again come from the cache

            var (_, photo) = await Get($"/55?phone={phone}");
            Assert.Equal((Convert.ToBase64String(PngBytes), "Image by Priya on Pixabay", "https://pixabay.com/photos/dosa-55/"),
                (photo.GetProperty("file").GetString(), photo.GetProperty("credit").GetString(), photo.GetProperty("creditUrl").GetString()));

            Assert.Equal("400 Enter 2 to 60 characters to search photos.", Says(await Get($"?q=a&phone={phone}")));
            Assert.Equal("400 Choose a photo first.", Says(await Get($"/0?phone={phone}")));
            Assert.Equal("400 Update the app and try again.", Says(await Get("?q=dosa&phone=me")));
            Assert.StartsWith("502 Photo search is not available", Says(await Get($"?q=broken&phone={phone}")));

            for (var i = 3; i < OfflineMenuPhotos.PerPhone; i++) Assert.Equal(HttpStatusCode.OK, (await Get($"?q=dish%20{i}&phone={phone}")).Code);
            Assert.StartsWith("429 No more photo searches today.", Says(await Get($"?q=one%20more&phone={phone}")));
            Assert.Equal(HttpStatusCode.OK, (await Get($"?q=masala%20dosa&phone={phone}")).Code);
            Assert.Equal(HttpStatusCode.OK, (await Get($"?q=one%20more&phone={Guid.NewGuid():N}")).Code);
        }

        [Fact]
        public async Task The_offline_app_hears_that_the_photo_search_is_not_set_up()
        {
            var res = await Build(null).CreateClient().GetAsync($"{OfflineMenuPhotos.Address}?q=dosa&phone={Guid.NewGuid():N}");
            Assert.Equal(HttpStatusCode.Conflict, res.StatusCode);
            Assert.Contains("photos-not-set-up", await res.Content.ReadAsStringAsync());
        }
    }
}
