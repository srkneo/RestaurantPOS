using System;
using System.Linq;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;
using POSSystem.Data;
using POSSystem.Inventory;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // EXP1a on real PostgreSQL: the new StockMoves columns (date, batch, numeric(12,3) remaining) and a sale taking from the batch that expires first.
    [Collection("Postgres")]
    public class StockExpiryPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public StockExpiryPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        private bool DockerMissing()
        {
            if (_pg.Container != null) return false;
            Assert.True(string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CI")), "Docker is required in CI: " + _pg.DockerError);
            return true;
        }

        private WebApplicationFactory<Program> CreateFactory()
        {
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "exp1a_" + Guid.NewGuid().ToString("N") }.ConnectionString;
            return _factory.WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Development");
                builder.UseSetting("Admin:Email", "admin@test.local");
                builder.UseSetting("Admin:Password", "Test-Passw0rd!");
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseNpgsql(cs));
                });
            });
        }

        private static async Task<System.Net.Http.HttpClient> SignIn(WebApplicationFactory<Program> factory)
        {
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);
            return client;
        }

        // A safe business-day start hour, a stock item "Exp1a Pg Paneer" (kg, 0) and a menu item sold by kg linked to it.
        private static async Task<(int MenuItemId, int StockId)> AddLinkedPaneer(WebApplicationFactory<Program> factory)
        {
            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = await db.Tenants.IgnoreQueryFilters().SingleAsync(t => t.Id == 1);
            tenant.Capabilities = null;
            var outlet = await db.Outlets.IgnoreQueryFilters().SingleAsync(o => o.Id == 1);
            outlet.BusinessDayStartHour = TestBusinessDay.SafeStartHour(outlet.TimeZone, DateTime.UtcNow);
            var category = new MenuCategory { Name = "Exp1a Pg Dairy", SortOrder = 1 };
            db.MenuCategories.Add(category);
            var stock = new StockItem { Name = "Exp1a Pg Paneer", Unit = "kg", Quantity = 0m };
            db.StockItems.Add(stock);
            await db.SaveChangesAsync();
            var item = new MenuItem { Name = "Exp1a Pg Paneer", Price = 400m, Category = "Exp1a Pg Dairy", CategoryId = category.Id, SellUnit = "kg" };
            db.MenuItems.Add(item);
            await db.SaveChangesAsync();
            db.StockLinks.Add(new StockLink { MenuItemId = item.Id, StockItemId = stock.Id });
            await db.SaveChangesAsync();
            return (item.Id, stock.Id);
        }

        [Fact]
        public async Task ASale_TakesFromTheBatchThatExpiresFirst_AndTheListAndWasteWork()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = await SignIn(factory);
            var (menuItemId, stockId) = await AddLinkedPaneer(factory);
            DateOnly today;
            using (var scope = factory.Services.CreateScope())
                today = await scope.ServiceProvider.GetRequiredService<StockService>().LocalToday();

            Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync($"/api/stock/{stockId}/moves",
                new { kind = "purchase", quantity = 2m, expiresOn = today.AddDays(10).ToString("yyyy-MM-dd"), batch = "PG-LATE" })).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await client.PostAsJsonAsync($"/api/stock/{stockId}/moves",
                new { kind = "purchase", quantity = 0.5m, expiresOn = today.AddDays(2).ToString("yyyy-MM-dd"), batch = "PG-EARLY" })).StatusCode);

            var order = await client.PostAsJsonAsync("/api/orders", new { orderType = "Takeaway", customerName = "Exp1a Pg", clientOrderId = Guid.NewGuid(), items = new[] { new { menuItemId, quantity = 1, measure = 0.75m } } });
            Assert.Equal(HttpStatusCode.OK, order.StatusCode);
            var orderId = JsonDocument.Parse(await order.Content.ReadAsStringAsync()).RootElement.GetProperty("orderId").GetInt32();
            Assert.Equal(HttpStatusCode.OK, (await client.PutAsJsonAsync($"/api/orders/{orderId}/status", new { status = "Completed" })).StatusCode);

            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var batches = await db.StockMoves.IgnoreQueryFilters().AsNoTracking()
                    .Where(m => m.StockItemId == stockId && m.ExpiresOn != null).OrderBy(m => m.ExpiresOn).ToListAsync();
                Assert.Equal("PG-EARLY", batches[0].Batch);
                Assert.Equal(0m, batches[0].Remaining);
                Assert.Equal(1.75m, batches[1].Remaining);
                Assert.Equal(today.AddDays(10), batches[1].ExpiresOn);
                Assert.Equal(1.75m, (await db.StockItems.IgnoreQueryFilters().AsNoTracking().SingleAsync(s => s.Id == stockId)).Quantity);
            }

            var list = JsonDocument.Parse(await (await client.GetAsync("/api/stock/expiry?days=30")).Content.ReadAsStringAsync()).RootElement;
            var line = list.GetProperty("expiring").EnumerateArray().Single();
            Assert.Equal("PG-LATE", line.GetProperty("batch").GetString());
            Assert.Equal(1.75m, line.GetProperty("remaining").GetDecimal());

            var wasted = await client.PostAsync($"/api/stock/batches/{line.GetProperty("batchId").GetInt32()}/waste", null);
            Assert.Equal(HttpStatusCode.OK, wasted.StatusCode);
            Assert.Equal(0m, JsonDocument.Parse(await wasted.Content.ReadAsStringAsync()).RootElement.GetProperty("quantity").GetDecimal());
        }
    }
}
