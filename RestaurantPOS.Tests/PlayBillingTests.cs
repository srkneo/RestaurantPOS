using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;
using static RestaurantPOS.Tests.CloudAndShopPc;

namespace RestaurantPOS.Tests
{
    // OFFA9b (owner, 31 Dec 2026): the offline Android app paid with Google Play. Google is played by a dictionary here.
    public class PlayBillingTests : IClassFixture<WebApplicationFactory<Program>>, IDisposable
    {
        private const string First = "token-of-the-first-month.AO-J1";
        private const string Second = "token-of-the-year-after.AO-J2";

        private sealed class FakeStore : IPlayStore
        {
            public Dictionary<string, PlayState> Paid { get; } = new();
            public List<string> Acknowledged { get; } = new();
            public List<PlayPlan> Known { get; set; } = new() { new("monthly", true, 120m), new("yearly", true, 1200m) };
            public string? Down { get; set; }
            public bool NoAcknowledge { get; set; }
            public int Reads { get; private set; }
            public PlayKey? Seen { get; private set; }

            public Task<PlayState> Read(PlayKey key, string package, string token, CancellationToken ct)
            {
                (Reads, Seen) = (Reads + 1, key);
                if (Down != null) throw new PlayException(Down);
                return Task.FromResult(Paid.TryGetValue(token, out var state) ? state with { Acknowledged = Acknowledged.Contains(token) } : throw new PlayException("Google does not know this payment.", true));
            }

            public Task Acknowledge(PlayKey key, string package, string product, string token, CancellationToken ct)
            {
                if (NoAcknowledge) throw new PlayException("Google did not answer (503). Try again later.");
                Acknowledged.Add(token);
                return Task.CompletedTask;
            }

            public Task<List<PlayPlan>> Plans(PlayKey key, string package, string product, CancellationToken ct) => Down != null ? throw new PlayException(Down) : Task.FromResult(Known);
        }

        private readonly CloudAndShopPc _both;
        private readonly WebApplicationFactory<Program> _cloud;
        private readonly FakeStore _google = new();
        private readonly string _phone = Guid.NewGuid().ToString("N");
        private static readonly string KeyFile = MakeKeyFile();

        public PlayBillingTests(WebApplicationFactory<Program> factory)
        {
            _both = new CloudAndShopPc(factory);
            _cloud = _both.Cloud().WithWebHostBuilder(b => b.UseSetting("RateLimits:LoginPerMinute", "1000").ConfigureServices(services =>
            {
                services.RemoveAll<IPlayStore>();
                services.AddSingleton<IPlayStore>(_google);
            }));
        }

        public void Dispose() => _both.Dispose();

        private static string MakeKeyFile()
        {
            using var rsa = RSA.Create(2048);
            return JsonSerializer.Serialize(new { type = "service_account", client_email = "pos@play-test.iam.gserviceaccount.com", private_key = rsa.ExportPkcs8PrivateKeyPem(), token_uri = "https://evil.example/token" });
        }

        private DateTime Now => _both.Time.GetUtcNow().UtcDateTime;
        private PlayState State(double days, string plan = "monthly", string state = "ACTIVE", bool renews = true, string? replaced = null) => new(state, "offline_pos", plan, Now.AddDays(days), renews, false, replaced);

        private async Task<(HttpStatusCode Code, JsonElement Body)> Post(string path, object body)
        {
            var response = await _cloud.CreateClient().PostAsJsonAsync("/api/offline-app/licence" + path, body);
            var text = await response.Content.ReadAsStringAsync();
            Assert.True(text.Length > 0, $"{path}: {(int)response.StatusCode} without words");
            return (response.StatusCode, JsonDocument.Parse(text).RootElement);
        }

        private Task<(HttpStatusCode Code, JsonElement Body)> Ask(double trialLeft = 30, string? phone = null, string mobile = "98250 12345", string? key = null) =>
            Post("", new { phone = phone ?? _phone, mobile, key, since = Now.AddDays(trialLeft - 30), business = "Asha Tea", type = "tea-stall", version = "3.3.0" });
        private Task<(HttpStatusCode Code, JsonElement Body)> Pay(string key, string token, string? phone = null) => Post("/play", new { key, phone = phone ?? _phone, token });
        private static string Key(JsonElement body) => body.GetProperty("key").GetString()!;
        private static string Message((HttpStatusCode, JsonElement Body) answer) => answer.Body.GetProperty("message").GetString()!;
        private double Days(JsonElement body) => (body.GetProperty("paidUntil").GetDateTime() - Now).TotalDays;
        private static JsonElement Play(JsonElement body) => body.GetProperty("play");

