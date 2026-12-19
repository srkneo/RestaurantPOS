using System;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // SIGN1a (Mahesh, 19 Dec 2026): one free trial per mobile number, so the same restaurant cannot open trial after trial
    // with made-up emails. The number is compared by its last 10 digits (spaces and +91 do not matter).
    public class SignupMobileTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string PlatformEmail = "owner@pos.local";
        private const string PlatformPassword = "Platform#2026x";
        private const string OwnerPassword = "Owner#2026xy";
        private readonly WebApplicationFactory<Program> _factory;

        public SignupMobileTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
        }

        private WebApplicationFactory<Program> Build()
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder =>
            {
                builder.UseSetting("Platform:Email", PlatformEmail);
                builder.UseSetting("Platform:Password", PlatformPassword);
                builder.UseSetting("LaunchOffer:Places", "0"); // LCH1a: these tests check normal prices; LaunchOfferTests checks the offer
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                });
            });
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static async Task<HttpClient> SignedIn(WebApplicationFactory<Program> f, string email, string password)
        {
            var client = f.CreateClient();
            Assert.Equal(HttpStatusCode.OK, (await client.PostAsync("/api/auth/login", Json(new { email, password }))).StatusCode);
            return client;
        }

        private static object Signup(string email, string phone = "98250 12345") => new
        {
            restaurantName = "Patel Cafe", ownerName = "Kiran Patel", ownerEmail = email, ownerPhone = phone, ownerPassword = OwnerPassword
        };

        [Fact]
        public async Task SecondSignup_WithTheSameMobile_IsRefused_EvenWrittenDifferently()
        {
            var f = Build();
            var anon = f.CreateClient();
            Assert.Equal(HttpStatusCode.OK, (await anon.PostAsync("/api/signup", Json(Signup("first@cafe.local", "98250 12345")))).StatusCode);
            foreach (var same in new[] { "9825012345", "+91 98250 12345", "+91-9825012345" })
            {
                var email = $"other-{Guid.NewGuid():N}@cafe.local";
                var again = await anon.PostAsync("/api/signup", Json(Signup(email, same)));
                Assert.Equal(HttpStatusCode.BadRequest, again.StatusCode);
                var text = await again.Content.ReadAsStringAsync();
                Assert.Contains("ownerphone", text);
                Assert.Contains("already has a business", text);
                // Negative: no account was made for the refused signup.
                Assert.NotEqual(HttpStatusCode.OK, (await f.CreateClient().PostAsync("/api/auth/login", Json(new { email, password = OwnerPassword }))).StatusCode);
            }
        }

        [Fact]
        public async Task AnotherMobile_CanSignUp()
        {
            var f = Build();
            var anon = f.CreateClient();
            Assert.Equal(HttpStatusCode.OK, (await anon.PostAsync("/api/signup", Json(Signup("one@cafe.local", "98250 12345")))).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await anon.PostAsync("/api/signup", Json(Signup("two@cafe.local", "98250 12346")))).StatusCode);
        }

        [Theory]
        [InlineData("98250 12345", "9825012345")]
        [InlineData("+91 98250 12345", "9825012345")]
        [InlineData("+91-9825012345", "9825012345")]
        [InlineData(null, "")]
        public void MobileDigits_KeepsTheLast10Digits(string? typed, string digits) =>
            Assert.Equal(digits, SubscriptionEndpoints.MobileDigits(typed));
    }
}
