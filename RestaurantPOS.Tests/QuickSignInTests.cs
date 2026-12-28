using System;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Hosting;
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
    // QUICK1 (owner, 27 Dec 2026): on a shop PC the password is typed once on a device; after that the own name and a PIN are enough there.
    public class QuickSignInTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string Password = "Cashier#2026x";
        private const string Url = "/api/auth/quick";
        private readonly WebApplicationFactory<Program> _factory;

        public QuickSignInTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private WebApplicationFactory<Program> Build(bool shopPc = true)
        {
            var name = Guid.NewGuid().ToString();
            var f = _factory.WithWebHostBuilder(b =>
            {
                b.UseSetting("Licence:Required", shopPc ? "true" : "false");
                b.UseSetting("RateLimits:LoginPerMinute", "1000");
                b.ConfigureServices(s =>
                {
                    s.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    s.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    s.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(name));
                });
            });
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            if (!db.Tenants.Any(t => t.Id == 1)) { db.Tenants.Add(new Tenant { Id = 1, Name = "Chaas Cafe", IsActive = true }); db.SaveChanges(); }
            return f;
        }

        private static async Task Change(WebApplicationFactory<Program> f, string email, Func<UserManager<AppUser>, AppUser, Task> change)
        {
            using var scope = f.Services.CreateScope();
            var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
            await change(users, (await users.FindByEmailAsync(email))!);
        }

        private static async Task<string> Person(WebApplicationFactory<Program> f, string name, string role = "cashier")
        {
            using var scope = f.Services.CreateScope();
            var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
            var email = name.ToLowerInvariant() + "@shop.test";
            var user = new AppUser { UserName = email, Email = email, DisplayName = name, TenantId = 1, OutletId = 1 };
            Assert.True((await users.CreateAsync(user, Password)).Succeeded);
            Assert.True((await users.AddToRoleAsync(user, role)).Succeeded);
            return email;
        }

        private static async Task SignIn(HttpClient device, string email) =>
            Assert.Equal(HttpStatusCode.OK, (await device.PostAsJsonAsync("/api/auth/login", new { email, password = Password })).StatusCode);

        private static async Task<JsonElement> Look(HttpClient device) => (await device.GetFromJsonAsync<JsonElement>(Url));
        private static string[] Names(JsonElement look) => look.GetProperty("people").EnumerateArray().Select(p => p.GetProperty("name").GetString()!).ToArray();
        private static Task<HttpResponseMessage> SetPin(HttpClient device, string pin, string password = Password) => device.PutAsJsonAsync(Url, new { password, pin });
        private static Task<HttpResponseMessage> Use(HttpClient device, JsonElement look, string pin, int index = 0) =>
            device.PostAsJsonAsync(Url, new { key = look.GetProperty("people")[index].GetProperty("key").GetString(), pin });
        private static async Task<string?> Me(HttpClient device)
        {
            var answer = await device.GetAsync("/api/auth/me");
            return answer.IsSuccessStatusCode ? (await answer.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("displayName").GetString() : null;
        }

        [Fact]
        public async Task The_password_once_and_then_the_name_and_a_pin()
        {
            using var f = Build();
            var asha = await Person(f, "Asha");
            var ravi = await Person(f, "Ravi", "waiter");
            var till = f.CreateClient();
            Assert.Empty(Names(await Look(till)));

            await SignIn(till, asha);
            Assert.True((await Look(till)).GetProperty("offer").GetBoolean());
            Assert.Equal(HttpStatusCode.OK, (await SetPin(till, "4826")).StatusCode);
            Assert.Equal((true, false), ((await Look(till)).GetProperty("mine").GetBoolean(), (await Look(till)).GetProperty("offer").GetBoolean()));
            await till.PostAsync("/api/auth/logout", null);
            await SignIn(till, ravi);
            Assert.Equal(HttpStatusCode.OK, (await SetPin(till, "739105")).StatusCode);
            await till.PostAsync("/api/auth/logout", null);

            var look = await Look(till);
            Assert.Equal(new[] { "Ravi", "Asha" }, Names(look));
            Assert.DoesNotContain("shop.test", look.ToString());
            Assert.Null(await Me(till));
            Assert.Equal(HttpStatusCode.OK, (await Use(till, look, "4826", 1)).StatusCode);
            Assert.Equal("Asha", await Me(till));

            // Another phone or PC knows nothing of it, also with the right key and PIN.
            var other = f.CreateClient();
            Assert.Empty(Names(await Look(other)));
            Assert.Equal(HttpStatusCode.Unauthorized, (await Use(other, look, "4826", 1)).StatusCode);

            // Taken off this device: only the own name goes.
            Assert.Equal(HttpStatusCode.OK, (await till.DeleteAsync(Url)).StatusCode);
            Assert.Equal(new[] { "Ravi" }, Names(await Look(till)));
        }

        [Fact]
        public async Task Five_wrong_pins_lock_and_somebody_elses_pin_does_not_open()
        {
            using var f = Build();
            var till = f.CreateClient();
            await SignIn(till, await Person(f, "Ravi"));
            await SetPin(till, "7391");
            await SignIn(till, await Person(f, "Asha"));
            await SetPin(till, "4826");
            await till.PostAsync("/api/auth/logout", null);
            var look = await Look(till);
            Assert.Equal("Asha", Names(look)[0]);
            foreach (var wrong in new[] { "7391", "", "482", "4826 " })
            {
                var answer = await Use(till, look, wrong);
                Assert.Equal(HttpStatusCode.Unauthorized, answer.StatusCode);
                Assert.Contains("wrong-pin", await answer.Content.ReadAsStringAsync());
            }
            Assert.Equal(HttpStatusCode.Locked, (await Use(till, look, "0000")).StatusCode);
            Assert.Equal(HttpStatusCode.Locked, (await Use(till, look, "4826")).StatusCode);
            Assert.Null(await Me(till));
            Assert.Equal(HttpStatusCode.OK, (await Use(till, look, "7391", 1)).StatusCode);
        }

        [Theory]
        [InlineData("password")]
        [InlineData("off")]
        [InlineData("app")]
        [InlineData("business")]
        public async Task A_change_of_the_login_ends_the_pin(string change)
        {
            using var f = Build();
            var asha = await Person(f, "Asha");
            var till = f.CreateClient();
            await SignIn(till, asha);
            await SetPin(till, "4826");
            await till.PostAsync("/api/auth/logout", null);
            var look = await Look(till);
            if (change == "business")
            {
                using var scope = f.Services.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.Tenants.Single(t => t.Id == 1).IsActive = false;
                db.SaveChanges();
            }
            else await Change(f, asha, async (users, user) =>
            {
                if (change == "password") Assert.True((await users.ChangePasswordAsync(user, Password, "Another#2026x")).Succeeded);
                if (change == "off") { user.IsActive = false; await users.UpdateAsync(user); }
                if (change == "app") { user.TwoFactorEnabled = true; await users.UpdateAsync(user); }
            });
            var answer = await Use(till, look, "4826");
            Assert.Equal(HttpStatusCode.Unauthorized, answer.StatusCode);
            Assert.Contains("password-needed", await answer.Content.ReadAsStringAsync());
            Assert.Null(await Me(till));
        }

        [Fact]
        public async Task A_pin_needs_the_password_and_must_not_be_easy()
        {
            using var f = Build();
            var asha = await Person(f, "Asha", "manager");
            await Change(f, asha, async (users, user) => { user.PinHash = users.PasswordHasher.HashPassword(user, "2580"); await users.UpdateAsync(user); });
            var till = f.CreateClient();
            Assert.Equal(HttpStatusCode.Unauthorized, (await SetPin(till, "4826")).StatusCode);
            await SignIn(till, asha);
            foreach (var (pin, password, field) in new[] { ("4826", "wrong", "password"), ("482", Password, "pin"), ("4826715", Password, "pin"), ("48a6", Password, "pin"),
                ("1111", Password, "pin"), ("1234", Password, "pin"), ("654321", Password, "pin"), ("2580", Password, "pin") })
            {
                var answer = await SetPin(till, pin, password);
                Assert.Equal(HttpStatusCode.BadRequest, answer.StatusCode);
                Assert.True((await answer.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("errors").TryGetProperty(field, out _), pin);
            }
            Assert.Empty(Names(await Look(till)));
        }

        [Fact]
        public async Task The_website_has_no_pin()
        {
            using var f = Build(shopPc: false);
            var till = f.CreateClient();
            await SignIn(till, await Person(f, "Asha"));
            Assert.False((await Look(till)).GetProperty("available").GetBoolean());
            Assert.Equal(HttpStatusCode.NotFound, (await SetPin(till, "4826")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await till.PostAsJsonAsync(Url, new { key = "x", pin = "4826" })).StatusCode);
        }
    }
}
