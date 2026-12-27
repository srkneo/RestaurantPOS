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
using Microsoft.Extensions.DependencyInjection;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;
using static RestaurantPOS.Tests.CloudAndShopPc;

namespace RestaurantPOS.Tests
{
    // SELF1 (owner, 25 Dec 2026): a shop PC starts its free trial, pays for a year and is checked once a month, without anybody's help.
    public class LicenceSelfServiceTests : IClassFixture<WebApplicationFactory<Program>>, IDisposable
    {
        private readonly CloudAndShopPc _both;
        private readonly WebApplicationFactory<Program> _cloud;
        private readonly Line _line;

        public LicenceSelfServiceTests(WebApplicationFactory<Program> factory)
        {
            _both = new CloudAndShopPc(factory);
            _cloud = _both.Cloud();
            _line = new Line(_cloud);
            Change(_cloud, db => db.SupportSettings.Add(new SupportSetting { Id = 1, CompanyName = "Vyom Solutions", ProductName = "AllInOne POS", UpiId = "vyom@bank", UpiName = "Vyom Solutions" }));
        }

        public void Dispose() => _both.Dispose();

        private WebApplicationFactory<Program> Shop(string name = "Maruti Mart", string type = "grocery")
        {
            var shop = _both.ShopPc(_line, type == "grocery" ? "grocery" : "restaurant");
            Change(shop, db => { var t = db.Tenants.Single(x => x.Id == 1); (t.Name, t.OutletType) = (name, type); });
            return shop;
        }

        private static async Task<(HttpStatusCode Code, JsonElement Body)> Do(HttpClient client, string method, string path, object? body = null)
        {
            var response = await client.SendAsync(new HttpRequestMessage(new HttpMethod(method), path) { Content = body is null ? null : JsonContent.Create(body) });
            var text = await response.Content.ReadAsStringAsync();
            return (response.StatusCode, text.StartsWith('{') || text.StartsWith('[') ? JsonDocument.Parse(text).RootElement : default);
        }

        private static string Message(JsonElement body) => body.GetProperty("message").GetString()!;
        private static double Days(JsonElement body, string name, DateTimeOffset now) => (body.GetProperty(name).GetDateTime() - now.UtcDateTime).TotalDays;

        private static async Task<JsonElement> Trial(WebApplicationFactory<Program> shop, string phone = "98250 12345")
        {
            var (code, body) = await Do(As(shop, "admin"), "POST", "/api/licence/start-trial", new { phone });
            Assert.True(code == HttpStatusCode.OK, body.ToString());
            return body;
        }

        private async Task<JsonElement> Refresh(WebApplicationFactory<Program> shop)
        {
            await Do(As(shop, "admin"), "POST", "/api/licence/refresh");
            return (await Do(As(shop, "admin"), "GET", "/api/licence/status")).Body;
        }

        private ShopLicenceDto Seen() => As(_cloud, "platform").GetFromJsonAsync<List<ShopLicenceDto>>("/api/platform/licences").Result!.First();

        // Is billing open on this PC? A locked PC answers 402 to every change.
        private static async Task<bool> Sells(WebApplicationFactory<Program> shop) =>
            (await As(shop, "cashier").PostAsJsonAsync("/api/shifts/open", new { openingCash = 100 })).StatusCode != HttpStatusCode.PaymentRequired;

        [Fact]
        public async Task A_new_shop_starts_its_trial_with_a_mobile_number_and_sells_at_once()
        {
            var shop = Shop();
            Assert.False(await Sells(shop));
            var status = await Trial(shop);
            Assert.Equal(("Active", "trial", "Maruti Mart", false), (status.GetProperty("state").GetString(), status.GetProperty("plan").GetString(), status.GetProperty("customer").GetString(), status.GetProperty("locked").GetBoolean()));
            Assert.InRange(Days(status, "paidUntil", _both.Time.GetUtcNow()), 29.9, 30.1);
            Assert.True(await Sells(shop));

            var seen = Seen();
            Assert.Equal(("Maruti Mart", "98250 12345", "grocery", true, "Trial", "3.2.8"), (seen.Customer, seen.Phone, seen.Type, seen.SelfStarted, seen.State, seen.LastVersion));
            Assert.Equal("test@pos.local", seen.Email);
            Assert.Contains("Shop PC trial: Maruti Mart (Grocery", Assert.Single(_both.Telegram.Texts));

            // A second press: there is a key already.
            var (code, body) = await Do(As(shop, "admin"), "POST", "/api/licence/start-trial", new { phone = "98250 12345" });
            Assert.Equal((HttpStatusCode.BadRequest, "This PC has a licence key already."), (code, Message(body)));
        }

