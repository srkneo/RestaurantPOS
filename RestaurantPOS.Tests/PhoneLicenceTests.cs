using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;
using static RestaurantPOS.Tests.CloudAndShopPc;

namespace RestaurantPOS.Tests
{
    // OFFA9 (owner, 28 Dec 2026): the licence of the offline Android app, on the server of the website.
    public class PhoneLicenceTests : IClassFixture<WebApplicationFactory<Program>>, IDisposable
    {
        private const string Origin = "https://appassets.androidplatform.net";
        private readonly CloudAndShopPc _both;
        private readonly WebApplicationFactory<Program> _cloud;
        private readonly string _phone = Guid.NewGuid().ToString("N");

        public PhoneLicenceTests(WebApplicationFactory<Program> factory)
        {
            _both = new CloudAndShopPc(factory);
            _cloud = _both.Cloud();
            Change(_cloud, db => db.SupportSettings.Add(new SupportSetting { Id = 1, CompanyName = "Vyom Solutions", ProductName = "AllInOne POS", UpiId = "vyom@bank", UpiName = "Vyom Solutions" }));
        }

        public void Dispose() => _both.Dispose();

        private DateTime Now => _both.Time.GetUtcNow().UtcDateTime;

        private async Task<(HttpStatusCode Code, JsonElement Body)> Post(string path, object body)
        {
            var response = await _cloud.CreateClient().PostAsJsonAsync("/api/offline-app/licence" + path, body);
            return (response.StatusCode, JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement);
        }

        private Task<(HttpStatusCode Code, JsonElement Body)> Ask(string? phone = null, string mobile = "98250 12345", string? key = null, DateTime? since = null, bool takeOver = false, string? machine = null, string? business = "Asha Tea") =>
            Post("", new { phone = phone ?? _phone, mobile, key, since, takeOver, machine, business, type = "tea-stall", version = "3.3.0" });

        private Task<(HttpStatusCode Code, JsonElement Body)> Pay(string key, string plan, string? phone = null) => Post("/claim", new { key, phone = phone ?? _phone, plan });
        private static string Key(JsonElement body) => body.GetProperty("key").GetString()!;
        private static string Message(JsonElement body) => body.GetProperty("message").GetString()!;
        private double Days(JsonElement body, string name = "paidUntil") => (body.GetProperty(name).GetDateTime() - Now).TotalDays;
        private ShopLicenceDto Seen() => As(_cloud, "platform").GetFromJsonAsync<List<ShopLicenceDto>>("/api/platform/licences").Result!.First();

        [Fact]
        public async Task The_trial_that_began_on_the_phone_is_registered_once_and_the_owner_hears_of_it()
        {
            var (code, body) = await Ask(since: Now.AddDays(-10));
            Assert.Equal(HttpStatusCode.OK, code);
            Assert.InRange(Days(body), 19.9, 20.1);
            Assert.Equal(("trial", JsonValueKind.Null, false), (body.GetProperty("plan").GetString(), body.GetProperty("checkBefore").ValueKind, body.GetProperty("rejected").GetBoolean()));
            var offers = body.GetProperty("offers").EnumerateArray().ToList();
            Assert.Equal(new[] { ("monthly", 100m), ("yearly", 1000m) }, offers.Select(o => (o.GetProperty("plan").GetString()!, o.GetProperty("amount").GetDecimal())));
            Assert.Contains("am=1000.00", offers[1].GetProperty("link").GetString());

            var (_, again) = await Ask(key: Key(body), since: Now);
            Assert.Equal((Key(body), 20), (Key(again), (int)Math.Round(Days(again))));
            Assert.StartsWith("📱 Offline phone app trial: Asha Tea (Tea", Assert.Single(_both.Telegram.Texts));
            var seen = Seen();
            Assert.Equal(("phone", "Asha Tea", "9825012345", "tea-stall", "3.3.0", "Trial"), (seen.Product, seen.Customer, seen.Phone, seen.Type, seen.LastVersion, seen.State));
        }

