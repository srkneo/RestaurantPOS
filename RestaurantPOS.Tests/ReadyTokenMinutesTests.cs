using System;
using System.Collections.Generic;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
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
    // KDSR2 (Mahesh, 9 Dec): how long a ready token stays on the token and kitchen screens is an owner setting
    // (minutes, 1-240, default 15), read by the screens from /api/store/settings.
    public class ReadyTokenMinutesTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;
        public ReadyTokenMinutesTests(WebApplicationFactory<Program> factory) => _factory = factory;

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

        private static HttpClient As(WebApplicationFactory<Program> f, string role)
        {
            var c = f.CreateClient();
            c.DefaultRequestHeaders.Add("X-Test-Role", role);
            c.DefaultRequestHeaders.Add("X-Test-Tenant", "1");
            return c;
        }

        private static async Task<JsonObject> Get(HttpClient c, string url)
        {
            var res = await c.GetAsync(url);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            return JsonNode.Parse(await res.Content.ReadAsStringAsync())!.AsObject();
        }

        private static Task<HttpResponseMessage> Put(HttpClient c, JsonObject body) =>
            c.PutAsync("/api/admin/settings", new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json"));

        [Fact]
        public async Task KDSR2_Default_Is_15_Minutes_For_The_Screens()
        {
            using var f = Build();
            var s = await Get(As(f, "kitchen"), "/api/store/settings");
            Assert.Equal(15, (int)s["readyTokenMinutes"]!);
        }

        [Fact]
        public async Task KDSR2_Owner_Sets_It_And_The_Screens_See_It()
        {
            using var f = Build();
            var admin = As(f, "admin");
            var body = await Get(admin, "/api/admin/settings");
            body["readyTokenMinutes"] = 30;
            var res = await Put(admin, body);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            Assert.Equal(30, (int)(await Get(As(f, "kitchen"), "/api/store/settings"))["readyTokenMinutes"]!);

            body = await Get(admin, "/api/admin/settings");
            body.Remove("readyTokenMinutes");
            Assert.Equal(HttpStatusCode.OK, (await Put(admin, body)).StatusCode);
            Assert.Equal(30, (int)(await Get(admin, "/api/store/settings"))["readyTokenMinutes"]!);
        }

        [Theory]
        [InlineData(0)]
        [InlineData(241)]
        [InlineData(-5)]
        public async Task KDSR2_Out_Of_Range_Gives_400_With_The_Message(int minutes)
        {
            using var f = Build();
            var admin = As(f, "admin");
            var body = await Get(admin, "/api/admin/settings");
            body["readyTokenMinutes"] = minutes;
            var res = await Put(admin, body);
            Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
            Assert.Contains("Show ready tokens for 1 to 240 minutes.", await res.Content.ReadAsStringAsync());
        }
    }
}