        [Fact]
        public async Task A_lost_answer_and_a_cut_line_make_no_second_trial()
        {
            var shop = Shop();
            _line.Cut = true;
            var (code, body) = await Do(As(shop, "admin"), "POST", "/api/licence/start-trial", new { phone = "9825012345" });
            Assert.Equal((HttpStatusCode.BadRequest, LicenceDesk.NoInternet), (code, Message(body)));
            (_line.Cut, _line.LoseAnswer) = (false, true);
            Assert.Equal(HttpStatusCode.BadRequest, (await Do(As(shop, "admin"), "POST", "/api/licence/start-trial", new { phone = "9825012345" })).Code);
            _line.LoseAnswer = false;
            await Trial(shop);
            Assert.Equal(1, Read(_cloud, db => db.ShopLicences.Count()));
            Assert.Single(_both.Telegram.Texts);
        }

        [Fact]
        public async Task One_trial_for_a_mobile_number_and_for_a_pc()
        {
            await Trial(Shop());
            // The same number in another way of writing, on another PC.
            var (code, body) = await Do(As(Shop("Second shop"), "admin"), "POST", "/api/licence/start-trial", new { phone = "+91 98250-12345" });
            Assert.Equal(HttpStatusCode.BadRequest, code);
            Assert.Contains("already had a free trial on another PC", Message(body));

            // Each PC sends a number of its own.
            Assert.NotNull(Read(_cloud, db => db.ShopLicences.Single().Machine));

            object Ask(string device, string phone, string machine) => new { deviceId = device, machine, business = "Kirana", phone, type = "grocery" };
            var client = _cloud.CreateClient();
            var first = await Do(client, "POST", "/api/licence/trial", Ask("pc-a", "9000000001", "machine-1"));
            Assert.Equal(HttpStatusCode.OK, first.Code);
            var otherNumber = await Do(client, "POST", "/api/licence/trial", Ask("pc-b", "9000000002", "machine-1"));
            Assert.Equal(HttpStatusCode.Forbidden, otherNumber.Code);
            Assert.Contains("This PC already had a free trial", Message(otherNumber.Body));
            // Installed again on the same PC by the same shop: its own licence comes back with its old end date.
            var before = Read(_cloud, db => db.ShopLicences.Single(l => l.Machine == "machine-1").PaidUntil);
            var again = await Do(client, "POST", "/api/licence/trial", Ask("pc-c", "90000 00001", "machine-1"));
            Assert.Equal(first.Body.GetProperty("key").GetString(), again.Body.GetProperty("key").GetString());
            Assert.Equal((before, "pc-c"), Read(_cloud, db => db.ShopLicences.Where(l => l.Machine == "machine-1").Select(l => new { l.PaidUntil, l.DeviceId }).AsEnumerable().Select(l => (l.PaidUntil, l.DeviceId!)).Single()));
        }

        [Theory]
        [InlineData("12345")]
        [InlineData("1234567890")]
        [InlineData("")]
        [InlineData(null)]
        public async Task A_wrong_mobile_number_starts_nothing(string? phone)
        {
            var (code, body) = await Do(As(Shop(), "admin"), "POST", "/api/licence/start-trial", new { phone });
            Assert.Equal((HttpStatusCode.BadRequest, "Enter a 10-digit mobile number."), (code, Message(body)));
            Assert.Equal(0, Read(_cloud, db => db.ShopLicences.Count()));
        }

