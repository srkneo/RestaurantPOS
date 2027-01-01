using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using POSSystem.Data;
using POSSystem.Logging;
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Threading.Tasks;
using Xunit;

namespace RestaurantPOS.Tests
{
    public class ClientErrorTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public ClientErrorTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private sealed class CaptureProvider : ILoggerProvider
        {
            public readonly ConcurrentQueue<string> Lines = new();
            public ILogger CreateLogger(string categoryName) => new Capture(this, categoryName);
            public void Dispose() { }

            private sealed class Capture : ILogger
            {
                private readonly CaptureProvider _p;
                private readonly string _cat;
                public Capture(CaptureProvider p, string cat) { _p = p; _cat = cat; }
                public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
                public bool IsEnabled(LogLevel logLevel) => true;
                public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
                {
                    if (_cat == "BrowserErrors") _p.Lines.Enqueue(logLevel + " " + formatter(state, exception));
                }
            }
        }

        private sealed class FakeClock : ClientErrorClock
        {
            public DateTimeOffset Now = new(2026, 12, 6, 10, 0, 0, TimeSpan.Zero);
            public override DateTimeOffset UtcNow => Now;
        }

        private (HttpClient client, CaptureProvider logs, FakeClock clock) Build()
        {
            var dbName = Guid.NewGuid().ToString();
            var logs = new CaptureProvider();
            var clock = new FakeClock();
            var client = _factory.WithWebHostBuilder(builder =>
            {
                builder.ConfigureLogging(l => l.AddProvider(logs));
                builder.UseSetting("TestServers:RateLimits", "true");
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                    services.AddSingleton<ClientErrorClock>(clock);
                });
            }).CreateClient();
            return (client, logs, clock);
        }

        // BUGFIX1d2: real browser errors now log at Error (updated ON PURPOSE from Warning) with version and top 5 frames.
        [Fact]
        public async Task Report_IsLogged_AtError_WithVersion_AndFirstFiveFrames()
        {
            var (client, logs, _) = Build();
            var stack = string.Join("\n", new[]
            {
                "TypeError: Cannot read properties of undefined (reading 'price')",
                "    at f1 (https://pos.example.com/assets/index-abc.js:1:101)",
                "    at f2 (https://pos.example.com/assets/index-abc.js:1:102)",
                "    at f3 (https://pos.example.com/assets/index-abc.js:1:103)",
                "    at f4 (https://pos.example.com/assets/index-abc.js:1:104)",
                "    at f5 (https://pos.example.com/assets/index-abc.js:1:105)",
                "    at f6 (https://pos.example.com/assets/index-abc.js:1:106)"
            });

            var res = await client.PostAsJsonAsync("/api/client-errors", new
            {
                message = "TypeError: Cannot read properties of undefined (reading 'price')",
                stack,
                url = "/pos",
                source = "error",
                version = "2.5.8"
            });

            Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
            var line = Assert.Single(logs.Lines);
            Assert.StartsWith("Error ", line);
            Assert.Contains("Cannot read properties of undefined", line);
            Assert.Contains("on /pos (error) v2.5.8", line);
            Assert.Contains("f1", line);
            Assert.Contains("f5", line);
            Assert.DoesNotContain("f6", line);
        }

        // OFFA20a: the page of the offline Android app comes from another address than the server, so the browser asks first.
        [Fact]
        public async Task The_offline_Android_app_reports_too_and_only_that_app()
        {
            var (client, logs, _) = Build();
            async Task<string?> Allowed(string origin)
            {
                var ask = new HttpRequestMessage(HttpMethod.Options, ClientErrors.OfflineAppAddress);
                ask.Headers.Add("Origin", origin);
                ask.Headers.Add("Access-Control-Request-Method", "POST");
                ask.Headers.Add("Access-Control-Request-Headers", "content-type");
                var answer = await client.SendAsync(ask);
                return answer.Headers.TryGetValues("Access-Control-Allow-Origin", out var all) ? all.Single() : null;
            }
            Assert.Equal("https://appassets.androidplatform.net", await Allowed("https://appassets.androidplatform.net"));
            Assert.Null(await Allowed("https://somebody.example"));

            var res = await client.PostAsJsonAsync(ClientErrors.OfflineAppAddress, new { message = "Error: no such table", stack = "    at one (/assets/index-1.js:1:5)", url = "/pos", source = "offline engine", version = "3.3.0" });
            Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
            Assert.Contains("on /pos (offline engine) v3.3.0", Assert.Single(logs.Lines));
        }

        [Theory]
        [InlineData("ResizeObserver loop limit exceeded", "at window (https://pos/assets/index-1.js:1:1)")]
        [InlineData("ResizeObserver loop completed with undelivered notifications.", null)]
        [InlineData("Script error.", "")]
        [InlineData("Script error.", "   ")]
        [InlineData("TypeError: ext fail", "Error: ext fail\n    at inject (chrome-extension://abcdef/content.js:10:2)")]
        [InlineData("TypeError: ff fail", "fn@moz-extension://1234/bg.js:4:8")]
        [InlineData("Error: safari fail", "fn@safari-extension://999/app.js:1:1")]
        [InlineData("TypeError: Failed to fetch dynamically imported module: https://pos/assets/chunk.js", "at import")]
        [InlineData("ChunkLoadError: Loading chunk 14 failed.", "at https://pos/assets/index-1.js:1:1")]
        [InlineData("TypeError: Importing a module script failed.", "at https://pos/assets/index-1.js:1:1")]
        public async Task Noise_IsDropped_WithoutLogging(string message, string? stack)
        {
            var (client, logs, _) = Build();
            var res = await client.PostAsJsonAsync("/api/client-errors", new { message, stack, url = "/pos", source = "error", version = "2.5.8" });
            Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
            Assert.Empty(logs.Lines);
        }

        [Fact]
        public async Task MixedExtensionAndAppStack_IsKept()
        {
            var (client, logs, _) = Build();
            var stack = "at handleClick (https://pos.example.com/assets/index-1.js:1:200)\n    at chrome-extension://abcdef/wrap.js:5:1";
            var res = await client.PostAsJsonAsync("/api/client-errors", new { message = "Click failed", stack, url = "/pos", source = "error", version = "2.5.8" });
            Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
            var line = Assert.Single(logs.Lines);
            Assert.StartsWith("Error ", line);
        }

        [Fact]
        public async Task DuplicateWithin10Minutes_LogsOnce_ThenEmitsSeenCountAfterWindow()
        {
            var (client, logs, clock) = Build();
            var payload = new
            {
                message = "ReferenceError: x is not defined",
                stack = "    at onTap (https://pos.example.com/assets/index-1.js:1:55)",
                url = "/pos",
                source = "error",
                version = "2.5.8"
            };

            for (var i = 0; i < 7; i++)
            {
                clock.Now = clock.Now.AddSeconds(30);
                var res = await client.PostAsJsonAsync("/api/client-errors", payload);
                Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
            }

            Assert.Single(logs.Lines);

            // After 10 minutes elapse, the next report flushes the seen count for the expired window.
            clock.Now = clock.Now.AddMinutes(11);
            await client.PostAsJsonAsync("/api/client-errors", new
            {
                message = "Different crash later",
                stack = "    at other (https://pos.example.com/assets/index-1.js:1:99)",
                url = "/orders",
                source = "error",
                version = "2.5.8"
            });

            Assert.Equal(3, logs.Lines.Count);
            Assert.Contains(logs.Lines, l => l.Contains("ReferenceError: x is not defined") && l.Contains("seen 7 times"));
        }

        [Fact]
        public async Task SameMessage_DifferentFirstFrame_LogsTwice()
        {
            var (client, logs, _) = Build();
            await client.PostAsJsonAsync("/api/client-errors", new { message = "Boom", stack = "at a.js:1:1", url = "/pos", source = "error" });
            await client.PostAsJsonAsync("/api/client-errors", new { message = "Boom", stack = "at b.js:2:2", url = "/pos", source = "error" });
            Assert.Equal(2, logs.Lines.Count);
        }

        [Fact]
        public async Task UrlQueryStringAndFragment_AreNeverLogged()
        {
            var (client, logs, _) = Build();
            await client.PostAsJsonAsync("/api/client-errors", new { message = "Crash A", url = "/pos?phone=9876543210&token=secret#hash", source = "error" });
            await client.PostAsJsonAsync("/api/client-errors", new { message = "Crash B", url = "https://shop.example.com/orders?id=99&secret=abc", source = "error" });

            var joined = string.Join("\n", logs.Lines);
            Assert.Contains("on /pos ", joined);
            Assert.Contains("on /orders ", joined);
            Assert.DoesNotContain("9876543210", joined);
            Assert.DoesNotContain("secret", joined);
            Assert.DoesNotContain("hash", joined);
            Assert.DoesNotContain("?", joined);
        }

        [Fact]
        public async Task EmptyMessage_IsRejected()
        {
            var (client, logs, _) = Build();
            var res = await client.PostAsJsonAsync("/api/client-errors", new { message = "  ", url = "/pos" });
            Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
            Assert.Empty(logs.Lines);
        }

        [Fact]
        public async Task LongFieldsAndVersion_AreCut()
        {
            var (client, logs, _) = Build();
            var res = await client.PostAsJsonAsync("/api/client-errors", new
            {
                message = new string('m', 3000),
                url = "/" + new string('u', 600),
                source = new string('s', 100),
                version = new string('9', 100)
            });
            Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
            var line = Assert.Single(logs.Lines);
            Assert.Contains(new string('m', ClientErrors.MaxMessage), line);
            Assert.DoesNotContain(new string('m', ClientErrors.MaxMessage + 1), line);
            Assert.DoesNotContain(new string('u', ClientErrors.MaxUrl + 1), line);
            Assert.DoesNotContain(new string('s', ClientErrors.MaxSource + 1), line);
            Assert.DoesNotContain(new string('9', ClientErrors.MaxVersion + 1), line);
        }

        [Fact]
        public async Task AnonymousPost_IsRateLimited()
        {
            var (client, _, _) = Build();
            var codes = new List<HttpStatusCode>();
            for (var i = 0; i < RateLimits.DefaultQrPerMinute + 5; i++)
            {
                var res = await client.PostAsJsonAsync("/api/client-errors", new { message = $"Rate error {i}", url = "/pos" });
                codes.Add(res.StatusCode);
            }
            Assert.Contains(HttpStatusCode.NoContent, codes);
            Assert.Contains(HttpStatusCode.TooManyRequests, codes);
        }

        [Fact]
        public async Task FakeLogLines_AreFlattened()
        {
            var (client, logs, _) = Build();
            await client.PostAsJsonAsync("/api/client-errors", new { message = "real\r\nERROR fake line\u001b[31m", url = "/pos\nx" });
            var line = Assert.Single(logs.Lines);
            var firstLine = line.Split('\n')[0];
            Assert.Contains("real  ERROR fake line", firstLine);
            // char check: a string search ignores control characters under ICU and "finds" them at position 0.
            Assert.False(line.Contains('\u001b'), "escape character left in the log line");
        }

        [Fact]
        public void Cut_RemovesControlCharacters_KeepsStackLines()
        {
            Assert.Equal("a b", ClientErrors.Cut("a\tb", 10));
            Assert.Equal("ab", ClientErrors.Cut("abcdef", 2));
            Assert.Equal("", ClientErrors.Cut(null, 5));
            Assert.Equal("l1\nl2", ClientErrors.Cut("l1\nl2", 50, keepNewLines: true));
        }
    }
}
