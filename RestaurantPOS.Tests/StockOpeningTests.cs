using System;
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
using Xunit;

namespace RestaurantPOS.Tests
{
    // FIX8: Create stock item in Sell from stock sends the quantity in stock now and the warn level to POST /api/stock.
    // The server keeps them and writes exactly one 'Opening stock' history line, like Add stock item on the Stock page.
    public class StockOpeningTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public StockOpeningTests(WebApplicationFactory<Program> factory) => _factory = factory;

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

        [Fact]
        public async Task OpeningQuantity_IsKept_WithWarnLevel_AndOneOpeningStockLine()
        {
            using var f = Build();
            var manager = As(f, "manager");
            var created = await manager.PostAsync("/api/stock", Json(new { name = "Ghee", unit = "kg", lowLevel = 1m, quantity = 5m }));
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            var ghee = await Read(created);
            var id = ghee.GetProperty("id").GetInt32();
            Assert.Equal(5m, ghee.GetProperty("quantity").GetDecimal());
            Assert.Equal(1m, ghee.GetProperty("lowLevel").GetDecimal());
            Assert.Equal("kg", ghee.GetProperty("unit").GetString());

            var moves = await Read(await manager.GetAsync($"/api/stock/{id}/moves"));
            Assert.Equal(1, moves.GetArrayLength());
            Assert.Equal("Count", moves[0].GetProperty("kind").GetString());
            Assert.Equal(5m, moves[0].GetProperty("change").GetDecimal());
            Assert.Equal(5m, moves[0].GetProperty("quantityAfter").GetDecimal());
            Assert.Equal("Opening stock", moves[0].GetProperty("note").GetString());
        }

        [Fact]
        public async Task OpeningQuantity_KeepsThreeDecimals()
        {
            using var f = Build();
            var manager = As(f, "manager");
            var milk = await Read(await manager.PostAsync("/api/stock", Json(new { name = "Buffalo milk", unit = "l", lowLevel = 0m, quantity = 2.125m })));
            Assert.Equal(2.125m, milk.GetProperty("quantity").GetDecimal());

            var moves = await Read(await manager.GetAsync($"/api/stock/{milk.GetProperty("id").GetInt32()}/moves"));
            Assert.Equal(1, moves.GetArrayLength());
            Assert.Equal(2.125m, moves[0].GetProperty("change").GetDecimal());
        }

        [Fact]
        public async Task ZeroOpeningQuantity_WritesNoHistoryLine()
        {
            using var f = Build();
            var manager = As(f, "manager");
            var butter = await Read(await manager.PostAsync("/api/stock", Json(new { name = "Butter", unit = "kg", lowLevel = 0m, quantity = 0m })));
            Assert.Equal(0m, butter.GetProperty("quantity").GetDecimal());

            var moves = await Read(await manager.GetAsync($"/api/stock/{butter.GetProperty("id").GetInt32()}/moves"));
            Assert.Equal(0, moves.GetArrayLength());
        }

        [Fact]
        public async Task BadOpeningQuantityOrWarnLevel_IsRefused_AndNothingIsCreated()
        {
            using var f = Build();
            var manager = As(f, "manager");

            var negative = await manager.PostAsync("/api/stock", Json(new { name = "Ghee", unit = "kg", lowLevel = 0m, quantity = -1m }));
            Assert.Equal(HttpStatusCode.BadRequest, negative.StatusCode);
            Assert.Contains("Enter a quantity from 0 up to 10,00,000.", await negative.Content.ReadAsStringAsync());

            var tooBig = await manager.PostAsync("/api/stock", Json(new { name = "Ghee", unit = "kg", lowLevel = 0m, quantity = 1000001m }));
            Assert.Equal(HttpStatusCode.BadRequest, tooBig.StatusCode);
            Assert.Contains("Enter a quantity from 0 up to 10,00,000.", await tooBig.Content.ReadAsStringAsync());

            var badLow = await manager.PostAsync("/api/stock", Json(new { name = "Ghee", unit = "kg", lowLevel = -1m, quantity = 5m }));
            Assert.Equal(HttpStatusCode.BadRequest, badLow.StatusCode);
            Assert.Contains("Enter a low level from 0 up to 10,00,000.", await badLow.Content.ReadAsStringAsync());

            Assert.Equal(0, (await Read(await manager.GetAsync("/api/stock"))).GetArrayLength());
        }

        [Fact]
        public async Task CashierCannotCreate_AndAnotherBusinessNeverSeesIt()
        {
            using var f = Build();
            var cashier = await As(f, "cashier").PostAsync("/api/stock", Json(new { name = "Tea", unit = "kg", lowLevel = 0m, quantity = 5m }));
            Assert.Equal(HttpStatusCode.Forbidden, cashier.StatusCode);
            Assert.Equal("", await cashier.Content.ReadAsStringAsync());

            var manager = As(f, "manager");
            var id = (await Read(await manager.PostAsync("/api/stock", Json(new { name = "Ghee", unit = "kg", lowLevel = 1m, quantity = 5m })))).GetProperty("id").GetInt32();
            Assert.Equal(1, (await Read(await manager.GetAsync("/api/stock"))).GetArrayLength());

            var other = As(f, "manager", "2");
            Assert.Equal(0, (await Read(await other.GetAsync("/api/stock"))).GetArrayLength());
            Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/api/stock/{id}/moves")).StatusCode);
        }
    }
}