        private static object Form(bool on = true, string? key = null, string product = "offline_pos", string monthly = "monthly", string yearly = "yearly", decimal? monthPrice = null, decimal? yearPrice = null) =>
            new { on, package = "in.vyompos.offline", product, monthly, yearly, key, monthPrice, yearPrice };
        private Task<HttpResponseMessage> Save(object form) => As(_cloud, "platform").PutAsJsonAsync("/api/platform/play-billing", form);
        private async Task SwitchOn() => Assert.Equal(HttpStatusCode.OK, (await Save(Form(key: KeyFile))).StatusCode);

        [Fact]
        public async Task Off_until_the_owner_pastes_the_key_and_the_key_is_never_shown_again()
        {
            var (_, before) = await Ask();
            Assert.False(Play(before).GetProperty("on").GetBoolean());
            Assert.Contains("not set up yet", Message(await Pay(Key(before), First)));

            var refused = await Save(Form());
            Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
            Assert.Contains("Paste the key file first", await refused.Content.ReadAsStringAsync());
            Assert.Contains("not the key file", await (await Save(Form(key: "{\"type\":\"authorized_user\"}"))).Content.ReadAsStringAsync());

            await SwitchOn();
            var page = await As(_cloud, "platform").GetStringAsync("/api/platform/play-billing");
            Assert.Contains("pos@play-test.iam.gserviceaccount.com", page);
            Assert.DoesNotContain("PRIVATE KEY", page);
            Assert.DoesNotContain("PRIVATE KEY", Read(_cloud, db => db.PlaySetups.Single().SecretKey)!);
            // Saved again without the key: it stays.
            Assert.Equal(HttpStatusCode.OK, (await Save(Form(yearly: "yearly-2"))).StatusCode);
            var play = Play((await Ask()).Body);
            Assert.Equal((true, "in.vyompos.offline", "offline_pos", "monthly", "yearly-2", JsonValueKind.Null), (play.GetProperty("on").GetBoolean(), play.GetProperty("package").GetString(), play.GetProperty("product").GetString(),
                play.GetProperty("monthly").GetString(), play.GetProperty("yearly").GetString(), play.GetProperty("state").ValueKind));
        }

        [Fact]
        public async Task A_month_keeps_the_days_of_the_trial_and_renews_by_itself()
        {
            await SwitchOn();
            var key = Key((await Ask(trialLeft: 10)).Body);
            _google.Paid[First] = State(30);
            var (code, body) = await Pay(key, First);
            Assert.Equal(HttpStatusCode.OK, code);
            Assert.InRange(Days(body), 39.9, 40.1);
            Assert.Equal(("monthly", "ACTIVE", true), (body.GetProperty("plan").GetString(), Play(body).GetProperty("state").GetString(), Play(body).GetProperty("renews").GetBoolean()));
            Assert.Equal(First, Assert.Single(_google.Acknowledged));
            Assert.Equal("pos@play-test.iam.gserviceaccount.com", _google.Seen!.Email);
            Assert.Contains("paid for 1 month with Google Play", _both.Telegram.Texts.Last());

            // The app sends it again at every start: nothing is added and nobody is told twice.
            var texts = _both.Telegram.Texts.Count;
            Assert.InRange(Days((await Pay(key, First)).Body), 39.9, 40.1);
            Assert.Equal((texts, 1), (_both.Telegram.Texts.Count, _google.Acknowledged.Count));

            // Google is asked once a day, not at every question.
            var reads = _google.Reads;
            await Ask(key: key);
            Assert.Equal(reads, _google.Reads);
            _both.Time.Later += TimeSpan.FromDays(31);
            _google.Paid[First] = State(29);
            Assert.InRange(Days((await Ask(key: key)).Body), 38.9, 39.1);
            Assert.Equal("renews", Seen().Play);
            Assert.Equal(1, (await Setup()).GetProperty("paying").GetInt32());
        }

