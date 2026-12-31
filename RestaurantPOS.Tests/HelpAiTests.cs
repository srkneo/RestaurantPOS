using System;
using System.Collections.Generic;
using System.IO;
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
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // HELP2, website: the AI only picks the id of a ready answer, stays inside its limits, and is off until the platform owner switches it on.
    public class HelpAiTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private sealed class Clock : TimeProvider
        {
            public DateTimeOffset Now { get; set; } = new(2026, 12, 24, 10, 0, 0, TimeSpan.Zero);
            public override DateTimeOffset GetUtcNow() => Now;
        }

        private sealed class PlayedBedrock : IBedrock
        {
            public readonly List<(string Model, string Instructions, string Prompt)> Sent = new();
            public Func<CancellationToken, Task<BedrockSaid>> Says { get; set; } = _ => Task.FromResult(new BedrockSaid("bill-not-printing", 400, 5));

            public Task<BedrockSaid> AskAsync(string model, string instructions, string prompt, CancellationToken ct)
            {
                lock (Sent) Sent.Add((model, instructions, prompt));
                return Says(ct);
            }
        }

        private readonly Clock _clock = new();
        private readonly PlayedBedrock _bedrock = new();
        private readonly WebApplicationFactory<Program> _factory;

        public HelpAiTests(WebApplicationFactory<Program> factory)
        {
            var dbName = Guid.NewGuid().ToString();
            _factory = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            {
                services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                services.RemoveAll<TimeProvider>();
                services.AddSingleton<TimeProvider>(_clock);
                services.RemoveAll<IBedrock>();
                services.AddSingleton<IBedrock>(_bedrock);
                services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
            }));
        }

        private HttpClient As(string role, int tenant = 1)
        {
            var client = _factory.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant.ToString());
            return client;
        }

        // OFFA20b: the offline Android app asks without a sign-in. Every phone has its own questions of the day.
        [Fact]
        public async Task The_offline_app_gets_the_helper_too_with_its_own_limit_and_tells_what_found_no_answer()
        {
            Assert.Equal(HttpStatusCode.OK, (await As("platform").PutAsJsonAsync("/api/platform/help/ai", new { on = true, model = "google.gemma-3-4b-it", dollarsIn = 0.05, dollarsOut = 0.09, questionsPerDay = 2, dollarsPerMonth = 5 })).StatusCode);
            var app = _factory.CreateClient();
            app.DefaultRequestHeaders.Add("Origin", POSSystem.Menu.OfflineMenuScan.AppOrigin);
            var (one, two) = (Guid.NewGuid().ToString("N"), Guid.NewGuid().ToString("N"));
            async Task<string> State(string? phone, string text = "bill nathi chhapatu") => (await (await app.PostAsJsonAsync(OfflineHelp.Ai, new { phone, text, choices = Two })).Content.ReadFromJsonAsync<HelpAiAnswerDto>())!.ToString();
            async Task<bool> On(string phone) => JsonDocument.Parse(await app.GetStringAsync($"{OfflineHelp.Ai}?phone={phone}")).RootElement.GetProperty("on").GetBoolean();

            Assert.True(await On(one));
            Assert.Equal(new HelpAiAnswerDto("found", "bill-not-printing").ToString(), await State(one));
            Assert.Equal(new HelpAiAnswerDto("found", "bill-not-printing").ToString(), await State(one));
            Assert.Equal((new HelpAiAnswerDto("off").ToString(), false), (await State(one), await On(one)));
            Assert.Contains("found", await State(two));
            Assert.Equal(new HelpAiAnswerDto("off").ToString(), await State("me"));
            Assert.Equal(new HelpAiAnswerDto("off").ToString(), await State(null));
            Assert.Equal("found", (await Ask()).State); // a shop of the website has its own

            var told = await app.PostAsJsonAsync(OfflineHelp.Questions, new { phone = one, text = "printer 98765 43210 kharab", language = "gu", page = "/pos", version = "3.3.0" });
            Assert.Equal((HttpStatusCode.NoContent, POSSystem.Menu.OfflineMenuScan.AppOrigin), (told.StatusCode, told.Headers.GetValues("Access-Control-Allow-Origin").Single()));
            await app.PostAsJsonAsync(OfflineHelp.Questions, new { phone = "me", text = "not from the app" });
            var line = Assert.Single((await As("platform").GetFromJsonAsync<List<QuestionLine>>("/api/platform/help/questions"))!);
            Assert.Equal(("printer kharab", 1, "v3.3.0", "gu"), (line.Text, line.Shops, line.Versions.Single(), line.Languages.Single()));
            Assert.Empty((await As("admin").GetFromJsonAsync<List<QuestionLine>>("/api/help/questions"))!);
            Assert.Equal(HttpStatusCode.OK, (await app.GetAsync(OfflineHelp.Answers)).StatusCode);
        }

        private static readonly HelpAiChoice[] Two = { new("bill-not-printing", "The bill does not print. What do I do?"), new("add-staff", "How do I add a cashier or waiter?") };

        private async Task<HelpAiAnswerDto> Ask(string text = "bill nathi chhapatu", int tenant = 1, string role = "cashier", HelpAiChoice[]? choices = null)
        {
            var response = await As(role, tenant).PostAsJsonAsync("/api/help/ai", new { text, choices = choices ?? Two });
            response.EnsureSuccessStatusCode();
            return (await response.Content.ReadFromJsonAsync<HelpAiAnswerDto>())!;
        }

        private Task<HttpResponseMessage> Save(bool on = true, string model = "google.gemma-3-4b-it", decimal dollarsIn = 0.05m, decimal dollarsOut = 0.09m, int questionsPerDay = 30, decimal dollarsPerMonth = 5) =>
            As("platform").PutAsJsonAsync("/api/platform/help/ai", new { on, model, dollarsIn, dollarsOut, questionsPerDay, dollarsPerMonth });

        private async Task<bool> IsOn(int tenant = 1) => (await As("waiter", tenant).GetFromJsonAsync<JsonElement>("/api/help/ai")).GetProperty("on").GetBoolean();
        private async Task<HelpAiSetupDto> Setup() => (await As("platform").GetFromJsonAsync<HelpAiSetupDto>("/api/platform/help/ai"))!;

        private static string RepoFile(params string[] parts)
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj"))) dir = dir.Parent;
            return Path.Combine(new[] { dir!.FullName }.Concat(parts).ToArray());
        }

        [Fact]
        public void The_measuring_program_and_the_server_send_the_same_text()
        {
            var sample = JsonDocument.Parse(File.ReadAllText(RepoFile("windows", "tools", "help-ai-test", "help-ai-sample.json"))).RootElement;
            var q = HelpAiRules.Check(new AskHelpAi(sample.GetProperty("text").GetString(), sample.GetProperty("choices").Deserialize<HelpAiChoice[]>(JsonSerializerOptions.Web)), 1)!;
            Assert.Equal(sample.GetProperty("prompt").GetString(), HelpAiRules.Prompt(q));
            Assert.Equal(sample.GetProperty("grammar").GetString(), HelpAiRules.Grammar(q));
        }

        [Fact]
        public void The_settings_file_that_goes_out_is_complete_when_it_is_released()
        {
            var s = HelpAiSettings.Current;
            if (s.Released) Assert.Null(s.Problem());
            Assert.All(s.Files, f => Assert.Contains(f.Licence, new[] { "Apache-2.0", "MIT" }));
            Assert.InRange(s.Titles, 10, 60);
            Assert.InRange(s.Seconds, 1, 20);
            Assert.True(s.MinMemoryGb >= 8);
            Assert.NotEmpty(s.Instructions);
        }

        [Theory]
        [InlineData("bill-not-printing", "bill-not-printing")]
        [InlineData(" add-staff\n", "add-staff")]
        [InlineData("none", null)]
        [InlineData("", null)]
        [InlineData(null, null)]
        [InlineData("Bill-Not-Printing", null)]
        [InlineData("bill-not-printing.", null)]
        [InlineData("bill-not-printing add-staff", null)]
        [InlineData("The answer is add-staff", null)]
        [InlineData("open-the-drawer", null)]
        public void Anything_that_is_not_exactly_one_id_of_the_list_is_none(string? said, string? id) =>
            Assert.Equal(id, HelpAiRules.Pick(said, HelpAiRules.Check(new AskHelpAi("bill problem", Two), 1)!));

        [Fact]
        public void Bad_choices_are_left_out_and_there_are_never_too_many()
        {
            var many = Enumerable.Range(1, 100).Select(n => new HelpAiChoice($"answer-{n}", $"Question {n}?"));
            var bad = new HelpAiChoice?[] { null, new(null, "x"), new("none", "x"), new("Root ::= x", "x"), new("a\"b", "x"), new("no-title", " "), new("answer-1", "again") };
            var q = HelpAiRules.Check(new AskHelpAi("help me", bad.Concat(many).ToArray()!), 1)!;
            Assert.Equal(HelpAiSettings.Current.Titles + 6, q.Choices.Count); // 4 questions back, 2 look-ups (HELP3)
            Assert.Equal(q.Choices.Count, q.Choices.Select(c => c.Id).Distinct().Count());
            Assert.All(q.Choices, c => Assert.StartsWith("answer-", c.Id));
            Assert.Null(HelpAiRules.Check(new AskHelpAi("help me", bad.Take(6).ToArray()!), 1));
            Assert.Null(HelpAiRules.Check(new AskHelpAi(" ?! ", Two), 1));
            Assert.Null(HelpAiRules.Check(null, 1));
        }

        [Fact]
        public async Task It_is_off_until_the_platform_owner_switches_it_on()
        {
            Assert.False(await IsOn());
            Assert.Equal("off", (await Ask()).State);
            var setup = await Setup();
            Assert.False(setup.On);
            Assert.Equal((30, 5m, "google.gemma-3-4b-it"), (setup.QuestionsPerDay, setup.DollarsPerMonth, setup.Model));
            Assert.Empty(_bedrock.Sent);

            (await Save()).EnsureSuccessStatusCode();
            Assert.True(await IsOn());
            Assert.Equal(new HelpAiAnswerDto("found", "bill-not-printing"), await Ask());

            (await Save(on: false)).EnsureSuccessStatusCode();
            Assert.False(await IsOn());
            Assert.Equal("off", (await Ask()).State);
            Assert.Single(_bedrock.Sent);
        }

        [Fact]
        public async Task Only_the_question_and_the_titles_are_sent_without_long_numbers_or_mail()
        {
            using (var scope = _factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.Tenants.Add(new Tenant { Id = 71, Name = "Shreeji Dairy", IsActive = true });
                db.SaveChanges();
            }
            await Save();
            await Ask("bill of 98765 43210 for asha@mail.example does\nnot print", tenant: 71);
            var (model, instructions, prompt) = Assert.Single(_bedrock.Sent);
            Assert.Equal("google.gemma-3-4b-it", model);
            Assert.Equal(HelpAiSettings.Current.Instructions, instructions);
            Assert.EndsWith("Question: bill of for does not print", prompt);
            Assert.DoesNotContain("Shreeji", prompt + instructions);
            Assert.Equal(6, prompt.Split('\n').Length);
        }

        [Fact]
        public async Task Words_of_its_own_are_never_shown()
        {
            await Save();
            _bedrock.Says = _ => Task.FromResult(new BedrockSaid("Open Settings and press the red button", 400, 12));
            var response = await As("cashier").PostAsJsonAsync("/api/help/ai", new { text = "bill nathi chhapatu", choices = Two });
            var body = await response.Content.ReadAsStringAsync();
            Assert.Contains("none", body);
            Assert.DoesNotContain("red button", body);
        }

        [Fact]
        public async Task An_error_or_a_slow_answer_goes_back_to_the_ready_answers()
        {
            await Save();
            _bedrock.Says = _ => throw new Amazon.Runtime.AmazonServiceException("no role");
            Assert.Equal("off", (await Ask()).State);
            _bedrock.Says = async ct => { await Task.Delay(Timeout.Infinite, ct); return new BedrockSaid("add-staff", 1, 1); };
            var clock = System.Diagnostics.Stopwatch.StartNew();
            Assert.Equal("off", (await Ask()).State);
            Assert.InRange(clock.Elapsed.TotalSeconds, 3, 15);
            // Both are counted, with a guess on the high side: Amazon may have worked for them.
            var month = (await Setup()).Month;
            Assert.Equal(2, month.Questions);
            Assert.True(month.Dollars > 0);
        }

        [Fact]
        public async Task A_shop_has_its_questions_of_the_day_and_the_next_day_new_ones()
        {
            await Save(questionsPerDay: 2);
            Assert.Equal("found", (await Ask()).State);
            Assert.Equal("found", (await Ask()).State);
            Assert.Equal("off", (await Ask()).State);
            Assert.False(await IsOn());
            Assert.Equal("found", (await Ask(tenant: 2)).State);
            _clock.Now = _clock.Now.AddHours(9); // 24 December 19:00 UTC is already the 25th in India
            Assert.Equal("found", (await Ask()).State);
            var month = (await Setup()).Month;
            Assert.Equal((4, 2), (month.Questions, month.Shops));
        }

        [Fact]
        public async Task Nobody_can_ask_more_when_the_cost_of_the_month_is_reached()
        {
            await Save(dollarsPerMonth: 1);
            _bedrock.Says = _ => Task.FromResult(new BedrockSaid("none", 10_000_000, 10_000_000)); // 0.50 + 0.90 dollars
            Assert.Equal("none", (await Ask()).State);
            Assert.Equal("off", (await Ask(tenant: 2)).State);
            Assert.Equal(1.4m, (await Setup()).Month.Dollars);
            _clock.Now = new DateTimeOffset(2027, 1, 1, 6, 0, 0, TimeSpan.Zero);
            Assert.Equal(0, (await Setup()).Month.Questions);
            Assert.Equal("none", (await Ask(tenant: 2)).State);
        }

        [Fact]
        public async Task Questions_at_the_same_moment_do_not_go_over_the_limit()
        {
            await Save(questionsPerDay: 3);
            var answers = await Task.WhenAll(Enumerable.Range(0, 10).Select(_ => Ask()));
            Assert.Equal(3, answers.Count(a => a.State == "found"));
            Assert.Equal(3, _bedrock.Sent.Count);
        }

        [Theory]
        [InlineData("", 0.05, 0.09, 30, 5, "model")]
        [InlineData("a model; drop", 0.05, 0.09, 30, 5, "model")]
        [InlineData("google.gemma-3-4b-it", 0, 0.09, 30, 5, "dollarsIn")]
        [InlineData("google.gemma-3-4b-it", 0.05, 101, 30, 5, "dollarsOut")]
        [InlineData("google.gemma-3-4b-it", 0.05, 0.09, 0, 5, "questionsPerDay")]
        [InlineData("google.gemma-3-4b-it", 0.05, 0.09, 1001, 5, "questionsPerDay")]
        [InlineData("google.gemma-3-4b-it", 0.05, 0.09, 30, 0, "dollarsPerMonth")]
        [InlineData("google.gemma-3-4b-it", 0.05, 0.09, 30, 101, "dollarsPerMonth")]
        public async Task Wrong_settings_are_refused(string model, double dollarsIn, double dollarsOut, int perDay, double perMonth, string field)
        {
            var response = await Save(true, model, (decimal)dollarsIn, (decimal)dollarsOut, perDay, (decimal)perMonth);
            Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
            Assert.Contains($"\"{field}\"", await response.Content.ReadAsStringAsync());
            Assert.False((await Setup()).On);
        }

        [Fact]
        public async Task The_activity_log_says_who_switched_it()
        {
            await Save();
            await Save(on: false);
            var log = await As("platform").GetFromJsonAsync<JsonElement>("/api/platform/help/log");
            Assert.Equal(new[] { "Switched off", "Created" }, log.EnumerateArray().Select(l => l.GetProperty("action").GetString()));
            Assert.All(log.EnumerateArray(), l => Assert.Equal("ai-helper", l.GetProperty("entityId").GetString()));
        }

        [Fact]
        public async Task The_test_button_says_what_is_wrong_also_while_it_is_off()
        {
            var good = await (await As("platform").PostAsync("/api/platform/help/ai/test", null)).Content.ReadFromJsonAsync<JsonElement>();
            Assert.True(good.GetProperty("works").GetBoolean() && good.GetProperty("right").GetBoolean());
            _bedrock.Says = _ => throw new Amazon.Runtime.AmazonClientException("Unable to get IAM security credentials from EC2 Instance Metadata Service.");
            var bad = await (await As("platform").PostAsync("/api/platform/help/ai/test", null)).Content.ReadFromJsonAsync<JsonElement>();
            Assert.False(bad.GetProperty("works").GetBoolean());
            Assert.Contains("credentials", bad.GetProperty("problem").GetString());
            Assert.Equal(0, (await Setup()).Month.Shops);
        }

        [Theory]
        [InlineData("admin")]
        [InlineData("cashier")]
        public async Task Only_the_platform_owner_sets_it_up(string role)
        {
            Assert.Equal(HttpStatusCode.Forbidden, (await As(role).GetAsync("/api/platform/help/ai")).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(role).PutAsJsonAsync("/api/platform/help/ai", new { on = true })).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As(role).PostAsync("/api/platform/help/ai/test", null)).StatusCode);
        }
    }
}