        [Fact]
        public async Task The_owner_pays_early_and_loses_no_day_of_the_trial()
        {
            var shop = Shop();
            await Trial(shop);
            var (code, offer) = await Do(As(shop, "admin"), "GET", "/api/licence/buy");
            Assert.Equal(HttpStatusCode.OK, code);
            Assert.Equal((5000m, "full", true, "Vyom Solutions"), (offer.GetProperty("amount").GetDecimal(), offer.GetProperty("tier").GetString(), offer.GetProperty("upiReady").GetBoolean(), offer.GetProperty("payee").GetString()));
            Assert.Contains("vyom@bank", offer.GetProperty("link").GetString());
            Assert.Contains("5000", offer.GetProperty("link").GetString());
            Assert.StartsWith("<svg", offer.GetProperty("qr").GetString());
            var id = Seen().Id;
            Assert.Equal($"PC{id} yearly", offer.GetProperty("note").GetString());

            var (paid, status) = await Do(As(shop, "admin"), "POST", "/api/licence/paid");
            Assert.Equal(HttpStatusCode.OK, paid);
            Assert.Equal("yearly", status.GetProperty("plan").GetString());
            Assert.InRange(Days(status, "paidUntil", _both.Time.GetUtcNow()), 394.9, 395.1);
            // Until the money is seen the PC has only a short lease.
            Assert.InRange(Days(status, "leaseUntil", _both.Time.GetUtcNow()), 9.9, 10.1);
            Assert.Contains($"Maruti Mart (shop PC #{id}, 98250 12345) says it paid ₹5000 for 1 year", _both.Telegram.Texts.Last());
            Assert.Equal(("claimed", 5000m), (Seen().Payment!.Status, Seen().Payment!.Amount));

            // A second press while it is checked.
            var twice = await Do(As(shop, "admin"), "POST", "/api/licence/paid");
            Assert.Equal((HttpStatusCode.BadRequest, "Your last payment is still being checked."), (twice.Code, Message(twice.Body)));
            Assert.Equal(5000m, (await Do(As(shop, "admin"), "GET", "/api/licence/buy")).Body.GetProperty("waiting").GetProperty("amount").GetDecimal());

            Assert.Equal(HttpStatusCode.OK, (await Do(As(_cloud, "platform"), "POST", $"/api/platform/licences/{id}/payments/{Seen().Payment!.Id}/confirm")).Code);
            var after = await Refresh(shop);
            Assert.InRange(Days(after, "leaseUntil", _both.Time.GetUtcNow()), 44.9, 45.1);
            Assert.Equal("Active", after.GetProperty("state").GetString());
        }

        [Fact]
        public async Task The_price_follows_the_kind_of_business_on_the_shop_pc()
        {
            var shop = Shop("Anand Bakery", "bakery");
            await Trial(shop);
            Assert.Equal(3000m, (await Do(As(shop, "admin"), "GET", "/api/licence/buy")).Body.GetProperty("amount").GetDecimal());
            Change(shop, db => db.Tenants.Single(t => t.Id == 1).OutletType = "restaurant");
            Assert.Equal(5000m, (await Do(As(shop, "admin"), "GET", "/api/licence/buy")).Body.GetProperty("amount").GetDecimal());
            Assert.Equal("restaurant", Seen().Type);
        }