        [Fact]
        public async Task A_stopped_subscription_runs_to_its_end_and_a_refund_takes_the_days_back()
        {
            await SwitchOn();
            var key = Key((await Ask(trialLeft: 0)).Body);
            _google.Paid[First] = State(365, "yearly");
            Assert.Equal("yearly", (await Pay(key, First)).Body.GetProperty("plan").GetString());

            _both.Time.Later += TimeSpan.FromDays(2);
            _google.Paid[First] = State(363, "yearly", "CANCELED", renews: false);
            var body = (await Ask(key: key)).Body;
            Assert.InRange(Days(body), 362.9, 363.1);
            Assert.False(Play(body).GetProperty("renews").GetBoolean());
            Assert.Equal("ends", Seen().Play);

            _both.Time.Later += TimeSpan.FromDays(1);
            _google.Paid[First] = State(-0.5, "yearly", "EXPIRED", renews: false);
            Assert.InRange(Days((await Ask(key: key)).Body), -0.6, -0.4);
            Assert.Null(Seen().Play);
        }

        [Fact]
        public async Task From_a_month_to_a_year_goes_on_where_the_month_ended()
        {
            await SwitchOn();
            var key = Key((await Ask(trialLeft: 5)).Body);
            _google.Paid[First] = State(30);
            await Pay(key, First);
            _google.Paid[Second] = State(380, "yearly", replaced: First);
            var body = (await Pay(key, Second)).Body;
            Assert.InRange(Days(body), 384.9, 385.1);
            Assert.Equal("yearly", body.GetProperty("plan").GetString());
            Assert.True(Read(_cloud, db => db.PlayPayments.Single(p => p.Token == First).Closed));
        }

        [Fact]
        public async Task Google_does_not_answer_and_nothing_is_lost()
        {
            await SwitchOn();
            var key = Key((await Ask(trialLeft: 0)).Body);
            _google.Paid[First] = State(30);
            _google.Down = "Google did not answer. Try again later.";
            var late = await Pay(key, First);
            Assert.Equal(HttpStatusCode.ServiceUnavailable, late.Code);
            Assert.Contains("Your payment is safe", Message(late));
            Assert.Equal("Google did not answer. Try again later.", (await Setup()).GetProperty("problem").GetString());

            // It arrives, but Google does not hear that it arrived: tried again with the next question, before it gives the money back.
            (_google.Down, _google.NoAcknowledge) = (null, true);
            Assert.InRange(Days((await Pay(key, First)).Body), 29.9, 30.1);
            Assert.Empty(_google.Acknowledged);
            _google.NoAcknowledge = false;
            await Ask(key: key);
            Assert.Single(_google.Acknowledged);

            _google.Down = "Google did not answer. Try again later.";
            _both.Time.Later += TimeSpan.FromDays(3);
            Assert.InRange(Days((await Ask(key: key)).Body), 26.9, 27.1);
        }

        [Fact]
        public async Task A_payment_counts_only_for_its_own_shop_and_only_when_it_is_paid()
        {
            await SwitchOn();
            var key = Key((await Ask(trialLeft: 3)).Body);
            Assert.Equal("Google does not know this payment.", Message(await Pay(key, "a-token-that-somebody-made-up")));
            Assert.Equal("This is not a payment of Google Play.", Message(await Pay(key, "../../purchases")));
            Assert.Equal("This licence is not known. Contact support.", Message(await Pay("POS-X", First)));
            Assert.Equal(PhoneLicence.UsedElsewhere, Message(await Pay(key, First, Guid.NewGuid().ToString("N"))));
            _google.Paid[Second] = State(30) with { Product = "another_app" };
            Assert.Equal("This payment is for something else.", Message(await Pay(key, Second)));

            _google.Paid[First] = State(30, state: "PENDING");
            var waits = (await Pay(key, First)).Body;
            Assert.InRange(Days(waits), 2.9, 3.1);
            Assert.Equal("PENDING", Play(waits).GetProperty("state").GetString());
            Assert.Empty(Read(_cloud, db => db.PlayPayments.ToList()));
            _google.Paid[First] = State(-90, state: "EXPIRED", renews: false);
            Assert.Equal("This payment has ended.", Message(await Pay(key, First)));

            _google.Paid[First] = State(30);
            Assert.InRange(Days((await Pay(key, First)).Body), 32.9, 33.1);
            var other = Guid.NewGuid().ToString("N");
            var (_, second) = await Ask(phone: other, mobile: "9825099999");
            var refused = await Pay(Key(second), First, other);
            Assert.Equal((HttpStatusCode.Forbidden, "This payment belongs to another shop. Contact support."), (refused.Code, Message(refused)));
        }

