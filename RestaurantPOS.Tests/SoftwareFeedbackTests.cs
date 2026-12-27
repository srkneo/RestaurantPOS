using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Security.Cryptography;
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
    // FEED1 (owner, 25 Dec 2026): feedback about the software: from a business on the website, from a shop PC with and without internet,
    // the Telegram message, the table of the platform owner and the answer.
    public class SoftwareFeedbackTests : IClassFixture<WebApplicationFactory<Program>>, IDisposable
    {
        private sealed class Phone : IOtpSender
        {
            public ConcurrentQueue<string> Texts { get; } = new();
            public bool Broken { get; set; }
            public bool Ready => false;
            public Task<bool> SendAsync(string text, CancellationToken ct = default)
            {
                if (Broken) throw new HttpRequestException("no telegram");
                Texts.Enqueue(text);
                return Task.FromResult(true);
            }
        }

        // The internet between the shop PC and the cloud.
        private sealed class Line(Func<HttpMessageHandler> cloud) : DelegatingHandler
        {
            public bool Cut { get; set; }
            public bool LoseAnswer { get; set; }
            private HttpMessageInvoker? _to;
            protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
            {
                if (Cut) throw new HttpRequestException("no internet");
                var answer = await (_to ??= new HttpMessageInvoker(cloud())).SendAsync(request, ct);
                if (LoseAnswer) throw new HttpRequestException("connection lost");
                return answer;
            }
        }

        private readonly WebApplicationFactory<Program> _factory;
        private readonly ECDsa _key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        private readonly Phone _phone = new();

        public SoftwareFeedbackTests(WebApplicationFactory<Program> factory) => _factory = factory;

        public void Dispose() => _key.Dispose();

        private WebApplicationFactory<Program> Build(Dictionary<string, string?> settings, HttpMessageHandler? line = null)
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder =>
            {
                builder.UseSetting("App:Version", "3.2.8");
                builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(settings));
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                    services.RemoveAll<IOtpSender>();
                    services.AddSingleton<IOtpSender>(_phone);
                    if (line is not null)
                    {
                        services.AddHttpClient<FeedbackSync>().ConfigurePrimaryHttpMessageHandler(() => line);
                        services.AddHttpClient<ILicenceCloud, HttpLicenceCloud>().ConfigurePrimaryHttpMessageHandler(() => line);
                    }
                    foreach (var worker in services.Where(d => d.ImplementationType == typeof(LicenceRenewalWorker) || d.ImplementationType == typeof(FeedbackWorker)).ToList()) services.Remove(worker);
                    services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                    services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
                });
            });
        }

        private WebApplicationFactory<Program> Cloud() => Build(new() { ["Licence:PrivateKey"] = Convert.ToBase64String(_key.ExportPkcs8PrivateKey()) });

        private WebApplicationFactory<Program> ShopPc(HttpMessageHandler line) => Build(new()
        {
            ["Licence:Required"] = "true", ["Licence:PublicKey"] = Convert.ToBase64String(_key.ExportSubjectPublicKeyInfo()), ["Licence:ServerUrl"] = "http://cloud.test"
        }, line);

        private static HttpClient As(WebApplicationFactory<Program> f, string role, int tenant = 1)
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant.ToString());
            client.DefaultRequestHeaders.UserAgent.ParseAdd("Mozilla/5.0");
            return client;
        }

        private static void Change(WebApplicationFactory<Program> f, Action<AppDbContext> change)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            change(db);
            db.SaveChanges();
        }

        private static void Name(WebApplicationFactory<Program> f, string name, string type, string? phone) => Change(f, db =>
        {
            var tenant = db.Tenants.Single(t => t.Id == 1);
            (tenant.Name, tenant.OutletType, tenant.OwnerPhone) = (name, type, phone);
        });

        private static async Task<(long Id, bool Sent)> Send(HttpClient client, object body)
        {
            var response = await client.PostAsJsonAsync("/api/feedback", body);
            Assert.True(response.IsSuccessStatusCode, await response.Content.ReadAsStringAsync());
            var answer = await response.Content.ReadFromJsonAsync<JsonElement>();
            return (answer.GetProperty("id").GetInt64(), answer.GetProperty("sent").GetBoolean());
        }

        private static async Task<FeedbackListDto> Table(WebApplicationFactory<Program> cloud, string query = "") => (await As(cloud, "platform").GetFromJsonAsync<FeedbackListDto>("/api/platform/feedback" + query))!;

        [Fact]
        public async Task A_cashier_writes_a_problem_and_the_platform_owner_sees_everything_about_it()
        {
            var cloud = Cloud();
            Name(cloud, "Shree Kirana", "grocery", "98250 12345");
            var (_, sent) = await Send(As(cloud, "cashier"), new { kind = "problem", text = " Bill print is too small.\nPlease <b>repair</b> ", page = "/retail/billing", language = "gu" });
            Assert.True(sent);

            var table = await Table(cloud);
            Assert.Equal((1, 0, 0), (table.New, table.Work, table.Done));
            var line = Assert.Single(table.Lines);
            Assert.Equal(("problem", "Bill print is too small.\nPlease <b>repair</b>", "/retail/billing"), (line.Kind, line.Text, line.Page));
            Assert.Equal(("Shree Kirana", "grocery", "98250 12345", "cashier", "test@pos.local"), (line.Business, line.BusinessType, line.Phone, line.Role, line.UserName));
            Assert.Equal(("web", "3.2.8", "Mozilla/5.0", "gu", "new"), (line.Edition, line.Version, line.Device, line.Language, line.Status));

            var text = Assert.Single(_phone.Texts);
            Assert.Contains("Problem from Shree Kirana\nBill print is too small.", text);
            Assert.Contains("cashier, 98250 12345", text);
        }

        [Fact]
        public async Task The_answer_comes_back_to_the_business_and_to_nobody_else()
        {
            var cloud = Cloud();
            Change(cloud, db => db.Tenants.Add(new Tenant { Id = 2, Name = "Other shop", IsActive = true }));
            var (id, _) = await Send(As(cloud, "admin"), new { kind = "idea", text = "Show the profit of a day" });
            await Send(As(cloud, "admin", 2), new { kind = "other", text = "Thank you, it is good" });

            var answered = await As(cloud, "platform").PutAsJsonAsync($"/api/platform/feedback/{id}", new { status = "done", answer = " It is in version 3.7.0 " });
            Assert.Equal(HttpStatusCode.OK, answered.StatusCode);
            var own = Assert.Single((await As(cloud, "manager").GetFromJsonAsync<List<OwnFeedbackDto>>("/api/feedback"))!);
            Assert.Equal(("done", "It is in version 3.7.0", true), (own.Status, own.Answer, own.Sent));
            Assert.NotNull(own.AnsweredAt);
            Assert.Equal("Thank you, it is good", Assert.Single((await As(cloud, "admin", 2).GetFromJsonAsync<List<OwnFeedbackDto>>("/api/feedback"))!).Text);
            // A cashier sees only the own lines; these came from the owner.
            Change(cloud, db => { foreach (var f in db.SoftwareFeedbacks) f.UserId = "owner-1"; });
            Assert.Empty((await As(cloud, "cashier").GetFromJsonAsync<List<OwnFeedbackDto>>("/api/feedback"))!);

            // Taking the answer away again, and the filters of the table.
            await As(cloud, "platform").PutAsJsonAsync($"/api/platform/feedback/{id}", new { status = "work", answer = "" });
            var table = await Table(cloud, "?status=work");
            Assert.Equal((1, 1, 0, 1), (table.New, table.Work, table.Done, table.Lines.Count));
            Assert.Null(table.Lines[0].Answer);
            Assert.Equal("Other shop", Assert.Single((await Table(cloud, "?q=OTHER%20shop")).Lines).Business);
            Assert.Equal("idea", Assert.Single((await Table(cloud, "?kind=idea")).Lines).Kind);
            Assert.Empty((await Table(cloud, "?q=nothing%20like%20this")).Lines);
        }

        [Theory]
        [InlineData("complaint", "Something is wrong here")]
        [InlineData(null, "Something is wrong here")]
        [InlineData("problem", "  bad  ")]
        [InlineData("problem", null)]
        public async Task Feedback_without_a_kind_or_without_words_is_refused(string? kind, string? text)
        {
            var cloud = Cloud();
            Assert.Equal(HttpStatusCode.BadRequest, (await As(cloud, "admin").PostAsJsonAsync("/api/feedback", new { kind, text })).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await As(cloud, "admin").PostAsJsonAsync("/api/feedback", new { kind = "problem", text = new string('a', 1001) })).StatusCode);
            Assert.Empty((await Table(cloud)).Lines);
            Assert.Empty(_phone.Texts);
        }

        [Fact]
        public async Task Nobody_reads_the_table_or_answers_but_the_platform_owner()
        {
            var cloud = Cloud();
            var (id, _) = await Send(As(cloud, "waiter"), new { kind = "problem", text = "The kitchen ticket is late" });
            foreach (var role in new[] { "admin", "manager", "cashier" })
            {
                Assert.Equal(HttpStatusCode.Forbidden, (await As(cloud, role).GetAsync("/api/platform/feedback")).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await As(cloud, role).PutAsJsonAsync($"/api/platform/feedback/{id}", new { status = "done" })).StatusCode);
            }
            Assert.Equal(HttpStatusCode.Forbidden, (await As(cloud, "platform").PostAsJsonAsync("/api/feedback", new { kind = "idea", text = "From myself" })).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await As(cloud, "platform").PutAsJsonAsync($"/api/platform/feedback/{id}", new { status = "closed" })).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await As(cloud, "platform").PutAsJsonAsync("/api/platform/feedback/999", new { status = "done" })).StatusCode);
        }

        [Fact]
        public async Task Two_presses_make_one_line_and_a_day_has_a_limit()
        {
            var cloud = Cloud();
            var body = new { kind = "problem", text = "The printer stopped", clientId = Guid.NewGuid().ToString() };
            var first = await Send(As(cloud, "cashier"), body);
            Assert.Equal(first, await Send(As(cloud, "cashier"), body));
            // The same number from another business is not told anything.
            Change(cloud, db => db.Tenants.Add(new Tenant { Id = 2, Name = "Other shop", IsActive = true }));
            Assert.Equal(HttpStatusCode.BadRequest, (await As(cloud, "cashier", 2).PostAsJsonAsync("/api/feedback", body)).StatusCode);
            Assert.Single(_phone.Texts);

            Change(cloud, db => db.SoftwareFeedbacks.AddRange(Enumerable.Range(0, 49).Select(_ => new SoftwareFeedback
            { TenantId = 1, ClientId = Guid.NewGuid().ToString("N"), Text = "again", CreatedAt = DateTime.UtcNow, SentAt = DateTime.UtcNow })));
            Assert.Equal(HttpStatusCode.TooManyRequests, (await As(cloud, "cashier").PostAsJsonAsync("/api/feedback", new { kind = "idea", text = "One more idea" })).StatusCode);
        }

        [Fact]
        public async Task Telegram_that_does_not_answer_loses_no_feedback()
        {
            var cloud = Cloud();
            _phone.Broken = true;
            Assert.True((await Send(As(cloud, "admin"), new { kind = "problem", text = "The report is empty" })).Sent);
            Assert.Single((await Table(cloud)).Lines);
        }

        private async Task<(WebApplicationFactory<Program> Cloud, WebApplicationFactory<Program> Shop, Line Line, ShopLicence Licence)> ShopWithKey()
        {
            var cloud = Cloud();
            var line = new Line(() => cloud.Server.CreateHandler());
            var shop = ShopPc(line);
            Name(shop, "Maruti Mart", "grocery", null);
            Change(shop, db => db.Outlets.IgnoreQueryFilters().First(o => o.TenantId == 1).Phone = "9876543210");
            var made = await As(cloud, "platform").PostAsJsonAsync("/api/platform/licences", new { customer = "Maruti Mart", plan = "yearly" });
            var key = (await made.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("key").GetString();
            var activated = await As(shop, "admin").PostAsJsonAsync("/api/licence/activate", new { key });
            Assert.True(activated.IsSuccessStatusCode, await activated.Content.ReadAsStringAsync());
            using var scope = cloud.Services.CreateScope();
            return (cloud, shop, line, scope.ServiceProvider.GetRequiredService<AppDbContext>().ShopLicences.Single());
        }

        private static async Task<bool> SyncNow(WebApplicationFactory<Program> shop)
        {
            using var scope = shop.Services.CreateScope();
            return await scope.ServiceProvider.GetRequiredService<FeedbackSync>().Run(default);
        }

        [Fact]
        public async Task A_shop_pc_keeps_it_without_internet_and_sends_it_once_later()
        {
            var (cloud, shop, line, licence) = await ShopWithKey();
            line.Cut = true;
            Assert.False((await Send(As(shop, "manager"), new { kind = "problem", text = "The drawer does not open", page = "/retail/billing" })).Sent);
            Assert.False(Assert.Single((await As(shop, "manager").GetFromJsonAsync<List<OwnFeedbackDto>>("/api/feedback"))!).Sent);
            Assert.Empty((await Table(cloud)).Lines);

            // The cloud takes it, but the answer is lost on the way: the next try makes no second line and no second message.
            (line.Cut, line.LoseAnswer) = (false, true);
            Assert.False(await SyncNow(shop));
            line.LoseAnswer = false;
            Assert.True(await SyncNow(shop));
            var row = Assert.Single((await Table(cloud)).Lines);
            Assert.Equal(("Maruti Mart", "shop-pc", licence.Id, 0, "9876543210", "/retail/billing"), (row.Business, row.Edition, row.LicenceId!.Value, row.TenantId, row.Phone, row.Page));
            Assert.Contains("(shop PC)", Assert.Single(_phone.Texts));

            await As(cloud, "platform").PutAsJsonAsync($"/api/platform/feedback/{row.Id}", new { status = "done", answer = "Repaired in 3.2.9" });
            Assert.True(await SyncNow(shop));
            var own = Assert.Single((await As(shop, "admin").GetFromJsonAsync<List<OwnFeedbackDto>>("/api/feedback"))!);
            Assert.Equal((true, "done", "Repaired in 3.2.9"), (own.Sent, own.Status, own.Answer));
        }

        [Fact]
        public async Task A_shop_pc_sends_at_once_with_internet_also_when_its_licence_was_stopped()
        {
            var (cloud, shop, _, licence) = await ShopWithKey();
            Assert.Equal(HttpStatusCode.OK, (await As(cloud, "platform").PostAsync($"/api/platform/licences/{licence.Id}/revoke", null)).StatusCode);
            Change(shop, db => { var r = db.LicenceRecords.Single(); r.Payload = null; });
            // Billing is stopped on this PC, and still the owner can write.
            Assert.True((await Send(As(shop, "admin"), new { kind = "other", text = "I have paid, why is it stopped?" })).Sent);
            Assert.Single((await Table(cloud)).Lines);
        }

        [Fact]
        public async Task The_cloud_takes_lines_only_from_the_pc_of_the_key_and_leaves_bad_lines_out()
        {
            var (cloud, _, _, licence) = await ShopWithKey();
            var client = cloud.CreateClient();
            object Item(string id, string text = "Please add a weekly report", string kind = "idea") => new { clientId = id, kind, text, createdAt = DateTime.UtcNow.AddDays(400) };
            var good = Guid.NewGuid().ToString("N");
            Assert.Equal(HttpStatusCode.NotFound, (await client.PostAsJsonAsync("/api/licence/feedback", new { key = "POS-NO", deviceId = "x", items = new[] { Item(good) } })).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync("/api/licence/feedback", new { key = licence.Key, deviceId = "other-pc", items = new[] { Item(good) } })).StatusCode);

            var items = new[] { Item(good), Item(good), Item("short"), Item(Guid.NewGuid().ToString("N"), "bad"), Item(Guid.NewGuid().ToString("N"), kind: "spam") };
            var response = await client.PostAsJsonAsync("/api/licence/feedback", new { key = licence.Key.ToLowerInvariant(), deviceId = licence.DeviceId, items });
            var lines = (await response.Content.ReadFromJsonAsync<ShopFeedbackResponse>())!.Lines;
            Assert.Equal(good, Assert.Single(lines).ClientId);
            var row = Assert.Single((await Table(cloud)).Lines);
            // A PC with a wrong clock: the time of arrival counts. Without a name the licence says who it is.
            Assert.True(row.CreatedAt <= DateTime.UtcNow.AddMinutes(1));
            Assert.Equal("Maruti Mart", row.Business);
            // Another PC cannot ask for the answers of this one.
            var asked = await client.PostAsJsonAsync("/api/licence/feedback", new { key = licence.Key, deviceId = "other-pc", open = new[] { good } });
            Assert.Equal(HttpStatusCode.Forbidden, asked.StatusCode);
        }

        [Fact]
        public async Task A_server_without_licences_takes_no_shop_pc()
        {
            var f = Build(new() { ["Licence:PrivateKey"] = "" });
            Assert.Equal(HttpStatusCode.NotFound, (await f.CreateClient().PostAsJsonAsync("/api/licence/feedback", new { key = "a", deviceId = "b" })).StatusCode);
        }
    }
}
