using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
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
    // HELP1c: questions without an answer, the answers that the platform owner adds, and the copy on a shop PC.
    public class HelpQuestionsTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private sealed class Clock : TimeProvider
        {
            public DateTimeOffset Now { get; set; } = new(2026, 12, 24, 10, 0, 0, TimeSpan.Zero);
            public override DateTimeOffset GetUtcNow() => Now;
        }

        private readonly Clock _clock = new();
        private readonly WebApplicationFactory<Program> _factory;

        public HelpQuestionsTests(WebApplicationFactory<Program> factory)
        {
            var dbName = Guid.NewGuid().ToString();
            _factory = factory.WithWebHostBuilder(builder =>
            {
                builder.UseSetting("App:Version", "3.2.3");
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                    services.RemoveAll<TimeProvider>();
                    services.AddSingleton<TimeProvider>(_clock);
                    services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                    services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
                });
            });
        }

        private HttpClient As(string role, int tenant = 1)
        {
            var client = _factory.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant.ToString());
            return client;
        }

        private int Shop(string name, string type)
        {
            using var scope = _factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var tenant = new Tenant { Name = name, IsActive = true, OutletType = type };
            db.Tenants.Add(tenant);
            db.SaveChanges();
            return tenant.Id;
        }

        private async Task Ask(int tenant, string text, string role = "cashier", string language = "en", string page = "/orders", string? answerId = null)
        {
            var response = await As(role, tenant).PostAsJsonAsync("/api/help/questions", new { text, language, page, answerId });
            Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        }

        private static async Task<List<QuestionLine>> Lines(HttpClient client, string path) => (await client.GetFromJsonAsync<List<QuestionLine>>(path))!;

        private static object Answer(string? q = "How do I print twice?", string[]? steps = null, string? gu = null, string[]? guSteps = null, string? words = null, string[]? types = null) =>
            new { q = new { en = q, gu }, words, steps = new { en = steps ?? new[] { "Orders -> Print", "You see: two bills." }, gu = guSteps }, types };

        private Task<HttpResponseMessage> Save(string id, object answer, bool on = true, string? question = null) =>
            As("platform").PutAsJsonAsync($"/api/platform/help/answers/{id}", new { answer, on, question });

        [Theory]
        [InlineData("  my   printer is\nred ", "my printer is red")]
        [InlineData("bill of 98765 43210 missing", "bill of missing")]
        [InlineData("card 4111-1111-1111-1111", "card")]
        [InlineData("ગ્રાહક ૯૮૭૬૫૪૩૨૧૦ નું બિલ", "ગ્રાહક નું બિલ")]
        [InlineData("mail to asha@shop.in please", "mail to please")]
        [InlineData("order 45 of table 7 at 10 30", "order 45 of table 7 at 10 30")]
        [InlineData(null, "")]
        public void A_question_is_kept_without_mail_addresses_and_long_numbers(string? typed, string kept) => Assert.Equal(kept, HelpQuestionLog.Clean(typed));

        [Fact]
        public void A_question_has_at_most_200_letters() => Assert.Equal(200, HelpQuestionLog.Clean(new string('x', 900)).Length);

        [Fact]
        public async Task The_platform_sees_each_question_once_with_its_count_and_no_name_of_a_shop()
        {
            var (cafe, kirana) = (Shop("Cafe Blue", "cafe"), Shop("Kirana Gold", "grocery"));
            await Ask(cafe, "How do I print a menu?");
            await Ask(cafe, "how do i print a MENU", role: "waiter", page: "/pos");
            await Ask(kirana, "How do I print a menu??", role: "manager", language: "gu");
            await Ask(kirana, "Is there a dark mode?", role: "admin", answerId: "text-too-small");

            var body = await As("platform").GetStringAsync("/api/platform/help/questions");
            Assert.DoesNotContain("Cafe Blue", body);
            Assert.DoesNotContain("Kirana Gold", body);
            var lines = await Lines(As("platform"), "/api/platform/help/questions");
            Assert.Equal(2, lines.Count);
            Assert.Equal(3, lines[0].Count);
            Assert.Equal(2, lines[0].Shops);
            Assert.Equal(new[] { "en", "gu" }, lines[0].Languages);
            Assert.Equal(new[] { "/orders", "/pos" }, lines[0].Pages);
            Assert.Equal(new[] { "v3.2.3" }, lines[0].Versions);
            Assert.Null(lines[0].AnswerId);
            Assert.Equal("text-too-small", lines[1].AnswerId);
        }

        [Fact]
        public async Task An_owner_sees_only_the_questions_of_the_own_business()
        {
            var (one, two) = (Shop("One", "cafe"), Shop("Two", "cafe"));
            await Ask(one, "Where is my logo?");
            await Ask(two, "Can I sell on credit cards?");
            Assert.Equal("Where is my logo?", Assert.Single(await Lines(As("admin", one), "/api/help/questions")).Text);
            foreach (var role in new[] { "manager", "cashier", "waiter", "kitchen" })
                Assert.Equal(HttpStatusCode.Forbidden, (await As(role, one).GetAsync("/api/help/questions")).StatusCode);
        }

        [Fact]
        public async Task Only_the_platform_owner_reads_and_writes_the_lists_of_all_shops()
        {
            foreach (var role in new[] { "admin", "manager", "cashier" })
            {
                Assert.Equal(HttpStatusCode.Forbidden, (await As(role).GetAsync("/api/platform/help/questions")).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await As(role).GetAsync("/api/platform/help/answers")).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await As(role).GetAsync("/api/platform/help/log")).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await As(role).PutAsJsonAsync("/api/platform/help/answers/x-y", new { answer = Answer(), on = true })).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await As(role).PostAsJsonAsync("/api/platform/help/questions/remove", new { text = "x" })).StatusCode);
            }
            Assert.Equal(HttpStatusCode.Forbidden, (await As("platform").PostAsJsonAsync("/api/help/questions", new { text = "hello there" })).StatusCode);
            using var normal = new WebApplicationFactory<Program>().WithWebHostBuilder(b => b.ConfigureServices(s =>
            {
                s.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                s.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                s.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(Guid.NewGuid().ToString()));
            }));
            Assert.Equal(HttpStatusCode.Unauthorized, (await normal.CreateClient().PostAsJsonAsync("/api/help/questions", new { text = "hello there" })).StatusCode); // nobody signed in
        }

        [Fact]
        public async Task Empty_questions_and_strange_fields_are_not_kept()
        {
            var shop = Shop("Three", "cafe");
            await Ask(shop, "   ");
            await Ask(shop, "?");
            await Ask(shop, "9876543210");
            Assert.Empty(await Lines(As("admin", shop), "/api/help/questions"));
            await Ask(shop, "A good question", language: "fr", page: "/orders?name=Asha", answerId: "<b>");
            var line = Assert.Single(await Lines(As("admin", shop), "/api/help/questions"));
            Assert.Equal(new[] { "en" }, line.Languages);
            Assert.Equal(new[] { "/" }, line.Pages);
            Assert.Null(line.AnswerId);
        }

        [Fact]
        public async Task Questions_go_away_after_90_days_and_a_shop_keeps_its_newest_500()
        {
            var (busy, quiet) = (Shop("Busy", "cafe"), Shop("Quiet", "cafe"));
            await Ask(quiet, "An old question");
            _clock.Now = _clock.Now.AddDays(89);
            await Ask(quiet, "A new question");
            Assert.Equal(2, (await Lines(As("admin", quiet), "/api/help/questions")).Count);
            _clock.Now = _clock.Now.AddDays(2);
            Assert.Equal("A new question", Assert.Single(await Lines(As("admin", quiet), "/api/help/questions")).Text);

            using (var scope = _factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                for (var i = 0; i < 500; i++)
                    db.HelpQuestions.Add(new HelpQuestion { TenantId = busy, Text = "q " + i, AskedAt = _clock.Now.UtcDateTime.AddMinutes(-500 + i) });
                await db.SaveChangesAsync();
            }
            await Ask(busy, "One more");
            using (var scope = _factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var left = await db.HelpQuestions.Where(q => q.TenantId == busy).Select(q => q.Text).ToListAsync();
                Assert.Equal(500, left.Count);
                Assert.DoesNotContain("q 0", left);
                Assert.Contains("One more", left);
                Assert.Equal("A new question", (await db.HelpQuestions.SingleAsync(q => q.TenantId == quiet)).Text); // the 91 days old row is really gone
            }
        }

        [Fact]
        public async Task An_answer_is_saved_shown_logged_and_takes_its_question_off_the_list()
        {
            var shop = Shop("Four", "cafe");
            await Ask(shop, "How do I print twice?");
            await Ask(shop, "Something else");
            var saved = await Save("print-two-bills", Answer(words: "two copies; duplicate"), question: "how do I print twice");
            Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
            Assert.Equal("Something else", Assert.Single(await Lines(As("platform"), "/api/platform/help/questions")).Text);

            var row = Assert.Single((await As("platform").GetFromJsonAsync<List<HelpAnswerDto>>("/api/platform/help/answers"))!);
            Assert.True(row.On);
            Assert.Equal("Orders → Print", row.Answer.Steps.En![0]);
            Assert.False(string.IsNullOrEmpty(row.ChangedBy));

            await Save("print-two-bills", Answer(q: "How do I print two bills?"));
            await Save("print-two-bills", Answer(q: "How do I print two bills?"), on: false);
            var log = JsonDocument.Parse(await As("platform").GetStringAsync("/api/platform/help/log")).RootElement.EnumerateArray().ToList();
            Assert.Equal(new[] { "Switched off", "Changed", "Created" }, log.Select(l => l.GetProperty("action").GetString()));
            var change = JsonDocument.Parse(log[1].GetProperty("details").GetString()!).RootElement;
            Assert.Equal("How do I print twice?", change.GetProperty("before").GetProperty("answer").GetProperty("Q").GetProperty("En").GetString());
            Assert.Equal("How do I print two bills?", change.GetProperty("after").GetProperty("answer").GetProperty("Q").GetProperty("En").GetString());
        }

        // As text: data that xunit can not write into the name of a test is one line in the test list, and GitHub counts the list.
        private static string Text(object answer) => JsonSerializer.Serialize(answer);

        public static TheoryData<string, string, string> Refused => new()
        {
            { "Bad Id", Text(Answer()), "id" },
            { new string('a', 51), Text(Answer()), "id" },
            { "no-question", Text(Answer(q: " ")), "q.en" },
            { "one-step", Text(Answer(steps: new[] { "Only one" })), "steps.en" },
            { "seven", Text(Answer(steps: Enumerable.Repeat("Step", 7).ToArray())), "steps.en" },
            { "html", Text(Answer(steps: new[] { "<b>Bold</b>", "Two" })), "steps.en" },
            { "html-q", Text(Answer(q: "<script>alert(1)</script>")), "steps.en" },
            { "braces", Text(Answer(steps: new[] { "{nav.staff}", "Two" })), "steps.en" },
            { "long", Text(Answer(steps: new[] { new string('x', 201), "Two" })), "steps.en" },
            { "half-gu", Text(Answer(gu: "સવાલ")), "steps.gu" },
            { "words", Text(Answer(words: "<i>")), "words" },
            { "types", Text(Answer(types: new[] { "spaceship" })), "types" },
        };

        [Theory]
        [MemberData(nameof(Refused))]
        public async Task A_wrong_answer_is_refused_and_not_saved(string id, string answer, string field)
        {
            var response = await Save(id, JsonDocument.Parse(answer).RootElement);
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.True(JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement.GetProperty("errors").TryGetProperty(field, out _), await response.Content.ReadAsStringAsync());
            Assert.Empty((await As("platform").GetFromJsonAsync<List<HelpAnswerDto>>("/api/platform/help/answers"))!);
        }

        [Fact]
        public async Task Everybody_reads_only_what_is_on_and_a_shop_only_its_business_type()
        {
            var (cafe, kirana) = (Shop("Five", "cafe"), Shop("Six", "grocery"));
            await Save("for-all", Answer(gu: "બે વાર કેવી રીતે છાપું?", guSteps: new[] { "ઓર્ડર -> પ્રિન્ટ", "તમને દેખાશે: બે બિલ." }));
            await Save("for-food", Answer(types: new[] { "restaurant", "cafe" }));
            await Save("off", Answer(), on: false);

            static async Task<List<string>> Ids(HttpClient client) =>
                JsonDocument.Parse(await client.GetStringAsync("/api/public/guide/help-answers")).RootElement.GetProperty("answers").EnumerateArray().Select(a => a.GetProperty("id").GetString()!).ToList();
            Assert.Equal(new[] { "for-all", "for-food" }, await Ids(_factory.CreateClient()));
            Assert.Equal(new[] { "for-all", "for-food" }, await Ids(As("cashier", cafe)));
            Assert.Equal(new[] { "for-all" }, await Ids(As("cashier", kirana)));
            Assert.Contains("બે વાર", await _factory.CreateClient().GetStringAsync("/api/public/guide/help-answers"));
        }

        [Fact]
        public async Task The_browser_loads_the_answers_again_only_after_a_change()
        {
            await Save("first", Answer());
            var client = _factory.CreateClient();
            var one = await client.GetAsync("/api/public/guide/help-answers");
            Assert.Equal("application/json", one.Content.Headers.ContentType?.MediaType);
            async Task<HttpResponseMessage> Again()
            {
                var request = new HttpRequestMessage(HttpMethod.Get, "/api/public/guide/help-answers");
                request.Headers.IfNoneMatch.Add(one.Headers.ETag!);
                return await client.SendAsync(request);
            }
            Assert.Equal(HttpStatusCode.NotModified, (await Again()).StatusCode);
            await Save("second", Answer());
            Assert.Equal(HttpStatusCode.OK, (await Again()).StatusCode);
        }

        // The cloud as a shop PC sees it.
        private sealed class Cloud : HttpMessageHandler
        {
            public HttpStatusCode Status { get; set; } = HttpStatusCode.OK;
            public string Body { get; set; } = "";
            public string? Asked { get; private set; }
            protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
            {
                Asked = request.RequestUri!.ToString();
                if (Status == 0) throw new HttpRequestException("no internet");
                return Task.FromResult(new HttpResponseMessage(Status) { Content = new StringContent(Body, System.Text.Encoding.UTF8, "application/json") });
            }
        }

        [Fact]
        public async Task A_shop_pc_copies_the_answers_and_keeps_them_without_internet()
        {
            await Save("keep", Answer(types: new[] { "cafe" }));
            await Save("gone-later", Answer());
            var cloud = new Cloud { Body = await _factory.CreateClient().GetStringAsync("/api/public/guide/help-answers") };

            var name = Guid.NewGuid().ToString();
            using var pc = new ServiceCollection().AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(name)).BuildServiceProvider();
            IConfiguration Config(string? url) => new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["Licence:ServerUrl"] = url }).Build();
            var sync = new HelpAnswerSync(new HttpClient(cloud), pc.GetRequiredService<IServiceScopeFactory>(), _clock, Config("https://cloud.test/"));
            async Task<string[]> Here()
            {
                using var scope = pc.CreateScope();
                return await scope.ServiceProvider.GetRequiredService<AppDbContext>().HelpAnswers.Where(a => a.On).OrderBy(a => a.Id).Select(a => a.Id).ToArrayAsync();
            }

            Assert.Equal(2, await sync.Run(default));
            Assert.Equal("https://cloud.test/api/public/guide/help-answers", cloud.Asked);
            Assert.Equal(new[] { "gone-later", "keep" }, await Here());

            foreach (var (status, body) in new[] { ((HttpStatusCode)0, ""), (HttpStatusCode.InternalServerError, "{}"), (HttpStatusCode.OK, "<html>"), (HttpStatusCode.OK, "{}") })
            {
                (cloud.Status, cloud.Body) = (status, body);
                Assert.Null(await sync.Run(default));
                Assert.Equal(new[] { "gone-later", "keep" }, await Here());
            }

            await Save("gone-later", Answer(), on: false);
            (cloud.Status, cloud.Body) = (HttpStatusCode.OK, await _factory.CreateClient().GetStringAsync("/api/public/guide/help-answers"));
            Assert.Equal(1, await sync.Run(default));
            Assert.Equal(new[] { "keep" }, await Here());

            // An answer that breaks the rules is left out; a business type that this version does not know yet is fine.
            Assert.Equal(1, await sync.Apply(new[]
            {
                new PublicHelpAnswer("bad", new HelpTexts("<b>", null, null), null, new HelpSteps(new[] { "a", "b" }, null, null), Array.Empty<string>()),
                new PublicHelpAnswer("new-type", new HelpTexts("Question", null, null), null, new HelpSteps(new[] { "a", "b" }, null, null), new[] { "pharmacy-2030" }),
            }, default));
            Assert.Equal(new[] { "new-type" }, await Here());
            Assert.Null(await new HelpAnswerSync(new HttpClient(cloud), pc.GetRequiredService<IServiceScopeFactory>(), _clock, Config("")).Run(default));
        }
    }
}