        [Fact]
        public async Task The_test_button_says_what_is_wrong_in_the_play_console()
        {
            async Task<JsonElement> Test() => JsonDocument.Parse(await (await As(_cloud, "platform").PostAsync("/api/platform/play-billing/test", null)).Content.ReadAsStringAsync()).RootElement;
            Assert.Equal("Paste the key file first.", (await Test()).GetProperty("message").GetString());
            await SwitchOn();
            var good = await Test();
            Assert.Equal((true, 120m), (good.GetProperty("ok").GetBoolean(), good.GetProperty("plans")[0].GetProperty("price").GetDecimal()));
            _google.Known = new() { new("monthly", true, 120m), new("yearly", false, 1200m) };
            Assert.Contains("missing or not active: yearly", (await Test()).GetProperty("message").GetString());
            _google.Down = "Google does not let this service account in yet.";
            Assert.Equal("Google does not let this service account in yet.", (await Test()).GetProperty("message").GetString());
        }

        [Fact]
        public async Task The_prices_for_a_phone_that_pays_by_upi_are_typed_on_the_page_and_wrong_entries_are_refused()
        {
            Change(_cloud, db => db.SupportSettings.Add(new SupportSetting { Id = 1, CompanyName = "Vyom Solutions", ProductName = "AllInOne POS", UpiId = "vyom@bank", UpiName = "Vyom Solutions" }));
            Assert.Equal((120m, 1000m), ((await Setup()).GetProperty("monthPrice").GetDecimal(), (await Setup()).GetProperty("yearPrice").GetDecimal()));
            Assert.Equal(HttpStatusCode.OK, (await Save(Form(on: false, monthPrice: 125, yearPrice: 1200))).StatusCode);
            var body = (await Ask()).Body;
            Assert.Equal(new[] { 125m, 1200m }, body.GetProperty("offers").EnumerateArray().Select(o => o.GetProperty("amount").GetDecimal()));
            Assert.Contains("am=1200.00", body.GetProperty("offers")[1].GetProperty("link").GetString());
            var claimed = (await Post("/claim", new { key = Key(body), phone = _phone, plan = "monthly" })).Body;
            Assert.Equal(125m, claimed.GetProperty("waiting").GetProperty("amount").GetDecimal());

            foreach (var (form, field) in new[] { (Form(on: false, product: "Offline POS"), "product"), (Form(on: false, monthly: "a b"), "monthly"), (Form(on: false, yearly: "monthly"), "yearly"), (Form(on: false, monthPrice: 0), "monthprice") })
            {
                var answer = await Save(form);
                Assert.Equal(HttpStatusCode.BadRequest, answer.StatusCode);
                Assert.Contains($"\"{field}\"", await answer.Content.ReadAsStringAsync());
            }
            foreach (var role in new[] { "admin", "cashier" }) Assert.Equal(HttpStatusCode.Forbidden, (await As(_cloud, role).GetAsync("/api/platform/play-billing")).StatusCode);
        }

        private ShopLicenceDto Seen() => As(_cloud, "platform").GetFromJsonAsync<List<ShopLicenceDto>>("/api/platform/licences").Result!.First();
        private async Task<JsonElement> Setup() => JsonDocument.Parse(await As(_cloud, "platform").GetStringAsync("/api/platform/play-billing")).RootElement;

        // What really goes to Google, and how its answers are read.
        private sealed class Line : HttpMessageHandler
        {
            public List<(HttpMethod Method, string Url, string? Sign, string Body)> Asked { get; } = new();
            public Func<string, (HttpStatusCode, string)> Answer { get; set; } = _ => (HttpStatusCode.OK, "{}");
            protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
            {
                var url = request.RequestUri!.AbsoluteUri;
                Asked.Add((request.Method, url, request.Headers.Authorization?.ToString(), request.Content is null ? "" : await request.Content.ReadAsStringAsync(ct)));
                var (status, body) = url == GooglePlay.TokenAddress ? (HttpStatusCode.OK, "{\"access_token\":\"abc\",\"expires_in\":3599}") : Answer(url);
                return new HttpResponseMessage(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
            }
        }

