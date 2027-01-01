using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using POSSystem.Billing;
using POSSystem.Data;
using POSSystem.Models;
using Xunit;
using static RestaurantPOS.Tests.CloudAndShopPc;

namespace RestaurantPOS.Tests
{
    // OFFA20c (owner, 29 Dec 2026): a bill of the offline Android app that its guest opens, and the stars for it.
    public class PhoneBillsTests : IClassFixture<WebApplicationFactory<Program>>, IDisposable
    {
        private readonly CloudAndShopPc _both;
        private readonly WebApplicationFactory<Program> _cloud;
        private readonly string _phone = Guid.NewGuid().ToString("N");
        private readonly string _token = "p" + Guid.NewGuid().ToString("N");

        public PhoneBillsTests(WebApplicationFactory<Program> factory)
        {
            _both = new CloudAndShopPc(factory);
            _cloud = _both.Cloud().WithWebHostBuilder(b => b.UseSetting("RateLimits:LoginPerMinute", "1000").UseSetting("RateLimits:QrPerMinute", "1000"));
            Change(_cloud, db => db.ShopLicences.AddRange(
                new ShopLicence { Key = "PHONE-1", Customer = "Asha Tea", Product = "phone", Plan = "trial", DeviceId = _phone, PaidUntil = Now.AddDays(5), CreatedAt = Now },
                new ShopLicence { Key = "PHONE-2", Customer = "Other", Product = "phone", Plan = "trial", DeviceId = _phone, PaidUntil = Now.AddDays(5), CreatedAt = Now },
                new ShopLicence { Key = "PC-1", Customer = "Shop PC", Plan = "yearly", DeviceId = _phone, PaidUntil = Now.AddDays(5), CreatedAt = Now }));
        }

        public void Dispose() => _both.Dispose();

        private DateTime Now => _both.Time.GetUtcNow().UtcDateTime;
        private HttpClient Guest => _cloud.CreateClient();

        // As the engine of the app writes a bill (src/phone/bills.js).
        private static JsonObject Bill(string status = "Paid", string name = "Masala Tea") => JsonNode.Parse($$"""
            {"id":7,"orderId":9,"invoiceNumber":"INV/26-27/000007","title":"Tax Invoice","taxNote":null,"issuedAt":"2026-12-31T04:00:00.000Z","businessDate":"2026-12-31","taxMode":"Regular","pricesIncludeTax":true,
             "status":"{{status}}","orderLabel":"Takeaway","tokenNumber":7,"customerName":"Riya","customerPhone":"9825011111","itemsTotal":40,"discount":0,"taxableValue":38.1,"cgst":0.95,"sgst":0.95,"roundOff":0,"total":40,
             "voidReason":"my reason","voidedAt":null,"printCount":0,"version":2,"store":{"restaurantName":"Asha Tea","outletName":"Main","address":null,"phone":"9825012345","gstin":null,"fssai":null,"footer":null,"header":null},
             "lines":[{"itemName":"{{name}}","quantity":2,"unitPrice":20,"taxRate":5,"amount":40,"discount":0,"taxableValue":38.1,"cgst":0.95,"sgst":0.95,"options":null,"chargeKind":null,"complimentary":false,"offerDiscount":0}],
             "taxSummary":[{"taxRate":5,"taxableValue":38.1,"cgst":0.95,"sgst":0.95}],"amountPaid":40,"amountDue":0,"paidAt":"2026-12-31T04:01:00.000Z",
             "payments":[{"id":3,"method":"Cash","amount":40,"tendered":50,"change":10,"reference":null,"receivedAt":"2026-12-31T04:01:00.000Z"}],"shareToken":"x","deliveryAddress":"12 Station Road"}
            """)!.AsObject();

        private async Task<HttpStatusCode> Send(JsonNode? bill, string key = "PHONE-1", string? phone = null, string? token = null, bool feedback = true, int paper = 58) =>
            (await Guest.PostAsJsonAsync(PhoneBills.Address, new { phone = phone ?? _phone, key, token = token ?? _token, bill, paperWidth = paper, printLanguage = "gu", feedback })).StatusCode;

        private async Task<(HttpStatusCode Code, JsonElement Body)> Get(string url)
        {
            var response = await Guest.GetAsync(url);
            var text = await response.Content.ReadAsStringAsync();
            return (response.StatusCode, text.StartsWith('{') ? JsonDocument.Parse(text).RootElement : default);
        }

        private async Task<List<PhoneRatingDto>> Ratings(DateTime? after = null) =>
            (await (await Guest.PostAsJsonAsync(PhoneBills.Address + "/ratings", new { phone = _phone, key = "phone-1", after })).Content.ReadFromJsonAsync<List<PhoneRatingDto>>())!;

