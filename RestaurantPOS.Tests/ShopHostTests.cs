using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // WIN2a: the server as a Windows shop PC runs it: it sends the screens itself and has a first-start page on that PC.
    public sealed class ShopHostTests : IClassFixture<WebApplicationFactory<Program>>, IDisposable
    {
        private readonly WebApplicationFactory<Program> _factory;
        private readonly string _web = Path.Combine(Path.GetTempPath(), "win2a-" + Guid.NewGuid().ToString("N"));

        public ShopHostTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
            Directory.CreateDirectory(Path.Combine(_web, "assets"));
            Write("index.html", "<!doctype html>app");
            Write("sw.js", "worker");
            Write("assets/index-abc123.js", "code");
            Write("assets/index-abc123.js.map", "secret");
            File.WriteAllText(_web + ".outside.txt", "outside");
        }

        public void Dispose()
        {
            Directory.Delete(_web, true);
            File.Delete(_web + ".outside.txt");
        }

        private void Write(string name, string text) => File.WriteAllText(Path.Combine(_web, name), text);

        private WebApplicationFactory<Program> Build(string? web = null, string? setup = "true", string edition = "grocery", bool licence = false)
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder =>
            {
                builder.UseSetting("Shop:WebRoot", web ?? "");
                builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["Shop:Setup"] = setup,
                    ["Shop:Edition"] = edition,
                    ["Admin:Email"] = "",
                    ["Licence:Required"] = licence ? "true" : ""
                }));
                builder.ConfigureServices(services =>
                {
                    services.AddSingleton<IStartupFilter, AddressFromHeader>();
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                });
            });
        }

        // The test server knows no address, so the test names one in a header.
        private sealed class AddressFromHeader : IStartupFilter
        {
            public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
            {
                app.Use((context, go) =>
                {
                    if (IPAddress.TryParse(context.Request.Headers["X-Test-Address"], out var address)) context.Connection.RemoteIpAddress = address;
                    return go(context);
                });
                next(app);
            };
        }

        private static async Task<(int Status, string Body)> Send(WebApplicationFactory<Program> f, string method, string path, string address, object? body = null)
        {
            var request = new HttpRequestMessage(new HttpMethod(method), path);
            request.Headers.Add("X-Test-Address", address);
            if (body is not null) request.Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");
            var res = await f.CreateClient().SendAsync(request);
            return ((int)res.StatusCode, await res.Content.ReadAsStringAsync());
        }

        private static object Shop(string type = "grocery", string password = "Shop#12345", string name = "Shree Kirana") =>
            new { restaurantName = name, outletType = type, ownerName = "Asha", ownerEmail = "asha@example.com", ownerPassword = password };

        [Fact]
        public async Task WIN2a_Sends_The_Screens_Like_The_Cloud()
        {
            var client = Build(_web).CreateClient();
            foreach (var page in new[] { "/", "/pos", "/retail/billing", "/some/unknown/page" })
            {
                var res = await client.GetAsync(page);
                Assert.Equal("<!doctype html>app", await res.Content.ReadAsStringAsync());
                Assert.Equal("text/html", res.Content.Headers.ContentType!.MediaType);
                Assert.Equal("no-cache", res.Headers.CacheControl!.ToString());
                Assert.Equal(ShopHost.PagePolicy, res.Headers.GetValues("Content-Security-Policy").Single());
            }
            var script = await client.GetAsync("/assets/index-abc123.js");
            Assert.Equal("code", await script.Content.ReadAsStringAsync());
            Assert.True(script.Headers.CacheControl!.MaxAge > TimeSpan.FromDays(300));
            var again = new HttpRequestMessage(HttpMethod.Get, "/sw.js");
            again.Headers.TryAddWithoutValidation("If-None-Match", (await client.GetAsync("/sw.js")).Headers.ETag!.ToString());
            Assert.Equal(HttpStatusCode.NotModified, (await client.SendAsync(again)).StatusCode);
        }

        [Theory]
        [InlineData("/assets/index-abc123.js.map")]
        [InlineData("/assets/old-version.js")]
        [InlineData("/index.js.map")]
        public async Task WIN2a_Source_Maps_And_Old_Files_Are_Not_There(string path)
        {
            Assert.Equal(HttpStatusCode.NotFound, (await Build(_web).CreateClient().GetAsync(path)).StatusCode);
        }

        [Fact]
        public async Task WIN2a_Nothing_Outside_The_Folder_And_The_Api_Stays_The_Api()
        {
            var f = Build(_web);
            var (_, body) = await Send(f, "GET", $"/../{Path.GetFileName(_web)}.outside.txt", "127.0.0.1");
            Assert.DoesNotContain("outside", body);
            var client = f.CreateClient();
            Assert.Equal(HttpStatusCode.Unauthorized, (await client.GetAsync("/api/orders")).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/health")).StatusCode);
            Assert.NotEqual(HttpStatusCode.OK, (await client.PostAsync("/pos", null)).StatusCode);
            // The cloud has no WebRoot: nginx sends the screens there.
            Assert.NotEqual(HttpStatusCode.OK, (await Build().CreateClient().GetAsync("/pos")).StatusCode);
        }

        [Fact]
        public void WIN2a_The_Page_Policy_Is_The_One_Of_Nginx()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj"))) dir = dir.Parent;
            var nginx = File.ReadAllText(Path.Combine(dir!.FullName, "ClientApp", "ClientApp", "nginx.conf"));
            Assert.Contains($"Content-Security-Policy \"{ShopHost.PagePolicy}\"", nginx);
        }

        [Fact]
        public void WIN2a_Without_Shop_Nothing_Changes()
        {
            Assert.Null(ShopHost.HomeOf(["--urls", "http://x"]));
            Assert.Null(ShopHost.HomeOf([ShopHost.Argument]));
            Assert.Equal(@"C:\ProgramData\AllInOnePOS", ShopHost.HomeOf(["--a", ShopHost.Argument, @"C:\ProgramData\AllInOnePOS"]));
            var folder = Directory.GetCurrentDirectory();
            Assert.Null(ShopHost.Options(["--urls", "http://x"]).ContentRootPath);
            Assert.Equal(folder, Directory.GetCurrentDirectory());
        }

        [Fact]
        public async Task WIN2a_The_First_Start_Makes_The_Shop_And_Its_Owner_Once()
        {
            var f = Build();
            var (status, body) = await Send(f, "GET", "/api/setup", "127.0.0.1");
            Assert.Equal(200, status);
            Assert.Equal("{\"needed\":true,\"types\":[\"grocery\"]}", body);
            Assert.Equal(200, (await Send(f, "POST", "/api/setup", "::1", Shop())).Status);

            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = await db.Tenants.SingleAsync(t => t.Id == 1);
            Assert.Equal(("Shree Kirana", "grocery"), (tenant.Name, tenant.OutletType));
            Assert.Contains("retail", TenantCapabilities.Parse(tenant.Capabilities));
            Assert.True((await db.Outlets.IgnoreQueryFilters().SingleAsync(o => o.TenantId == 1)).GetSettings().SimpleCounter);
            var owner = await db.Users.SingleAsync(u => !u.IsPlatformAdmin);
            Assert.Equal(("asha@example.com", 1, 1), (owner.Email, owner.TenantId, owner.OutletId));

            // Signed in with that password, and never a second time.
            Assert.Equal(200, (await Send(f, "POST", "/api/auth/login", "127.0.0.1", new { email = "asha@example.com", password = "Shop#12345" })).Status);
            Assert.Equal(404, (await Send(f, "GET", "/api/setup", "127.0.0.1")).Status);
            Assert.Equal(404, (await Send(f, "POST", "/api/setup", "127.0.0.1", Shop())).Status);
        }

        [Theory]
        [InlineData("true", "192.168.1.50")]
        [InlineData("true", "8.8.8.8")]
        [InlineData("", "127.0.0.1")]
        public async Task WIN2a_No_Setup_From_Another_Device_Or_In_The_Cloud(string setup, string address)
        {
            var f = Build(setup: setup);
            Assert.Equal(404, (await Send(f, "GET", "/api/setup", address)).Status);
            Assert.Equal(404, (await Send(f, "POST", "/api/setup", address, Shop())).Status);
            using var scope = f.Services.CreateScope();
            Assert.False(await scope.ServiceProvider.GetRequiredService<AppDbContext>().Users.AnyAsync(u => !u.IsPlatformAdmin));
        }

        [Fact]
        public async Task WIN2a_A_Wrong_Form_Makes_Nothing()
        {
            var f = Build();
            foreach (var (form, field) in new[] { (Shop(type: "restaurant"), "outlettype"), (Shop(type: "bank"), "outlettype"), (Shop(password: "123"), "ownerpassword"), (Shop(name: " "), "restaurantname") })
            {
                var (status, body) = await Send(f, "POST", "/api/setup", "127.0.0.1", form);
                Assert.Equal(400, status);
                Assert.Contains($"\"{field}\"", body);
            }
            Assert.Equal(200, (await Send(f, "GET", "/api/setup", "127.0.0.1")).Status);
        }

        [Fact]
        public async Task WIN2a_The_Setup_Works_Before_The_Licence_Key_Is_Entered()
        {
            Assert.Equal(200, (await Send(Build(edition: "restaurant", licence: true), "POST", "/api/setup", "127.0.0.1", Shop(type: "bakery"))).Status);
        }

        [Fact]
        public void WIN2a_Each_Edition_Offers_Its_Own_Types()
        {
            Assert.Equal(["grocery"], ShopSetup.TypesOf("grocery"));
            Assert.DoesNotContain("grocery", ShopSetup.TypesOf("restaurant"));
            Assert.Equal(OutletTypes.Keys.Count - 1, ShopSetup.TypesOf("restaurant").Count);
            Assert.True(ShopSetup.IsThisPc(IPAddress.Parse("::ffff:127.0.0.1")));
            Assert.False(ShopSetup.IsThisPc(null));
        }
    }
}