        [Theory]
        [InlineData("monthly", 100, 30)]
        [InlineData("yearly", 1000, 365)]
        public async Task A_payment_counts_at_once_after_the_days_that_are_left_and_a_rejected_one_is_taken_back(string plan, int amount, int days)
        {
            var key = Key((await Ask(since: Now.AddDays(-20))).Body);
            var (code, body) = await Pay(key, plan);
            Assert.Equal(HttpStatusCode.OK, code);
            Assert.InRange(Days(body), days + 9.9, days + 10.1);
            Assert.InRange(Days(body, "checkBefore"), 9.9, 10.1);
            Assert.Equal(amount, body.GetProperty("waiting").GetProperty("amount").GetDecimal());
            Assert.Contains($"says it paid ₹{amount} for {(plan == "yearly" ? "1 year" : "1 month")}", _both.Telegram.Texts.Last());
            Assert.Equal("Your last payment is still being checked.", Message((await Pay(key, plan)).Body));

            var seen = Seen();
            await As(_cloud, "platform").PostAsync($"/api/platform/licences/{seen.Id}/payments/{seen.Payment!.Id}/reject", null);
            var after = (await Ask(key: key)).Body;
            Assert.InRange(Days(after), 9.9, 10.1);
            Assert.True(after.GetProperty("rejected").GetBoolean());
            Assert.Equal("trial", after.GetProperty("plan").GetString());
        }

        [Fact]
        public async Task A_late_payment_starts_today_and_a_rejected_month_never_takes_days_that_were_added_by_hand()
        {
            var key = Key((await Ask(since: Now.AddDays(-50))).Body);
            Assert.InRange(Days((await Pay(key, "monthly")).Body), 29.9, 30.1);
            var seen = Seen();
            var added = await As(_cloud, "platform").PostAsJsonAsync($"/api/platform/licences/{seen.Id}/extend", new { days = 5, plan = "monthly" });
            Assert.Equal(HttpStatusCode.OK, added.StatusCode);
            await As(_cloud, "platform").PostAsync($"/api/platform/licences/{seen.Id}/payments/{seen.Payment!.Id}/reject", null);
            Assert.InRange(Days((await Ask(key: key)).Body), 4.9, 5.1);
        }

        [Fact]
        public async Task A_new_phone_gets_the_licence_by_its_key_or_the_mobile_number_and_the_old_phone_stops()
        {
            var key = Key((await Ask()).Body);
            await Pay(key, "yearly");
            var second = Guid.NewGuid().ToString("N");
            Assert.Equal((HttpStatusCode.Forbidden, PhoneLicence.UsedElsewhere), Refusal(await Ask(phone: second, key: key)));
            Assert.Equal(HttpStatusCode.OK, (await Ask(phone: second, key: key, takeOver: true)).Code);
            Assert.Equal((HttpStatusCode.Forbidden, PhoneLicence.UsedElsewhere), Refusal(await Ask(key: key)));
            Assert.Equal((HttpStatusCode.Forbidden, PhoneLicence.UsedElsewhere), Refusal(await Pay(key, "monthly")));

            // The phone is lost without a backup: the shop starts again with the same mobile number and keeps its year.
            var third = (await Ask(phone: Guid.NewGuid().ToString("N"), mobile: "+91 9825012345")).Body;
            Assert.Equal(key, Key(third));
            Assert.InRange(Days(third), 394, 396);
        }

        [Fact]
        public async Task One_trial_for_a_phone_and_nothing_for_wrong_entries()
        {
            var machine = new string('a', 32);
            Assert.Equal(HttpStatusCode.OK, (await Ask(machine: machine)).Code);
            Assert.Equal((HttpStatusCode.Forbidden, "This phone already had a free trial with another mobile number. Contact support."), Refusal(await Ask(phone: Guid.NewGuid().ToString("N"), mobile: "9825099999", machine: machine)));
            Assert.Equal((HttpStatusCode.BadRequest, "Enter a 10-digit mobile number."), Refusal(await Ask(mobile: "12345")));
            Assert.Equal((HttpStatusCode.BadRequest, "Enter the name of your business."), Refusal(await Ask(business: " ")));
            Assert.Equal((HttpStatusCode.BadRequest, "Update the app and try again."), Refusal(await Ask(phone: "x")));
            Assert.Equal((HttpStatusCode.NotFound, "This licence is not known. Contact support."), Refusal(await Ask(key: "POS-X")));
            var key = Seen().Key;
            Assert.Equal((HttpStatusCode.BadRequest, "Choose a month or a year."), Refusal(await Pay(key, "weekly")));
            Change(_cloud, db => db.SupportSettings.Single().UpiId = null);
            Assert.Equal((HttpStatusCode.BadRequest, "Online payment is not set up yet."), Refusal(await Pay(key, "monthly")));
        }

