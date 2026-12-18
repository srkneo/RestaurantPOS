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
using POSSystem.Inventory;
using Xunit;

namespace RestaurantPOS.Tests
{
    // EXP1a: expiry date and batch on stock bought, first expiry first out, the expiry list and waste of an expired batch.
    public class StockExpiryTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public StockExpiryTests(WebApplicationFactory<Program> factory) => _factory = factory;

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
                    services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                    services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
                });
            });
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
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        // The outlet's today (the default zone when the test database has no outlet row).
        private static async Task<DateOnly> Today(WebApplicationFactory<Program> f)
        {
            using var scope = f.Services.CreateScope();
            return await scope.ServiceProvider.GetRequiredService<StockService>().LocalToday();
        }

        private static string Day(DateOnly d) => d.ToString("yyyy-MM-dd");

        private static async Task<int> AddItem(HttpClient manager, string name, decimal opening = 0m)
        {
            var created = await manager.PostAsync("/api/stock", Json(new { name, unit = "l", quantity = opening }));
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            return (await Read(created)).GetProperty("id").GetInt32();
        }

        // Moves a batch's date into the past (purchases with a past date are refused, so tests age them in the database).
        private static async Task Age(WebApplicationFactory<Program> f, int stockId, string batch, DateOnly expires)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var move = await db.StockMoves.IgnoreQueryFilters().SingleAsync(m => m.StockItemId == stockId && m.Batch == batch);
            move.ExpiresOn = expires;
            await db.SaveChangesAsync();
        }

        private static async Task<List<StockMove>> Batches(WebApplicationFactory<Program> f, int stockId)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            return await db.StockMoves.IgnoreQueryFilters().AsNoTracking()
                .Where(m => m.StockItemId == stockId && m.ExpiresOn != null).OrderBy(m => m.ExpiresOn).ToListAsync();
        }

        [Fact]
        public void Take_UsesTheEarliestExpiryFirst_ThenTheOldestDelivery_AndNeverGoesBelowZero()
        {
            var day = new DateOnly(2026, 12, 20);
            var late = new StockMove { Id = 1, ExpiresOn = day.AddDays(5), Remaining = 4m };
            var early = new StockMove { Id = 2, ExpiresOn = day, Remaining = 3m };
            var sameDayNewer = new StockMove { Id = 3, ExpiresOn = day, Remaining = 2m };
            var undated = new StockMove { Id = 4, Remaining = null };
            var batches = new List<StockMove> { late, early, sameDayNewer, undated };

            ExpiryRules.Take(batches, 4m);
            Assert.Equal(0m, early.Remaining);
            Assert.Equal(1m, sameDayNewer.Remaining);
            Assert.Equal(4m, late.Remaining);

            ExpiryRules.Take(batches, 100m);
            Assert.All(new[] { early, sameDayNewer, late }, b => Assert.Equal(0m, b.Remaining));
            Assert.Null(undated.Remaining);
        }

        [Fact]
        public void Take_NothingForZeroOrLess_AndUndatedStockIsNeverTouched()
        {
            var batch = new StockMove { Id = 1, ExpiresOn = new DateOnly(2026, 12, 20), Remaining = 2m };
            ExpiryRules.Take(new[] { batch }, 0m);
            ExpiryRules.Take(new[] { batch }, -3m);
            Assert.Equal(2m, batch.Remaining);
            var undated = new StockMove { Id = 2, Remaining = 5m };
            ExpiryRules.Take(new[] { undated }, 3m);
            Assert.Equal(5m, undated.Remaining);
        }

        [Fact]
        public async Task Purchase_WithExpiryAndBatch_IsABatch_AndUseTakesTheEarliestFirst()
        {
            using var f = Build();
            var manager = As(f, "manager");
            var today = await Today(f);
            var id = await AddItem(manager, "Milk", 2m);

            var late = await manager.PostAsync($"/api/stock/{id}/moves", Json(new { kind = "purchase", quantity = 10m, expiresOn = Day(today.AddDays(20)), batch = "B-LATE" }));
            Assert.Equal(HttpStatusCode.OK, late.StatusCode);
            var early = await manager.PostAsync($"/api/stock/{id}/moves", Json(new { kind = "purchase", quantity = 5m, expiresOn = Day(today.AddDays(3)), batch = "B-EARLY" }));
            Assert.Equal(17m, (await Read(early)).GetProperty("quantity").GetDecimal());

            var used = await As(f, "kitchen").PostAsync($"/api/stock/{id}/moves", Json(new { kind = "used", quantity = 7m }));
            Assert.Equal(10m, (await Read(used)).GetProperty("quantity").GetDecimal());

            var batches = await Batches(f, id);
            Assert.Equal("B-EARLY", batches[0].Batch);
            Assert.Equal(0m, batches[0].Remaining);
            Assert.Equal("B-LATE", batches[1].Batch);
            Assert.Equal(8m, batches[1].Remaining);

            var history = await Read(await manager.GetAsync($"/api/stock/{id}/moves"));
            var bought = history.EnumerateArray().First(m => m.GetProperty("batch").GetString() == "B-LATE");
            Assert.Equal(Day(today.AddDays(20)), bought.GetProperty("expiresOn").GetString());
        }

        [Fact]
        public async Task ALowerCount_TakesFromTheEarliestBatch_AHigherCountLeavesBatchesAlone()
        {
            using var f = Build();
            var manager = As(f, "manager");
            var today = await Today(f);
            var id = await AddItem(manager, "Curd");
            await manager.PostAsync($"/api/stock/{id}/moves", Json(new { kind = "purchase", quantity = 6m, expiresOn = Day(today.AddDays(2)), batch = "C1" }));
            await manager.PostAsync($"/api/stock/{id}/moves", Json(new { kind = "purchase", quantity = 6m, expiresOn = Day(today.AddDays(9)), batch = "C2" }));

            await manager.PostAsync($"/api/stock/{id}/moves", Json(new { kind = "count", quantity = 8m }));
            var batches = await Batches(f, id);
            Assert.Equal(2m, batches[0].Remaining);
            Assert.Equal(6m, batches[1].Remaining);

            await manager.PostAsync($"/api/stock/{id}/moves", Json(new { kind = "count", quantity = 20m }));
            batches = await Batches(f, id);
            Assert.Equal(2m, batches[0].Remaining);
            Assert.Equal(6m, batches[1].Remaining);
        }

        [Fact]
        public async Task ExpiryList_SplitsExpiredAndExpiringSoon_AndLeavesOutUsedUpAndLaterBatches()
        {
            using var f = Build();
            var manager = As(f, "manager");
            var today = await Today(f);
            var id = await AddItem(manager, "Paneer");
            foreach (var (batch, days) in new[] { ("OLD", 1), ("TODAY", 0), ("SOON", 7), ("LATER", 8), ("GONE", 2) })
                Assert.Equal(HttpStatusCode.OK, (await manager.PostAsync($"/api/stock/{id}/moves",
                    Json(new { kind = "purchase", quantity = 1m, expiresOn = Day(today.AddDays(days)), batch }))).StatusCode);
            await Age(f, id, "OLD", today.AddDays(-1));
            await Age(f, id, "GONE", today.AddDays(-3));
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var gone = await db.StockMoves.IgnoreQueryFilters().SingleAsync(m => m.Batch == "GONE");
                gone.Remaining = 0m;
                await db.SaveChangesAsync();
            }

            var list = await Read(await As(f, "cashier").GetAsync("/api/stock/expiry"));
            Assert.Equal(Day(today), list.GetProperty("today").GetString());
            Assert.Equal(7, list.GetProperty("days").GetInt32());
            var expired = list.GetProperty("expired").EnumerateArray().ToList();
            Assert.Single(expired);
            Assert.Equal("OLD", expired[0].GetProperty("batch").GetString());
            Assert.Equal(-1, expired[0].GetProperty("daysLeft").GetInt32());
            Assert.Equal("Paneer", expired[0].GetProperty("item").GetString());
            var expiring = list.GetProperty("expiring").EnumerateArray().Select(l => l.GetProperty("batch").GetString()).ToList();
            Assert.Equal(new[] { "TODAY", "SOON" }, expiring);

            var wider = await Read(await manager.GetAsync("/api/stock/expiry?days=30"));
            Assert.Equal(3, wider.GetProperty("expiring").GetArrayLength());
        }

        [Fact]
        public async Task StockWithNoExpiryDate_NeverShowsOnTheList()
        {
            using var f = Build();
            var manager = As(f, "manager");
            var id = await AddItem(manager, "Oil", 5m);
            await manager.PostAsync($"/api/stock/{id}/moves", Json(new { kind = "purchase", quantity = 3m }));

            var list = await Read(await manager.GetAsync("/api/stock/expiry?days=90"));
            Assert.Equal(0, list.GetProperty("expired").GetArrayLength());
            Assert.Equal(0, list.GetProperty("expiring").GetArrayLength());
            Assert.Empty(await Batches(f, id));
        }

        [Fact]
        public async Task WasteBatch_ThrowsAwayWhatIsLeft_OnceAndNeverBelowZero()
        {
            using var f = Build();
            var manager = As(f, "manager");
            var today = await Today(f);
            var id = await AddItem(manager, "Cream", 1m);
            await manager.PostAsync($"/api/stock/{id}/moves", Json(new { kind = "purchase", quantity = 4m, expiresOn = Day(today.AddDays(1)), batch = "CR9" }));
            await Age(f, id, "CR9", today.AddDays(-2));
            var batchId = (await Batches(f, id)).Single().Id;

            var wasted = await As(f, "kitchen").PostAsync($"/api/stock/batches/{batchId}/waste", null);
            Assert.Equal(HttpStatusCode.OK, wasted.StatusCode);
            Assert.Equal(1m, (await Read(wasted)).GetProperty("quantity").GetDecimal());
            var history = await Read(await manager.GetAsync($"/api/stock/{id}/moves"));
            Assert.Equal("Waste", history[0].GetProperty("kind").GetString());
            Assert.Equal(-4m, history[0].GetProperty("change").GetDecimal());
            Assert.Equal($"Expired CR9 {Day(today.AddDays(-2))}", history[0].GetProperty("note").GetString());
            Assert.Equal(0m, (await Batches(f, id)).Single().Remaining);

            var again = await manager.PostAsync($"/api/stock/batches/{batchId}/waste", null);
            Assert.Equal(HttpStatusCode.BadRequest, again.StatusCode);
            Assert.Contains("Nothing is left of this batch.", await again.Content.ReadAsStringAsync());
            Assert.Equal(0, (await Read(await manager.GetAsync("/api/stock/expiry"))).GetProperty("expired").GetArrayLength());
        }

        [Fact]
        public async Task WasteBatch_TakesAtMostTheItemQuantity()
        {
            using var f = Build();
            var manager = As(f, "manager");
            var today = await Today(f);
            var id = await AddItem(manager, "Butter");
            await manager.PostAsync($"/api/stock/{id}/moves", Json(new { kind = "purchase", quantity = 5m, expiresOn = Day(today.AddDays(3)), batch = "BT" }));
            var batchId = (await Batches(f, id)).Single().Id;
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var item = await db.StockItems.IgnoreQueryFilters().SingleAsync(s => s.Id == id);
                item.Quantity = 2m;
                await db.SaveChangesAsync();
            }

            var wasted = await manager.PostAsync($"/api/stock/batches/{batchId}/waste", null);
            Assert.Equal(0m, (await Read(wasted)).GetProperty("quantity").GetDecimal());
        }

        [Fact]
        public async Task BadExpiryAndBatch_GetFieldErrors()
        {
            using var f = Build();
            var manager = As(f, "manager");
            var today = await Today(f);
            var id = await AddItem(manager, "Ghee");

            async Task<string> Fails(object body)
            {
                var response = await manager.PostAsync($"/api/stock/{id}/moves", Json(body));
                Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
                return await response.Content.ReadAsStringAsync();
            }

            Assert.Contains("like 2026-12-31", await Fails(new { kind = "purchase", quantity = 1m, expiresOn = "31/12/2026" }));
            Assert.Contains("already past", await Fails(new { kind = "purchase", quantity = 1m, expiresOn = Day(today.AddDays(-1)) }));
            Assert.Contains("within 10 years", await Fails(new { kind = "purchase", quantity = 1m, expiresOn = Day(today.AddYears(11)) }));
            Assert.Contains("expiry date of this batch", await Fails(new { kind = "purchase", quantity = 1m, batch = "G1" }));
            Assert.Contains("at most 30 characters", await Fails(new { kind = "purchase", quantity = 1m, expiresOn = Day(today.AddDays(5)), batch = new string('x', 31) }));
            Assert.Equal(0m, (await Read((await manager.GetAsync("/api/stock")))).EnumerateArray().Single(s => s.GetProperty("id").GetInt32() == id).GetProperty("quantity").GetDecimal());
        }

        [Fact]
        public async Task ExpiryOnAUseOrWaste_IsIgnored_NoBatchIsMade()
        {
            using var f = Build();
            var manager = As(f, "manager");
            var today = await Today(f);
            var id = await AddItem(manager, "Sugar", 5m);
            var used = await manager.PostAsync($"/api/stock/{id}/moves", Json(new { kind = "used", quantity = 1m, expiresOn = Day(today.AddDays(5)), batch = "S1" }));
            Assert.Equal(HttpStatusCode.OK, used.StatusCode);
            Assert.Empty(await Batches(f, id));
        }

        [Fact]
        public async Task Batches_AreKeptPerBusinessAndOutlet()
        {
            using var f = Build();
            var manager = As(f, "manager");
            var today = await Today(f);
            var id = await AddItem(manager, "Khoa");
            await manager.PostAsync($"/api/stock/{id}/moves", Json(new { kind = "purchase", quantity = 2m, expiresOn = Day(today.AddDays(1)), batch = "K1" }));
            var batchId = (await Batches(f, id)).Single().Id;

            var other = As(f, "manager", "2");
            Assert.Equal(HttpStatusCode.NotFound, (await other.PostAsync($"/api/stock/batches/{batchId}/waste", null)).StatusCode);
            Assert.Equal(0, (await Read(await other.GetAsync("/api/stock/expiry"))).GetProperty("expiring").GetArrayLength());
            Assert.Equal(HttpStatusCode.NotFound, (await manager.PostAsync("/api/stock/batches/999999/waste", null)).StatusCode);
        }

        [Fact]
        public async Task WaiterCannotSeeOrWasteBatches()
        {
            using var f = Build();
            var waiter = As(f, "waiter");
            Assert.Equal(HttpStatusCode.Forbidden, (await waiter.GetAsync("/api/stock/expiry")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await waiter.PostAsync("/api/stock/batches/1/waste", null)).StatusCode);
        }
    }
}