        [Fact]
        public async Task A_rejected_payment_goes_back_to_the_trial_and_stops_a_pc_whose_trial_is_over()
        {
            var shop = Shop();
            await Trial(shop);
            var trialEnd = Seen().PaidUntil;
            await Do(As(shop, "admin"), "POST", "/api/licence/paid");
            var seen = Seen();
            var reject = $"/api/platform/licences/{seen.Id}/payments/{seen.Payment!.Id}/reject";
            Assert.Equal(HttpStatusCode.Forbidden, (await Do(As(_cloud, "admin"), "POST", reject)).Code);
            Assert.Equal(HttpStatusCode.OK, (await Do(As(_cloud, "platform"), "POST", reject)).Code);
            Assert.Equal(("Trial", trialEnd, "rejected"), (Seen().State, Seen().PaidUntil, Seen().Payment!.Status));
            Assert.Equal("This payment is decided already.", Message((await Do(As(_cloud, "platform"), "POST", reject)).Body));
            Assert.Equal("trial", (await Refresh(shop)).GetProperty("plan").GetString());
            Assert.True(await Sells(shop));

            // The trial is over, the owner says it paid, and again no money came: the PC stops at its next check.
            _both.Time.Later = TimeSpan.FromDays(31);
            await Refresh(shop);
            Assert.False(await Sells(shop));
            Assert.Equal(HttpStatusCode.OK, (await Do(As(shop, "admin"), "POST", "/api/licence/paid")).Code);
            Assert.True(await Sells(shop));
            Assert.Equal(HttpStatusCode.OK, (await Do(As(_cloud, "platform"), "POST", $"/api/platform/licences/{seen.Id}/payments/{Seen().Payment!.Id}/reject")).Code);
            var status = await Refresh(shop);
            Assert.Equal("PaidUntilExpired", status.GetProperty("state").GetString());
            Assert.False(await Sells(shop));
            // And it can still pay.
            Assert.Equal(HttpStatusCode.OK, (await Do(As(shop, "admin"), "GET", "/api/licence/buy")).Code);
        }

        [Fact]
        public async Task Days_added_by_hand_stay_when_a_payment_is_rejected()
        {
            var shop = Shop();
            await Trial(shop);
            await Do(As(shop, "admin"), "POST", "/api/licence/paid");
            var seen = Seen();
            await Do(As(_cloud, "platform"), "POST", $"/api/platform/licences/{seen.Id}/extend", new { days = 10 });
            await Do(As(_cloud, "platform"), "POST", $"/api/platform/licences/{seen.Id}/payments/{seen.Payment!.Id}/reject");
            Assert.InRange((Seen().PaidUntil - _both.Time.GetUtcNow().UtcDateTime).TotalDays, 39.9, 40.1);
        }

        [Fact]
        public async Task A_paid_pc_without_internet_warns_after_a_month_and_stops_after_45_days()
        {
            var shop = Shop();
            await Trial(shop);
            await Do(As(shop, "admin"), "POST", "/api/licence/paid");
            _both.Time.Later = TimeSpan.FromDays(8);
            // Nobody rejected it within 7 days: it counts, and the lease is the long one.
            await Refresh(shop);
            _line.Cut = true;

            async Task<(string State, bool Sells, string Message)> After(int days)
            {
                _both.Time.Later = TimeSpan.FromDays(8 + days);
                var status = await Refresh(shop);
                return (status.GetProperty("state").GetString()!, await Sells(shop), Message(status));
            }
            Assert.Equal(("Active", true), ((await After(29)).State, (await After(29)).Sells));
            var warned = await After(31);
            Assert.Equal(("ExpiringSoon", true), (warned.State, warned.Sells));
            Assert.Contains("checked once a month", warned.Message);
            Assert.True((await After(44)).Sells);
            Assert.Equal(("LeaseExpired", false), ((await After(46)).State, (await After(46)).Sells));

            // Internet for a moment is enough.
            _line.Cut = false;
            Assert.Equal(("Active", true), ((await After(47)).State, (await After(47)).Sells));
        }

        [Fact]
        public async Task The_first_set_up_starts_the_trial_by_itself_and_goes_on_without_internet()
        {
            Task<(HttpStatusCode Code, JsonElement Body)> SetUp(WebApplicationFactory<Program> shop, string phone) => Do(shop.CreateClient(), "POST", "/api/setup",
                new { restaurantName = "Shree Kirana", outletType = "grocery", ownerName = "Asha", ownerEmail = "asha@example.com", ownerPassword = "Shop#12345", ownerPhone = phone });
            WebApplicationFactory<Program> New() { var s = _both.ShopPc(_line, "grocery"); Change(s, db => db.Users.RemoveRange(db.Users)); return s; }

            var shop = New();
            var wrong = await SetUp(shop, "123");
            Assert.Equal(HttpStatusCode.BadRequest, wrong.Code);
            Assert.True(wrong.Body.ToString().Contains("10-digit"), wrong.Body.ToString());
            var done = await SetUp(shop, "9825012345");
            Assert.True(done.Code == HttpStatusCode.OK, done.Body.ToString());
            Assert.True(done.Body.GetProperty("trial").GetBoolean());
            Assert.Equal(("Shree Kirana", "Asha", "asha@example.com"), (Seen().Customer, Seen().OwnerName, Seen().Email));
            Assert.True(await Sells(shop));

            _line.Cut = true;
            var alone = New();
            Assert.False((await SetUp(alone, "9825099999")).Body.GetProperty("trial").GetBoolean());
            _line.Cut = false;
            await Trial(alone, "9825099999");
            Assert.True(await Sells(alone));
        }

