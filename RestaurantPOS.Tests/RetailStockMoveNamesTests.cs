using System;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // FIX03 (Mahesh, 15 Dec 2026): the Moves list names the person who made each move (display name, else email),
    // instead of the user id.
    public class RetailStockMoveNamesTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public RetailStockMoveNamesTests(WebApplicationFactory<Program> factory)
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

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string? userId = null)
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", "1");
            client.DefaultRequestHeaders.Add("X-Test-Outlet", "1");
            if (userId != null) client.DefaultRequestHeaders.Add("X-Test-User", userId);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response, HttpStatusCode expected = HttpStatusCode.OK)
        {
            var body = await response.Content.ReadAsStringAsync();
            Assert.True(response.StatusCode == expected, $"expected {(int)expected}, got {(int)response.StatusCode}: {body}");
            using var doc = JsonDocument.Parse(body);
            return doc.RootElement.Clone();
        }

        private static async Task<string> AddUser(WebApplicationFactory<Program> f, string email, string? displayName)
        {
            using var scope = f.Services.CreateScope();
            var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
            var user = new AppUser { UserName = email, Email = email, DisplayName = displayName, TenantId = 1, OutletId = 1 };
            Assert.True((await users.CreateAsync(user, "Test#12345")).Succeeded);
            return user.Id;
        }

        [Fact]
        public async Task Moves_name_the_person_by_display_name_or_email()
        {
            using var f = Build();
            var asha = await AddUser(f, "asha@kirana.in", "Asha Patel");
            var ravi = await AddUser(f, "ravi@kirana.in", null);
            var owner = As(f, "admin", asha);
            var added = await Read(await owner.PostAsync("/api/retail/products",
                Json(new { name = "Lifebuoy Soap", gstRate = 5m, mrp = 40m, sellingPrice = 40m, costPrice = 30m, unit = "pack" })), HttpStatusCode.Created);
            var soap = added.GetProperty("id").GetInt32();

            await Read(await owner.PostAsync($"/api/retail/stock/{soap}/count", Json(new { counted = 10m })));
            await Read(await As(f, "manager", ravi).PostAsync($"/api/retail/stock/{soap}/damage", Json(new { quantity = 1m, note = "Torn pack" })));
            await Read(await As(f, "admin").PostAsync($"/api/retail/stock/{soap}/count", Json(new { counted = 8m })));

            var moves = await Read(await owner.GetAsync($"/api/retail/stock/{soap}/moves"));
            Assert.Equal(3, moves.GetArrayLength());
            // Newest first: a move by a user the shop does not know keeps no name (negative), then email, then display name.
            Assert.Equal(JsonValueKind.Null, moves[0].GetProperty("by").ValueKind);
            Assert.Equal("ravi@kirana.in", moves[1].GetProperty("by").GetString());
            Assert.Equal(ravi, moves[1].GetProperty("createdBy").GetString());
            Assert.Equal("Asha Patel", moves[2].GetProperty("by").GetString());
            Assert.Equal(asha, moves[2].GetProperty("createdBy").GetString());
        }
    }
}