        [Fact]
        public async Task A_guest_opens_the_bill_without_signing_in_and_sees_no_phone_number_or_address()
        {
            Assert.Equal(HttpStatusCode.NoContent, await Send(Bill()));
            var (code, body) = await Get("/api/public/bill/" + _token);
            Assert.Equal(HttpStatusCode.OK, code);
            var bill = body.GetProperty("bill");
            Assert.Equal(("INV/26-27/000007", 40m, "Masala Tea", "Asha Tea"), (bill.GetProperty("invoiceNumber").GetString(), bill.GetProperty("total").GetDecimal(),
                bill.GetProperty("lines")[0].GetProperty("itemName").GetString(), bill.GetProperty("store").GetProperty("restaurantName").GetString()));
            Assert.All(new[] { "customerPhone", "deliveryAddress", "shareToken", "voidReason" }, name => Assert.Equal(JsonValueKind.Null, bill.GetProperty(name).ValueKind));
            Assert.Equal((58, "gu", _token), (body.GetProperty("paperWidth").GetInt32(), body.GetProperty("printLanguage").GetString(), body.GetProperty("feedbackToken").GetString()));
            // A page of ours never asks for money for a shop that we do not know.
            Assert.Equal(JsonValueKind.Null, body.GetProperty("upiQrUrl").ValueKind);
            Assert.Equal(HttpStatusCode.NotFound, (await Get($"/api/public/bill/{_token}/upi-qr.svg")).Code);
            Assert.Equal(HttpStatusCode.OK, (await Get($"/api/public/bill/{_token}/feedback-qr.svg?origin=https://vyompos.in")).Code);

            // Changed on the phone: the same link shows the new bill.
            Assert.Equal(HttpStatusCode.NoContent, await Send(Bill("Void", "Coffee"), paper: 80));
            (_, body) = await Get("/api/public/bill/" + _token);
            Assert.Equal(("Coffee", 80, JsonValueKind.Null), (body.GetProperty("bill").GetProperty("lines")[0].GetProperty("itemName").GetString(), body.GetProperty("paperWidth").GetInt32(), body.GetProperty("feedbackToken").ValueKind));
            Assert.Equal(HttpStatusCode.NotFound, (await Get("/api/feedback/" + _token)).Code);
        }

        [Fact]
        public async Task The_stars_of_a_guest_go_to_the_phone_once()
        {
            await Send(Bill());
            var (code, form) = await Get("/api/feedback/" + _token);
            Assert.Equal((HttpStatusCode.OK, "Asha Tea", "INV/26-27/000007", false), (code, form.GetProperty("restaurantName").GetString(), form.GetProperty("invoiceNumber").GetString(), form.GetProperty("alreadyGiven").GetBoolean()));
            async Task<HttpStatusCode> Give(int rating, string? comment = null) => (await Guest.PostAsJsonAsync("/api/feedback/" + _token, new { rating, comment })).StatusCode;
            Assert.Equal(HttpStatusCode.BadRequest, await Give(6));
            Assert.Equal(HttpStatusCode.BadRequest, await Give(4, new string('x', 501)));
            Assert.Empty(await Ratings());
            Assert.Equal(HttpStatusCode.OK, await Give(4, " Good tea "));
            Assert.Equal(HttpStatusCode.Conflict, await Give(1));
            // The bill is sent again later: the stars stay.
            await Send(Bill());
            var rating = Assert.Single(await Ratings());
            Assert.Equal((_token, 4, "Good tea"), (rating.Token, rating.Rating, rating.Comment));
            Assert.Empty(await Ratings(rating.RatedAt.AddSeconds(1)));
            Assert.True((await Get("/api/feedback/" + _token)).Body.GetProperty("alreadyGiven").GetBoolean());
        }

        [Fact]
        public async Task Only_a_phone_with_a_licence_may_send_and_only_its_own_bills()
        {
            Assert.Equal(HttpStatusCode.Forbidden, await Send(Bill(), key: "NONE"));
            Assert.Equal(HttpStatusCode.Forbidden, await Send(Bill(), key: "PC-1"));
            Assert.Equal(HttpStatusCode.Forbidden, await Send(Bill(), phone: new string('b', 32)));
            Assert.Equal(HttpStatusCode.BadRequest, await Send(Bill(), token: "p123"));
            Assert.Equal(HttpStatusCode.BadRequest, await Send(null));
            var empty = Bill();
            empty["lines"] = new JsonArray();
            Assert.Equal(HttpStatusCode.BadRequest, await Send(empty));
            Assert.Equal(HttpStatusCode.BadRequest, await Send(Bill(name: new string('x', PhoneBills.MostLetters))));
            Assert.Equal(HttpStatusCode.NotFound, (await Get("/api/public/bill/" + _token)).Code);

            Assert.Equal(HttpStatusCode.NoContent, await Send(Bill()));
            Assert.Equal(HttpStatusCode.BadRequest, await Send(Bill(), key: "PHONE-2"));
            Assert.Equal(HttpStatusCode.Forbidden, (await Guest.PostAsJsonAsync(PhoneBills.Address + "/ratings", new { phone = _phone, key = "NONE" })).StatusCode);
            Change(_cloud, db => db.ShopLicences.Single(l => l.Key == "PHONE-1").Revoked = true);
            Assert.Equal(HttpStatusCode.NotFound, (await Get("/api/public/bill/" + _token)).Code);
            Assert.Equal(HttpStatusCode.Forbidden, await Send(Bill()));
        }

        [Fact]
        public async Task Without_feedback_there_are_no_stars_and_old_bills_are_deleted()
        {
            var old = "p" + new string('c', 32);
            Change(_cloud, db => db.PhoneBills.Add(new PhoneBill { LicenceId = db.ShopLicences.First(l => l.Key == "PHONE-1").Id, Token = old, Body = Bill().ToJsonString(), CreatedAt = Now.AddDays(-PhoneBills.KeepDays - 1) }));
            Assert.Equal(HttpStatusCode.OK, (await Get("/api/public/bill/" + old)).Code);
            Assert.Equal(HttpStatusCode.NoContent, await Send(Bill(), feedback: false));
            Assert.Equal(HttpStatusCode.NotFound, (await Get("/api/public/bill/" + old)).Code);
            Assert.Equal(JsonValueKind.Null, (await Get("/api/public/bill/" + _token)).Body.GetProperty("feedbackToken").ValueKind);
            Assert.Equal(HttpStatusCode.NotFound, (await Guest.PostAsJsonAsync("/api/feedback/" + _token, new { rating = 5 })).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await Get($"/api/public/bill/{_token}/feedback-qr.svg?origin=https://vyompos.in")).Code);
        }
    }
}