        [Fact]
        public async Task Only_the_owner_of_a_shop_pc_and_only_with_its_own_key()
        {
            var shop = Shop();
            await Trial(shop);
            foreach (var role in new[] { "manager", "cashier" })
            {
                Assert.Equal(HttpStatusCode.Forbidden, (await Do(As(shop, role), "GET", "/api/licence/buy")).Code);
                Assert.Equal(HttpStatusCode.Forbidden, (await Do(As(shop, role), "POST", "/api/licence/paid")).Code);
                Assert.Equal(HttpStatusCode.Forbidden, (await Do(As(shop, role), "POST", "/api/licence/start-trial", new { phone = "9825012345" })).Code);
            }
            // The website itself is no shop PC, and a shop PC is no licence server.
            Assert.Equal(HttpStatusCode.NotFound, (await Do(As(_cloud, "admin"), "GET", "/api/licence/buy")).Code);
            Assert.Equal(HttpStatusCode.NotFound, (await Do(shop.CreateClient(), "POST", "/api/licence/trial", new { deviceId = "x", business = "y", phone = "9825012345" })).Code);

            var key = Seen().Key;
            var client = _cloud.CreateClient();
            Assert.Equal(HttpStatusCode.NotFound, (await Do(client, "POST", "/api/licence/claim", new { key = "POS-NO", deviceId = "x" })).Code);
            Assert.Equal(HttpStatusCode.Forbidden, (await Do(client, "POST", "/api/licence/claim", new { key, deviceId = "other-pc" })).Code);
            await Do(As(_cloud, "platform"), "POST", $"/api/platform/licences/{Seen().Id}/revoke");
            var stopped = await Do(As(shop, "admin"), "POST", "/api/licence/paid");
            Assert.Equal(HttpStatusCode.BadRequest, stopped.Code);
            Assert.Contains("stopped", Message(stopped.Body));
            Assert.Equal(0, Read(_cloud, db => db.ShopLicencePayments.Count()));
        }

        [Fact]
        public async Task Without_a_upi_id_nobody_can_say_it_paid()
        {
            Change(_cloud, db => db.SupportSettings.Single().UpiId = null);
            var shop = Shop();
            await Trial(shop);
            var offer = (await Do(As(shop, "admin"), "GET", "/api/licence/buy")).Body;
            Assert.False(offer.GetProperty("upiReady").GetBoolean());
            Assert.Equal(5000m, offer.GetProperty("amount").GetDecimal());
            Assert.Equal("Online payment is not set up yet.", Message((await Do(As(shop, "admin"), "POST", "/api/licence/paid")).Body));
        }

        [Fact]
        public void The_daily_reminder_names_shop_pcs_too()
        {
            var today = new DateOnly(2026, 12, 25);
            ShopLicence L(string name, int days) => new() { Customer = name, Plan = "trial", Phone = "9825012345", PaidUntil = today.AddDays(days).ToDateTime(new TimeOnly(5, 0)) };
            var text = SubscriptionReminders.Compose(SubscriptionReminders.ShopPcs([L("Soon", 2), L("Later", 9), L("Over", -1), L("Long over", -5)]), today)!;
            Assert.Contains("Soon (shop PC) (9825012345): trial ends 27 Dec 2026 (2 days)", text);
            Assert.Contains("Over (shop PC) (9825012345): Stopped today", text);
            Assert.DoesNotContain("Later", text);
            Assert.DoesNotContain("Long over", text);
        }
    }
}
