using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // APP1b2: GET /api/app/android answers the version of the app in the server's app folder, anonymous and rate limited.
    // No test auth scheme here: the plain client is really signed out, so 200 proves the endpoint allows anonymous calls.
    public class AndroidAppEndpointTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public AndroidAppEndpointTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private WebApplicationFactory<Program> Build(string? androidDir)
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder =>
            {
                builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["App:AndroidDir"] = androidDir ?? ""
                }));
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                });
            });
        }

        private static string NewFolder(string? version, bool withApk)
        {
            var dir = Path.Combine(Path.GetTempPath(), "app1b2-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(dir);
            if (withApk) File.WriteAllBytes(Path.Combine(dir, "allinone-pos.apk"), new byte[] { 0x50, 0x4B, 0x03, 0x04 });
            if (version != null) File.WriteAllText(Path.Combine(dir, "version.txt"), version);
            return dir;
        }

        private static void Remove(string dir)
        {
            try { Directory.Delete(dir, true); } catch (IOException) { /* temp folder, cleaned later */ }
        }

        private static async Task<JsonElement> Read(HttpResponseMessage res) => JsonDocument.Parse(await res.Content.ReadAsStringAsync()).RootElement;

        [Fact]
        public async Task APP1b2_Answers_Version_And_Download_Address_Without_Sign_In()
        {
            var dir = NewFolder("2.5.15\n", true);
            try
            {
                var res = await Build(dir).CreateClient().GetAsync("/api/app/android");
                Assert.Equal(HttpStatusCode.OK, res.StatusCode);
                var body = await Read(res);
                Assert.Equal("2.5.15", body.GetProperty("version").GetString());
                Assert.Equal("/app/allinone-pos.apk", body.GetProperty("url").GetString());
            }
            finally { Remove(dir); }
        }

        [Fact]
        public async Task APP1b2_404_Without_The_Setting()
        {
            var res = await Build(null).CreateClient().GetAsync("/api/app/android");
            Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
        }

        [Fact]
        public async Task APP1b2_404_When_The_Folder_Does_Not_Exist()
        {
            var dir = Path.Combine(Path.GetTempPath(), "app1b2-missing-" + Guid.NewGuid().ToString("N"));
            var res = await Build(dir).CreateClient().GetAsync("/api/app/android");
            Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
        }

        [Fact]
        public async Task APP1b2_404_When_The_Apk_Is_Missing()
        {
            var dir = NewFolder("2.5.15", false);
            try
            {
                var res = await Build(dir).CreateClient().GetAsync("/api/app/android");
                Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
            }
            finally { Remove(dir); }
        }

        [Fact]
        public async Task APP1b2_404_When_The_Version_File_Is_Missing()
        {
            var dir = NewFolder(null, true);
            try
            {
                var res = await Build(dir).CreateClient().GetAsync("/api/app/android");
                Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
            }
            finally { Remove(dir); }
        }

        [Theory]
        [InlineData("2.5.15-rc.1")]
        [InlineData("garbage")]
        [InlineData("")]
        [InlineData("<script>")]
        public void APP1b2_Only_Release_Numbers_Count(string version)
        {
            var dir = NewFolder(version, true);
            try
            {
                Assert.Null(AndroidAppEndpoints.ReadRelease(dir));
            }
            finally { Remove(dir); }
        }

        [Fact]
        public void APP1b2_Read_Ignores_A_Blank_Setting_And_An_Empty_Apk()
        {
            Assert.Null(AndroidAppEndpoints.ReadRelease(null));
            Assert.Null(AndroidAppEndpoints.ReadRelease("  "));
            var dir = NewFolder("2.5.15", false);
            try
            {
                File.WriteAllBytes(Path.Combine(dir, "allinone-pos.apk"), Array.Empty<byte>());
                Assert.Null(AndroidAppEndpoints.ReadRelease(dir));
            }
            finally { Remove(dir); }
        }

        [Fact]
        public async Task APP1b2_Is_Rate_Limited()
        {
            var dir = NewFolder("2.5.15", true);
            try
            {
                var client = Build(dir).WithWebHostBuilder(b => b.UseSetting("TestServers:RateLimits", "true")).CreateClient();
                var codes = new List<HttpStatusCode>();
                for (var i = 0; i < RateLimits.DefaultQrPerMinute + 5; i++)
                    codes.Add((await client.GetAsync("/api/app/android")).StatusCode);
                Assert.Equal(HttpStatusCode.OK, codes[0]);
                Assert.Contains(HttpStatusCode.TooManyRequests, codes);
            }
            finally { Remove(dir); }
        }
    }
}