        [Fact]
        public async Task A_stopped_licence_and_a_shop_pc_are_kept_apart_from_it()
        {
            var key = Key((await Ask()).Body);
            var shop = _both.ShopPc(new Line(_cloud), "restaurant");
            var refused = await As(shop, "admin").PostAsJsonAsync("/api/licence/activate", new { key });
            Assert.False(refused.IsSuccessStatusCode);
            Assert.Contains("belongs to the phone app", await refused.Content.ReadAsStringAsync());
            // The same mobile number may still try the shop PC version.
            var trial = await As(shop, "admin").PostAsJsonAsync("/api/licence/start-trial", new { phone = "9825012345" });
            Assert.Equal(HttpStatusCode.OK, trial.StatusCode);
            Change(_cloud, db => db.ShopLicences.Single(l => l.Product == "phone").Revoked = true);
            Assert.Equal((HttpStatusCode.Forbidden, PhoneLicence.Stopped), Refusal(await Ask(key: key)));
        }

        // OFFA20f: the page Send feedback of the app, with the licence as the proof, and whom to call.
        [Fact]
        public async Task The_app_sends_feedback_and_hears_the_answer_and_whom_to_call()
        {
            var (_, body) = await Ask();
            var client = _cloud.CreateClient();
            client.DefaultRequestHeaders.Add("Origin", Origin);
            var id = Guid.NewGuid().ToString("N");
            var item = new { clientId = id, kind = "idea", text = "Please add a dark bill", page = "/account/feedback", business = "Asha Tea", userName = "Asha", role = "admin", phone = "9825012345", version = "3.3.0", device = "Android", language = "gu", createdAt = Now };
            async Task<HttpResponseMessage> Send(string phone, object[] items, string[] open) => await client.PostAsJsonAsync("/api/licence/feedback", new { key = Key(body), deviceId = phone, items, open });

            var sent = await Send(_phone, new object[] { item }, Array.Empty<string>());
            Assert.Equal((HttpStatusCode.OK, Origin), (sent.StatusCode, sent.Headers.GetValues("Access-Control-Allow-Origin").Single()));
            Assert.Contains("(phone app)", _both.Telegram.Texts.Last());
            Change(_cloud, db => { var row = db.SoftwareFeedbacks.Single(f => f.ClientId == id); Assert.Equal("phone", row.Edition); (row.Status, row.Answer) = ("done", "It is there now."); });
            var lines = JsonDocument.Parse(await (await Send(_phone, Array.Empty<object>(), new[] { id })).Content.ReadAsStringAsync()).RootElement.GetProperty("lines");
            Assert.Equal(("done", "It is there now."), (lines[0].GetProperty("status").GetString(), lines[0].GetProperty("answer").GetString()));
            Assert.Equal(HttpStatusCode.Forbidden, (await Send(Guid.NewGuid().ToString("N"), new object[] { item }, Array.Empty<string>())).StatusCode);

            Change(_cloud, db => db.SupportSettings.Single().WhatsApp = "9876500000");
            var support = JsonDocument.Parse(await client.GetStringAsync("/api/offline-app/support")).RootElement;
            Assert.Equal(("Vyom Solutions", "9876500000"), (support.GetProperty("companyName").GetString(), support.GetProperty("whatsApp").GetString()));
        }

        [Fact]
        public async Task Only_the_pages_of_the_app_may_ask_from_another_address()
        {
            async Task<string?> Allowed(string origin)
            {
                var ask = new HttpRequestMessage(HttpMethod.Options, "/api/offline-app/licence");
                ask.Headers.Add("Origin", origin);
                ask.Headers.Add("Access-Control-Request-Method", "POST");
                ask.Headers.Add("Access-Control-Request-Headers", "content-type");
                var answer = await _cloud.CreateClient().SendAsync(ask);
                return answer.Headers.TryGetValues("Access-Control-Allow-Origin", out var v) ? v.Single() : null;
            }
            Assert.Equal(Origin, await Allowed(Origin));
            Assert.Null(await Allowed("https://example.com"));
        }

        private static (HttpStatusCode, string) Refusal((HttpStatusCode Code, JsonElement Body) answer) => (answer.Code, Message(answer.Body));
    }
}
