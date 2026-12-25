using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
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
    // WIN1c: GET /api/app/windows names the Windows installers in the server's app folder, and the files around it (Caddy,
    // the release workflow, the installer script) agree on names and places. The client here is really signed out.
    public sealed class WindowsAppEndpointTests : IClassFixture<WebApplicationFactory<Program>>, IDisposable
    {
        private const string Grocery = "AllInOnePOS-Grocery-Setup-3.2.1.exe";
        private const string Restaurant = "AllInOnePOS-Restaurant-Setup-3.2.1.exe";
        private static readonly string Hash = new('a', 64);

        private readonly WebApplicationFactory<Program> _factory;
        private readonly string _folder = Path.Combine(Path.GetTempPath(), "win1c-" + Guid.NewGuid().ToString("N"));

        public WindowsAppEndpointTests(WebApplicationFactory<Program> factory)
        {
            _factory = factory;
            Directory.CreateDirectory(Path.Combine(_folder, "windows"));
        }

        public void Dispose()
        {
            try { Directory.Delete(_folder, true); } catch (IOException) { /* temp folder, cleaned later */ }
        }

        private WebApplicationFactory<Program> Build()
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder =>
            {
                builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(new Dictionary<string, string?> { ["App:AndroidDir"] = _folder }));
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                });
            });
        }

        private void Write(string name, string text) => File.WriteAllText(Path.Combine(_folder, "windows", name), text);

        private static object Item(string edition, string file, string? hash = null, long size = 4) => new { edition, shop = false, file, sha256 = hash ?? Hash, size };

        private void List(string version, params object?[] installers) => Write("windows.json", JsonSerializer.Serialize(new { version, installers }));

        [Fact]
        public async Task WIN1c_Names_Both_Installers_Without_Sign_In()
        {
            Write(Grocery, "data");
            Write(Restaurant, "data");
            List("3.2.1", Item("grocery", Grocery), Item("restaurant", Restaurant));
            var res = await Build().CreateClient().GetAsync("/api/app/windows");
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var body = JsonDocument.Parse(await res.Content.ReadAsStringAsync()).RootElement;
            Assert.Equal("3.2.1", body.GetProperty("version").GetString());
            var first = body.GetProperty("installers")[0];
            Assert.Equal("grocery", first.GetProperty("edition").GetString());
            Assert.Equal("/app/windows/" + Grocery, first.GetProperty("url").GetString());
            Assert.Equal(Hash, first.GetProperty("sha256").GetString());
            Assert.Equal(4, first.GetProperty("size").GetInt64());
            Assert.Equal(2, body.GetProperty("installers").GetArrayLength());
        }

        [Fact]
        public async Task WIN1c_404_Without_Any_Installer()
        {
            var client = Build().CreateClient();
            Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/app/windows")).StatusCode);
            List("3.2.1", Item("grocery", Grocery));
            Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/app/windows")).StatusCode);
        }

        [Fact]
        public void WIN1c_Leaves_Out_What_Is_Missing_Half_Copied_Or_Odd()
        {
            Write(Grocery, "data");
            Write(Restaurant, "da");
            Write("evil.exe", "data");
            File.WriteAllText(Path.Combine(_folder, "outside.exe"), "data");
            List("3.2.1", null, Item("restaurant", Restaurant), Item("grocery", "evil.exe"), Item("grocery", "../outside.exe"),
                Item("pharmacy", Grocery), Item("grocery", Grocery, "not a hash"), Item("grocery", Grocery));
            var release = WindowsAppEndpoints.ReadRelease(_folder);
            Assert.Equal("/app/windows/" + Grocery, Assert.Single(release!.Installers).Url);
        }

        [Theory]
        [InlineData("3.2.1-rc.1")]
        [InlineData("")]
        [InlineData("<script>")]
        public void WIN1c_Only_Release_Numbers_Count(string version)
        {
            Write(Grocery, "data");
            List(version, Item("grocery", Grocery));
            Assert.Null(WindowsAppEndpoints.ReadRelease(_folder));
        }

        [Theory]
        [InlineData("")]
        [InlineData("{")]
        [InlineData("[]")]
        [InlineData("null")]
        [InlineData("{\"version\":\"3.2.1\",\"installers\":null}")]
        public void WIN1c_A_Broken_List_Is_No_Release(string text)
        {
            Write("windows.json", text);
            Assert.Null(WindowsAppEndpoints.ReadRelease(_folder));
            Assert.Null(WindowsAppEndpoints.ReadRelease("  "));
            Assert.Null(WindowsAppEndpoints.ReadRelease(null));
        }

        private static string Read(string rel)
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj"))) dir = dir.Parent;
            return File.ReadAllText(Path.Combine(dir!.FullName, rel)).Replace("\r\n", "\n");
        }

        [Fact]
        public void WIN1c_Caddy_Serves_Only_The_Installers()
        {
            var caddy = Read("deploy/Caddyfile");
            var rule = Regex.Match(caddy, @"@windowsApp path_regexp (\S+)").Groups[1].Value;
            Assert.Matches(rule, "/app/windows/" + Grocery);
            foreach (var other in new[] { "/app/windows/windows.json", "/app/windows/../version.txt", "/app/windows/AllInOnePOS-/../x.exe", "/app/other.exe" })
                Assert.DoesNotMatch(rule, other);
            Assert.True(caddy.IndexOf("handle @windowsApp", StringComparison.Ordinal) < caddy.IndexOf("handle @api", StringComparison.Ordinal));
        }

        [Fact]
        public void WIN1c_The_Release_Workflow_Cannot_Stop_A_Deploy_And_Keeps_Secrets_Out_Of_The_Log()
        {
            var y = Read(".github/workflows/windows-release.yml");
            Assert.Contains("tags: ['v*.*.*']", y);
            Assert.Contains("!contains(github.ref_name, '-')", y);
            Assert.Contains("windows/tests/try-installers.ps1", y);
            Assert.True(y.IndexOf("mv -f windows.new/*.exe windows/", StringComparison.Ordinal) < y.IndexOf("mv -f windows.new/windows.json", StringComparison.Ordinal));
            Assert.Contains("- name: Remove the SSH key\n        if: always()\n        run: rm -f ~/.ssh/deploy", y);
            Assert.DoesNotMatch(new Regex(@"(?m)^\s*-?\s*run:.*\$\{\{\s*secrets\."), y);
            Assert.DoesNotContain("windows", Read(".github/workflows/release.yml"), StringComparison.OrdinalIgnoreCase);
        }

        [Fact]
        public void WIN1c_The_Installer_Needs_No_Administrator_And_Has_Its_Own_Id_For_Each_Edition()
        {
            var iss = Read("windows/installer/pos.iss");
            Assert.Contains("PrivilegesRequired=lowest", iss);
            var ids = Regex.Matches(iss, "#define AppGuid \"([0-9A-F-]{36})\"").Select(m => m.Groups[1].Value).ToList();
            Assert.Equal(2, ids.Distinct().Count());

            // WIN2c: the shop PC installers have their own ids, install for the whole PC and never delete the bills unasked.
            var shop = Read("windows/installer/shop.iss");
            Assert.Contains("PrivilegesRequired=admin", shop);
            var shopIds = Regex.Matches(shop, "#define AppGuid \"([0-9A-F-]{36})\"").Select(m => m.Groups[1].Value).ToList();
            Assert.Equal(4, ids.Concat(shopIds).Distinct().Count());
            Assert.DoesNotContain("commonappdata}\\AllInOnePOS\"", shop);
            Assert.Equal(1, Regex.Count(shop, "' --delete-data'"));
        }

        [Fact]
        public void WIN2c_The_Shop_Pc_Answers_Only_Its_Own_Question()
        {
            var search = Read("windows/AllInOnePOS.Core/ShopSearch.cs");
            Assert.Contains($"Port = {ShopAnswer.Port};", search);
            Assert.Contains($"Question = \"{ShopAnswer.Question}\";", search);
            var reply = JsonDocument.Parse(ShopAnswer.Reply("AllInOnePOS?"u8.ToArray(), "Shree Kirana", 80)!).RootElement;
            Assert.Equal(("AllInOnePOS", "Shree Kirana", 80), (reply.GetProperty("pos").GetString(), reply.GetProperty("name").GetString(), reply.GetProperty("port").GetInt32()));
            Assert.Null(ShopAnswer.Reply("AllInOnePOS"u8.ToArray(), "x", 80));
            Assert.Null(ShopAnswer.Reply([], "x", 80));
        }
    }
}
