using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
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
    // TESTS1: the page Manual tests of the platform login.
    public class ManualTestsTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string Url = "/api/platform/tests";
        private readonly WebApplicationFactory<Program> _factory;

        public ManualTestsTests(WebApplicationFactory<Program> factory)
        {
            var dbName = Guid.NewGuid().ToString();
            _factory = factory.WithWebHostBuilder(builder =>
            {
                builder.UseSetting("App:Version", "3.2.4");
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

        private HttpClient As(string role)
        {
            var client = _factory.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", "1");
            return client;
        }

        private sealed record Results(string Version, List<TestResultDto> List);

        private async Task<Results> Read()
        {
            var root = JsonDocument.Parse(await As("platform").GetStringAsync(Url)).RootElement;
            return new Results(root.GetProperty("version").GetString()!, root.GetProperty("results").Deserialize<List<TestResultDto>>(new JsonSerializerOptions(JsonSerializerDefaults.Web))!);
        }

        private Task<HttpResponseMessage> Save(string id, string? result, string? note = null, string? device = "Phone") =>
            As("platform").PutAsJsonAsync($"{Url}/{id}", new { result, note, device });

        [Fact]
        public async Task The_newest_version_comes_first_and_no_test_is_there_twice()
        {
            var list = JsonDocument.Parse(await As("platform").GetStringAsync(Url + "/cases")).RootElement.EnumerateArray().ToList();
            var versions = list.Select(v => Version.Parse(v.GetProperty("version").GetString()!)).ToList();
            Assert.Equal(versions.OrderByDescending(v => v), versions);
            Assert.Contains(new Version(3, 2, 3), versions);
            var tests = list.SelectMany(v => v.GetProperty("sections").EnumerateArray().SelectMany(s =>
            {
                Assert.Contains(s.GetProperty("scope").GetString(), new[] { "restaurant", "grocery", "both" });
                return s.GetProperty("tests").EnumerateArray().Select(t => (Version: v.GetProperty("version").GetString()!, Test: t));
            })).ToList();
            Assert.True(tests.Count >= 499);
            Assert.Equal(tests.Count, tests.Select(t => t.Test.GetProperty("id").GetString()).Distinct().Count());
            Assert.All(tests, t =>
            {
                Assert.StartsWith(t.Version.Replace(".", "") + "-", t.Test.GetProperty("id").GetString());
                foreach (var part in new[] { "name", "steps", "expected" }) Assert.NotEmpty(t.Test.GetProperty(part).GetString()!);
            });
        }

        [Fact]
        public async Task The_newest_result_counts_and_the_older_ones_stay()
        {
            Assert.Empty((await Read()).List);
            Assert.Equal(HttpStatusCode.OK, (await Save("323-01-01", "Fail", " the button is grey ", "PC, Chrome")).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await Save("323-01-02", "Blocked")).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await Save("323-01-01", "Pass")).StatusCode);

            var (version, results) = await Read();
            Assert.Equal("3.2.4", version);
            Assert.Equal(new[] { ("323-01-01", "Pass"), ("323-01-02", "Blocked") }, results.Select(r => (r.Id, r.Result)));
            Assert.Equal(("Phone", "3.2.4"), (results[0].Device, results[0].Version));
            Assert.Equal(DateTimeKind.Utc, results[0].At.Kind);

            var history = (await As("platform").GetFromJsonAsync<List<TestResultDto>>($"{Url}/323-01-01/history"))!;
            Assert.Equal(new[] { ("Pass", null), ("Fail", "the button is grey") }, history.Select(r => (r.Result, r.Note)));

            // Not run again: an empty result.
            Assert.Equal(HttpStatusCode.OK, (await Save("323-01-01", null)).StatusCode);
            Assert.Equal("", (await Read()).List[0].Result);
        }

        [Fact]
        public async Task A_wrong_test_result_or_note_is_refused()
        {
            Assert.Equal(HttpStatusCode.NotFound, (await Save("999-01-01", "Pass")).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await Save("323-01-01", "Maybe")).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await Save("323-01-01", "Fail", new string('x', 1001))).StatusCode);
            Assert.Empty((await Read()).List);
        }

        [Fact]
        public async Task Results_of_the_old_page_come_in_and_change_nothing_that_is_here()
        {
            await Save("323-01-01", "Pass");
            var old = new { file = "POS-manual-tests", results = new Dictionary<string, object>
            {
                ["323-01-01"] = new { result = "Fail", notes = "old" }, ["322-02-01"] = new { result = "Fail", notes = "jumps" }, ["322-02-02"] = new { result = "", notes = "" },
                ["322-03-01"] = new { result = "Maybe", notes = "" }, ["999-01-01"] = new { result = "Pass", notes = "" },
            } };
            var added = JsonDocument.Parse(await (await As("platform").PostAsJsonAsync(Url + "/import", old)).Content.ReadAsStringAsync()).RootElement.GetProperty("added").GetInt32();
            Assert.Equal(1, added);
            Assert.Equal(new[] { ("322-02-01", "Fail", "jumps"), ("323-01-01", "Pass", null) }, (await Read()).List.Select(r => (r.Id, r.Result, r.Note)));
            var nothing = await As("platform").PostAsJsonAsync(Url + "/import", new { hello = 1 });
            Assert.Equal(HttpStatusCode.OK, nothing.StatusCode);
        }

        [Fact]
        public async Task Only_the_platform_owner_sees_them()
        {
            foreach (var role in new[] { "admin", "manager", "cashier" })
            {
                Assert.Equal(HttpStatusCode.Forbidden, (await As(role).GetAsync(Url)).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await As(role).GetAsync(Url + "/cases")).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await As(role).PutAsJsonAsync(Url + "/323-01-01", new { result = "Pass" })).StatusCode);
            }
        }

        [Fact]
        public void The_files_go_out_with_the_app() =>
            Assert.True(Directory.GetFiles(Path.Combine(AppContext.BaseDirectory, "docs", "manual-tests"), "v*.json").Length >= 12);
    }
}
