using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using POSSystem.Billing;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Platform
{
    // Phone: a number the app made for itself; Machine: a fingerprint of the Android phone; Since: when the shop started on the phone.
    public record PhoneLicenceRequest(string? Phone, string? Machine, string? Key, string? Mobile, string? Business, string? Type, string? Version, DateTime? Since, bool TakeOver = false);
    public record PhoneClaimRequest(string? Key, string? Phone, string? Plan);
    public record PhoneOfferDto(string Plan, decimal Amount, string? Link);
    public record PhoneLicenceDto(string Key, string Plan, DateTime PaidUntil, DateTime? CheckBefore, PendingClaimDto? Waiting, bool Rejected, List<PhoneOfferDto> Offers, DateTime Now)
    {
        // OFFA9b: only for an app from the Play Store.
        public PhonePlayDto? Play { get; init; }
    }

    public partial record ShopLicenceDto
    {
        // OFFA9: phone = the offline Android app, empty = a shop PC.
        public string? Product { get; init; }
        // OFFA9b: paid with Google Play: "renews", or "ends" when the shop stopped it there. Empty: not paid that way, or it is over.
        public string? Play { get; init; }
    }

    // OFFA9 (owner, 28 Dec 2026): the offline Android app. 30 days free, then Rs 120 a month (Rs 100 until 31 Dec 2026) or Rs 1,000 a year. The trial starts on the phone itself,
    // also without internet; whenever it has internet, at most once a day, it asks here. Only the name, kind and mobile number of the shop come along,
    // never a bill or a guest. A payment counts at once and the platform owner confirms or rejects it, as for a shop PC (LicenceSelfService).
    public static class PhoneLicence
    {
        // OFFA20c: the licence of an offline app that asks for something more than its own licence. Null: not known, for another phone, or stopped.
        public static async Task<int?> IdOf(AppDbContext db, string? key, string? phone, CancellationToken ct)
        {
            var code = (key ?? "").Trim().ToUpperInvariant();
            return !OfflineApp.IsPhone(phone) || code.Length == 0 ? null
                : await db.ShopLicences.AsNoTracking().Where(l => l.Key == code && l.Product == "phone" && l.DeviceId == phone && !l.Revoked).Select(l => (int?)l.Id).FirstOrDefaultAsync(ct);
        }

        public static Task<bool> Runs(AppDbContext db, int id) => db.ShopLicences.AnyAsync(l => l.Id == id && !l.Revoked);

        public const string Product = "phone";
        public const string Address = "/api/offline-app/licence";
        public const string Monthly = "monthly";
        public const string Yearly = "yearly";
        public const int MonthDays = 30;
        public const int TrialsPerDay = 200;
        public const string UsedElsewhere = "This licence is now used on another phone.";
        public const string Stopped = "This licence has been stopped. Contact support.";
        private static readonly Regex Number = new("^[0-9a-f]{32}$", RegexOptions.Compiled);

        // OFFA9b: the price that the platform owner typed, else the one of the server's settings, else this one.
        public static async Task<decimal> Price(AppDbContext db, IConfiguration config, string plan, CancellationToken ct) =>
            await db.PlaySetups.AsNoTracking().Where(x => x.Id == 1).Select(x => plan == Yearly ? x.YearPrice : x.MonthPrice).FirstOrDefaultAsync(ct) ?? Price(config, plan);

        public static decimal Price(IConfiguration config, string plan) =>
            decimal.TryParse(config[plan == Yearly ? "OfflineApp:YearlyPrice" : "OfflineApp:MonthlyPrice"], NumberStyles.Number, CultureInfo.InvariantCulture, out var v) && v >= 0
                ? v : plan == Yearly ? 1000m : 120m;

        // A month or a year: the days that a payment added.
        public static TimeSpan Bought(ShopLicencePayment p) => p.PaidTo - (p.PreviousPaidUntil > p.ClaimedAt ? p.PreviousPaidUntil : p.ClaimedAt);

        private static string? Text(string? value, int max) => (value ?? "").Trim() is { Length: > 0 } s ? s.Length <= max ? s : s[..max] : null;

        private static string PhoneOf(string? phone) => Number.IsMatch(phone ?? "") ? phone! : throw new ArgumentException("Update the app and try again.");

        // The licence of the key; without a key (a new installation) the one of the mobile number: a lost phone keeps what was paid.
        public static async Task<(ShopLicence Licence, bool New)> Check(AppDbContext db, PhoneLicenceRequest request, DateTime now, Func<string> newKey, CancellationToken ct)
        {
            var phone = PhoneOf(request.Phone);
            var machine = Number.IsMatch(request.Machine ?? "") ? request.Machine : null;
            var business = Text(request.Business, 200) ?? throw new ArgumentException("Enter the name of your business.");
            var mobile = Text(request.Mobile, 20) ?? "";
            if (!SubscriptionEndpoints.IsMobile(mobile)) throw new ArgumentException("Enter a 10-digit mobile number.");
            var digits = SubscriptionEndpoints.MobileDigits(mobile);
            var all = db.ShopLicences.Where(l => l.Product == Product);

            ShopLicence? licence;
            var key = Text(request.Key, 40)?.ToUpperInvariant();
            if (key != null)
            {
                licence = await all.FirstOrDefaultAsync(l => l.Key == key, ct) ?? throw new KeyNotFoundException("This licence is not known. Contact support.");
                if (licence.DeviceId != null && licence.DeviceId != phone && !request.TakeOver) throw new LicenceRefusedException(UsedElsewhere);
            }
            else
            {
                licence = (await all.Where(l => l.Phone != null && l.Phone.Contains(digits.Substring(digits.Length - 4))).ToListAsync(ct))
                    .Where(l => SubscriptionEndpoints.MobileDigits(l.Phone) == digits).OrderByDescending(l => l.Id).FirstOrDefault();
            }
            if (licence?.Revoked == true) throw new LicenceRefusedException(Stopped);

            var isNew = licence is null;
            if (licence is null)
            {
                if (machine != null && await all.AnyAsync(l => l.Machine == machine, ct))
                    throw new LicenceRefusedException("This phone already had a free trial with another mobile number. Contact support.");
                if (await all.CountAsync(l => l.CreatedAt > now.AddDays(-1), ct) >= TrialsPerDay)
                    throw new LicenceRefusedException("No more free trials today. Try again tomorrow.");
                var start = request.Since is { } since && since.ToUniversalTime() < now ? since.ToUniversalTime() : now;
                licence = new ShopLicence { Key = newKey(), Product = Product, Plan = "trial", PaidUntil = start.AddDays(LicenceIssuer.TrialDays), CreatedAt = now, SelfStarted = true };
                db.ShopLicences.Add(licence);
            }
            (licence.DeviceId, licence.Machine, licence.Phone, licence.Customer) = (phone, machine ?? licence.Machine, digits, business);
            (licence.Type, licence.LastSeenAt, licence.LastVersion) = (OutletTypes.Find(request.Type)?.Key ?? licence.Type, now, Text(request.Version, 40));
            await db.SaveChangesAsync(ct);
            return (licence, isNew);
        }

        public static async Task<PhoneLicenceDto> Describe(AppDbContext db, IConfiguration config, ShopLicence licence, DateTime now, CancellationToken ct)
        {
            var newest = await LicenceSelfService.Newest(db, licence.Id, ct);
            var waits = LicenceSelfService.Waits(newest, now);
            var settings = await db.SupportSettings.AsNoTracking().FirstOrDefaultAsync(x => x.Id == 1, ct);
            var payee = Text(settings?.UpiName, 200) ?? Text(settings?.CompanyName, 200) ?? SupportService.Default.CompanyName;
            var offers = new List<PhoneOfferDto>();
            foreach (var plan in new[] { Monthly, Yearly })
            {
                var price = await Price(db, config, plan, ct);
                offers.Add(new PhoneOfferDto(plan, price, string.IsNullOrWhiteSpace(settings?.UpiId) ? null : BillService.BuildUpiLink(settings.UpiId!, payee, price, $"PH{licence.Id} {plan}")));
            }
            return new PhoneLicenceDto(licence.Key, licence.Plan, licence.PaidUntil, waits ? newest!.ClaimedAt.AddDays(LicenceSelfService.PendingLeaseDays) : null,
                waits ? new PendingClaimDto(licence.Plan, newest!.Amount, newest.ClaimedAt) : null, newest?.Status == SubscriptionPayments.Rejected, offers, now);
        }

        // The licence of a payment: the key and the phone it is bound to.
        public static async Task<ShopLicence> Mine(AppDbContext db, string? key, string? phone, CancellationToken ct)
        {
            var number = PhoneOf(phone);
            var code = Text(key, 40)?.ToUpperInvariant();
            var licence = await db.ShopLicences.FirstOrDefaultAsync(l => l.Key == code && l.Product == Product, ct) ?? throw new KeyNotFoundException("This licence is not known. Contact support.");
            if (licence.Revoked) throw new LicenceRefusedException(Stopped);
            return licence.DeviceId == number ? licence : throw new LicenceRefusedException(UsedElsewhere);
        }

        // "I have paid": the time starts after what is already there, so paying early loses no day.
        public static async Task<(ShopLicence Licence, decimal Amount)> Claim(AppDbContext db, IConfiguration config, PhoneClaimRequest request, DateTime now, CancellationToken ct)
        {
            var plan = request.Plan is Monthly or Yearly ? request.Plan : throw new ArgumentException("Choose a month or a year.");
            var licence = await Mine(db, request.Key, request.Phone, ct);
            var settings = await db.SupportSettings.AsNoTracking().FirstOrDefaultAsync(x => x.Id == 1, ct);
            if (string.IsNullOrWhiteSpace(settings?.UpiId)) throw new ArgumentException("Online payment is not set up yet.");
            if (LicenceSelfService.Waits(await LicenceSelfService.Newest(db, licence.Id, ct), now)) throw new ArgumentException("Your last payment is still being checked.");
            var amount = await Price(db, config, plan, ct);
            var paidTo = (licence.PaidUntil > now ? licence.PaidUntil : now).AddDays(plan == Yearly ? LicenceIssuer.YearDays : MonthDays);
            db.ShopLicencePayments.Add(new ShopLicencePayment
            { LicenceId = licence.Id, Amount = amount, Status = SubscriptionPayments.Claimed, ClaimedAt = now, PaidTo = paidTo, PreviousPaidUntil = licence.PaidUntil, PreviousPlan = licence.Plan });
            (licence.PaidUntil, licence.Plan) = (paidTo, plan);
            await db.SaveChangesAsync(ct);
            return (licence, amount);
        }

        private static string Day(DateTime utc) => utc.AddMinutes(330).ToString("d MMM yyyy", CultureInfo.InvariantCulture);

        public static string TrialText(ShopLicence l) => $"📱 Offline phone app trial: {l.Customer} ({OutletTypes.Find(l.Type)?.Name ?? "type not known"}) – {l.Phone}. Trial until {Day(l.PaidUntil)}.";

        public static string ClaimText(ShopLicence l, decimal amount) =>
            $"💰 {l.Customer} (phone app #{l.Id}, {l.Phone}) says it paid ₹{amount.ToString("0.##", CultureInfo.InvariantCulture)} for {(l.Plan == Yearly ? "1 year" : "1 month")}. " +
            $"Paid until {Day(l.PaidUntil)} now. Check your bank for \"PH{l.Id}\". Not received? /platform/licences → {l.Customer} → Reject.";

        public static WebApplication MapPhoneLicenceEndpoints(this WebApplication app)
        {
            // Open to the app (nobody signs in there); a payment needs the key and the phone it is bound to.
            var open = app.MapGroup(Address).AllowAnonymous().RequireCors(OfflineApp.Cors).RequireRateLimiting(RateLimits.Login).WithTags("Offline app");

            open.MapPost("/", (PhoneLicenceRequest request, AppDbContext db, IConfiguration config, LicenceIssuer issuer, IOtpSender telegram, PlayBilling play, TimeProvider time, CancellationToken ct) =>
                LicenceSelfService.Run(config, async () =>
                {
                    var now = time.GetUtcNow().UtcDateTime;
                    var (licence, isNew) = await Check(db, request, now, issuer.MakeKey, ct);
                    if (isNew) await LicenceSelfService.Tell(telegram, TrialText(licence), ct);
                    else await play.Refresh(licence, ct);
                    return Results.Ok(await play.Describe(licence, ct));
                }))
                .WithName("CheckPhoneLicence").WithSummary("The offline Android app asks how long it is paid; the first time it registers its free trial");

            open.MapPost("/claim", (PhoneClaimRequest request, AppDbContext db, IConfiguration config, IOtpSender telegram, PlayBilling play, TimeProvider time, CancellationToken ct) =>
                LicenceSelfService.Run(config, async () =>
                {
                    var now = time.GetUtcNow().UtcDateTime;
                    var (licence, amount) = await Claim(db, config, request, now, ct);
                    await LicenceSelfService.Tell(telegram, ClaimText(licence, amount), ct);
                    return Results.Ok(await play.Describe(licence, ct));
                }))
                .WithName("ClaimPhoneLicencePayment").WithSummary("The offline Android app says it paid a month or a year by UPI: it counts at once");

            open.MapPost("/play", (PhonePlayRequest request, IConfiguration config, IOtpSender telegram, PlayBilling play, CancellationToken ct) =>
                LicenceSelfService.Run(config, async () =>
                {
                    try
                    {
                        var (licence, payment, isNew) = await play.Take(request, ct);
                        if (isNew) await LicenceSelfService.Tell(telegram, PlayBilling.PaidText(licence, payment!), ct);
                        return Results.Ok(await play.Describe(licence, ct, payment is null));
                    }
                    catch (PlayException)
                    {
                        return Results.Json(new { message = "Google does not answer right now. Your payment is safe; the app tries again." }, statusCode: 503);
                    }
                }))
                .WithName("TakePlayPayment").WithSummary("The offline Android app was paid in the Play Store: Google is asked how long it runs");
            return app;
        }
    }
}
