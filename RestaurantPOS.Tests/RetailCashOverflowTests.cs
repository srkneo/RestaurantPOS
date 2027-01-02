using System;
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
    // SALEFIX1: scanning a 13-digit barcode into Cash received must return 400, not Postgres 22003 numeric overflow 500.
    public class RetailCashOverflowTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailCashOverflowTests(WebApplicationFactory<Program> factory)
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

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        [Fact]
        public async Task Barcode_sized_cash_returns_400_instead_of_overflow()
        {
            using var f = Build();
            var owner = f.CreateClient();
            owner.DefaultRequestHeaders.Add("X-Test-Role", "admin");
            owner.DefaultRequestHeaders.Add("X-Test-Tenant", "1");
            owner.DefaultRequestHeaders.Add("X-Test-Outlet", "1");

            var created = await owner.PostAsync("/api/retail/products",
                Json(new { name = "Salt", gstRate = 5m, mrp = 30m, sellingPrice = 28m, costPrice = 20m, unit = "pack" }));
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            using var doc = JsonDocument.Parse(await created.Content.ReadAsStringAsync());
            var productId = doc.RootElement.GetProperty("id").GetInt32();

            var res = await owner.PostAsync("/api/retail/sales",
                Json(new { lines = new[] { new { productId, quantity = 1 } }, cash = 8901000000019m }));
            var body = await res.Content.ReadAsStringAsync();
            Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
            Assert.Contains("Cash received is too large", body);
        }
    }
}
