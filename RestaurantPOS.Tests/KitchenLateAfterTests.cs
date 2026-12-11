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
    // KDS4 (Mahesh, 10 Dec): a kitchen ticket turns orange at the owner's "Late after" minutes (1-120, default 15)
    // and red at twice that; the kitchen screen reads it from /api/store/settings. Only the owner (admin) changes it.
    public class KitchenLateAfterTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;
        public KitchenLateAfterTests(WebApplicationFactory<Program> factory) => _factory = factory;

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
        public async Task KDS4_Default_Is_15_Minutes_For_The_Kitchen()
        {
            using var f = Build();
            var s = await Get(As(f, "kitchen"), "/api/store/settings");
            Assert.Equal(15, (int)s["lateAfterMinutes"]!);
        }

        [Fact]
        public async Task KDS4_Owner_Sets_It_And_The_Kitchen_Sees_It()
        {
            using var f = Build();
            var admin = As(f, "admin");
            var body = await Get(admin, "/api/admin/settings");
            body["lateAfterMinutes"] = 20;
            var res = await Put(admin, body);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            Assert.Equal(20, (int)(await Get(As(f, "kitchen"), "/api/store/settings"))["lateAfterMinutes"]!);

            // An older screen that does not send it keeps the saved value.
            body = await Get(admin, "/api/admin/settings");
            body.Remove("lateAfterMinutes");
            Assert.Equal(HttpStatusCode.OK, (await Put(admin, body)).StatusCode);
            Assert.Equal(20, (int)(await Get(admin, "/api/store/settings"))["lateAfterMinutes"]!);
        }

        [Theory]
        [InlineData(0)]
        [InlineData(121)]
        [InlineData(-1)]
        public async Task KDS4_Out_Of_Range_Gives_400_With_The_Message(int minutes)
        {
            using var f = Build();
            var admin = As(f, "admin");
            var body = await Get(admin, "/api/admin/settings");
            body["lateAfterMinutes"] = minutes;
            var res = await Put(admin, body);
            Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
            Assert.Contains("Late after 1 to 120 minutes.", await res.Content.ReadAsStringAsync());
            Assert.Equal(15, (int)(await Get(As(f, "kitchen"), "/api/store/settings"))["lateAfterMinutes"]!);
        }

        [Theory]
        [InlineData("manager")]
        [InlineData("cashier")]
        public async Task KDS4_Manager_Or_Cashier_Cannot_Change_It(string role)
        {
            using var f = Build();
            var body = await Get(As(f, "admin"), "/api/admin/settings");
            body["lateAfterMinutes"] = 30;
            var res = await Put(As(f, role), body);
            Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
            Assert.Equal(15, (int)(await Get(As(f, "kitchen"), "/api/store/settings"))["lateAfterMinutes"]!);
        }
    }
}