        [Fact]
        public async Task Google_is_asked_with_a_signed_key_only_at_its_own_address()
        {
            var line = new Line { Answer = _ => (HttpStatusCode.OK, """
                {"subscriptionState":"SUBSCRIPTION_STATE_ACTIVE","acknowledgementState":"ACKNOWLEDGEMENT_STATE_PENDING","linkedPurchaseToken":"old",
                 "lineItems":[{"productId":"offline_pos","expiryTime":"2027-01-30T10:00:00.123Z","autoRenewingPlan":{"autoRenewEnabled":true},"offerDetails":{"basePlanId":"monthly"}}]}
                """) };
            var key = GooglePlay.ReadKey(KeyFile)!;
            var google = new GooglePlay(new HttpClient(line), new MemoryCache(new MemoryCacheOptions()), TimeProvider.System);
            var state = await google.Read(key, "in.vyompos.offline", First, CancellationToken.None);
            Assert.Equal(new PlayState("ACTIVE", "offline_pos", "monthly", new DateTime(2027, 1, 30, 10, 0, 0, 123, DateTimeKind.Utc), true, false, "old"), state);
            line.Answer = _ => (HttpStatusCode.OK, "");
            await google.Acknowledge(key, "in.vyompos.offline", "offline_pos", First, CancellationToken.None);

            Assert.Equal(new[] { GooglePlay.TokenAddress, GooglePlay.Api + "in.vyompos.offline/purchases/subscriptionsv2/tokens/" + First, GooglePlay.Api + "in.vyompos.offline/purchases/subscriptions/offline_pos/tokens/" + First + ":acknowledge" }, line.Asked.Select(a => a.Url));
            Assert.Equal(new[] { null, "Bearer abc", "Bearer abc" }, line.Asked.Select(a => a.Sign));
            var parts = Uri.UnescapeDataString(line.Asked[0].Body.Split("assertion=")[1]).Split('.');
            byte[] Bytes(string p) => Convert.FromBase64String(p.Replace('-', '+').Replace('_', '/').PadRight((p.Length + 3) / 4 * 4, '='));
            using var rsa = RSA.Create();
            rsa.ImportFromPem(key.PrivateKey);
            Assert.True(rsa.VerifyData(Encoding.ASCII.GetBytes(parts[0] + "." + parts[1]), Bytes(parts[2]), HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1));
            var claims = JsonDocument.Parse(Bytes(parts[1])).RootElement;
            Assert.Equal((key.Email, GooglePlay.TokenAddress, "https://www.googleapis.com/auth/androidpublisher"), (claims.GetProperty("iss").GetString(), claims.GetProperty("aud").GetString(), claims.GetProperty("scope").GetString()));
        }

        [Fact]
        public async Task The_plans_with_their_indian_price_and_a_no_of_google_in_plain_words()
        {
            var line = new Line { Answer = _ => (HttpStatusCode.OK, """
                {"basePlans":[{"basePlanId":"monthly","state":"ACTIVE","regionalConfigs":[{"regionCode":"US","price":{"units":"2"}},{"regionCode":"IN","price":{"currencyCode":"INR","units":"120","nanos":500000000}}]},{"basePlanId":"yearly","state":"DRAFT"}]}
                """) };
            var google = new GooglePlay(new HttpClient(line), new MemoryCache(new MemoryCacheOptions()), TimeProvider.System);
            var key = GooglePlay.ReadKey(KeyFile)!;
            Assert.Equal(new[] { new PlayPlan("monthly", true, 120.5m), new PlayPlan("yearly", false, null) }, await google.Plans(key, "in.vyompos.offline", "offline_pos", CancellationToken.None));

            async Task<PlayException> No(HttpStatusCode status, bool payment = true)
            {
                line.Answer = _ => (status, "{\"error\":{\"message\":\"no\"}}");
                return await Assert.ThrowsAsync<PlayException>(async () => { if (payment) await google.Read(key, "in.vyompos.offline", First, CancellationToken.None); else await google.Plans(key, "in.vyompos.offline", "offline_pos", CancellationToken.None); });
            }
            Assert.Contains("does not let this service account in", (await No(HttpStatusCode.Forbidden)).Message);
            Assert.True((await No(HttpStatusCode.Gone)).Gone);
            Assert.False((await No(HttpStatusCode.InternalServerError)).Gone);
            Assert.Contains("Check both names", (await No(HttpStatusCode.NotFound, payment: false)).Message);
            foreach (var bad in new[] { null, "", "[]", "{}", "{\"type\":\"service_account\",\"client_email\":\"a@b\",\"private_key\":\"no key\"}" }) Assert.Null(GooglePlay.ReadKey(bad));
        }
    }
}
