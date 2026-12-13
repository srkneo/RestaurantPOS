using System;
using System.Net;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Logging;
using Xunit;

namespace RestaurantPOS.Tests
{
    // QA5a: request and error counts for the release watch.
    public class ErrorCountsTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private static readonly DateTime At = new(2026, 12, 13, 6, 0, 0, DateTimeKind.Utc);
        private readonly WebApplicationFactory<Program> _factory;

        public ErrorCountsTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private WebApplicationFactory<Program> Build()
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder =>
            {
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                });
            });
        }

        private static HttpContext Request(string path)
        {
            var context = new DefaultHttpContext();
            context.Request.Path = path;
            return context;
        }

        private static async Task<JsonElement> Counts(HttpClient client)
        {
            var res = await client.GetAsync("/health/errors");
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        [Fact]
        public void Counter_CountsRequestsAndOnlyServerErrors()
        {
            var counter = new ErrorCounter();
            counter.Record(200, At);
            counter.Record(404, At);
            counter.Record(401, At);
            counter.Record(500, At);
            counter.Record(503, At.AddSeconds(30));
            var (requests, errors, hourRequests, hourErrors) = counter.Snapshot(At.AddMinutes(1));
            Assert.Equal(5, requests);
            Assert.Equal(2, errors);
            Assert.Equal(5, hourRequests);
            Assert.Equal(2, hourErrors);
        }

        [Fact]
        public void Counter_LastHourDropsOldMinutes_TotalsStay()
        {
            var counter = new ErrorCounter();
            counter.Record(500, At);
            counter.Record(200, At.AddMinutes(30));
            var later = counter.Snapshot(At.AddMinutes(61));
            Assert.Equal(2, later.Requests);
            Assert.Equal(1, later.Errors);
            Assert.Equal(1, later.LastHourRequests);
            Assert.Equal(0, later.LastHourErrors);
            var muchLater = counter.Snapshot(At.AddHours(3));
            Assert.Equal(0, muchLater.LastHourRequests);
        }

        [Fact]
        public void Counter_SameSlotAnHourLater_StartsAgain()
        {
            var counter = new ErrorCounter();
            counter.Record(500, At);
            counter.Record(200, At.AddMinutes(60));
            var now = counter.Snapshot(At.AddMinutes(60));
            Assert.Equal(1, now.LastHourRequests);
            Assert.Equal(0, now.LastHourErrors);
        }

        [Fact]
        public void Counter_EmptyShowsZeros()
        {
            var (requests, errors, hourRequests, hourErrors) = new ErrorCounter().Snapshot(At);
            Assert.Equal(0, requests + errors + hourRequests + hourErrors);
        }

        [Fact]
        public async Task Middleware_ACrash_IsCountedAndStillThrown()
        {
            var counter = new ErrorCounter();
            await Assert.ThrowsAsync<InvalidOperationException>(() =>
                ErrorCounts.Count(Request("/api/orders"), () => throw new InvalidOperationException("boom"), counter, At));
            Assert.Equal(1, counter.Snapshot(At).Errors);
        }

        [Fact]
        public async Task Middleware_UsesTheFinalStatus()
        {
            var counter = new ErrorCounter();
            var failing = Request("/api/orders");
            await ErrorCounts.Count(failing, () => { failing.Response.StatusCode = 503; return Task.CompletedTask; }, counter, At);
            var missing = Request("/api/orders/99");
            await ErrorCounts.Count(missing, () => { missing.Response.StatusCode = 404; return Task.CompletedTask; }, counter, At);
            var snap = counter.Snapshot(At);
            Assert.Equal(2, snap.Requests);
            Assert.Equal(1, snap.Errors);
        }

        [Theory]
        [InlineData("/health")]
        [InlineData("/health/ready")]
        [InlineData("/health/errors")]
        [InlineData("/orderHub/negotiate")]
        public async Task Middleware_SkipsHealthChecksAndTheOrderHub(string path)
        {
            var counter = new ErrorCounter();
            var context = Request(path);
            var ran = false;
            await ErrorCounts.Count(context, () => { ran = true; context.Response.StatusCode = 500; return Task.CompletedTask; }, counter, At);
            Assert.True(ran);
            Assert.Equal(0, counter.Snapshot(At).Requests);
        }

        [Fact]
        public async Task Endpoint_IsPublic_AndShowsOnlyCounts()
        {
            var f = Build();
            var res = await f.CreateClient().GetAsync("/health/errors");
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var text = await res.Content.ReadAsStringAsync();
            using var doc = JsonDocument.Parse(text);
            var root = doc.RootElement;
            Assert.False(string.IsNullOrEmpty(root.GetProperty("version").GetString()));
            Assert.True(root.GetProperty("uptimeSeconds").GetInt64() >= 0);
            Assert.True(root.GetProperty("requests").GetInt64() >= 0);
            Assert.True(root.GetProperty("errors").GetInt64() >= 0);
            Assert.True(root.GetProperty("lastHourRequests").GetInt32() >= 0);
            Assert.True(root.GetProperty("lastHourErrors").GetInt32() >= 0);
            Assert.DoesNotContain("ConnectionString", text, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("password", text, StringComparison.OrdinalIgnoreCase);
            Assert.DoesNotContain("/api/", text, StringComparison.OrdinalIgnoreCase);
        }

        [Fact]
        public async Task Endpoint_CountsOtherRequests_ButNotHealthChecks()
        {
            var f = Build();
            var client = f.CreateClient();
            var before = await Counts(client);
            await client.GetAsync("/health/version");
            await client.GetAsync("/health");
            var afterHealth = await Counts(client);
            Assert.Equal(before.GetProperty("requests").GetInt64(), afterHealth.GetProperty("requests").GetInt64());

            var refused = await client.GetAsync("/api/platform/diagnostics");
            Assert.True((int)refused.StatusCode < 500);
            var after = await Counts(client);
            Assert.Equal(before.GetProperty("requests").GetInt64() + 1, after.GetProperty("requests").GetInt64());
            Assert.Equal(before.GetProperty("errors").GetInt64(), after.GetProperty("errors").GetInt64());
        }
    }
}
