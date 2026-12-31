using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using POSSystem.Billing;
using POSSystem.Data;
using POSSystem.Models;
using QRCoder;

namespace POSSystem.Platform
{
    // SELF1 (owner, 25 Dec 2026), cloud side: a shop installs the shop PC version, tries it for 30 days and pays for a year, all
    // without a visit and without a key that somebody has to send. Payment works as on the website (SubscriptionPayments): "I have
    // paid" counts at once, the platform owner gets a Telegram message and rejects it when no money came.
    public record ShopTrialRequest(string? DeviceId, string? Machine, string? Business, string? OwnerName, string? Phone, string? Email, string? Type, string? Version);
    public record ShopTrialResponse(string Key);
    public record ShopPayRequest(string? Key, string? DeviceId, string? Type);
    public record ShopPayDto(decimal Amount, string Tier, DateTime PaidUntil, bool UpiReady, string? Link, string? Note, string? Payee, string? Qr, PendingClaimDto? Waiting);

    public static class LicenceSelfService
    {
        public const int TrialsPerDay = 50;
        // While the platform owner can still reject a payment, a PC gets only a short lease; after that a month and 15 days.
        public const int PendingLeaseDays = 10;
        public const int MonthLeaseDays = 45;

        public static string Note(int licenceId) => $"PC{licenceId} yearly";

        // A payment that nobody rejected within 7 days counts, as on the website.
        public static bool Waits(ShopLicencePayment? p, DateTime now) => p is { Status: SubscriptionPayments.Claimed } && p.ClaimedAt >= now.AddDays(-SubscriptionPayments.ClaimCheckDays);

        public static Task<ShopLicencePayment?> Newest(AppDbContext db, int licenceId, CancellationToken ct) =>
            db.ShopLicencePayments.Where(p => p.LicenceId == licenceId).OrderByDescending(p => p.Id).FirstOrDefaultAsync(ct);

        public static async Task<int> AutoConfirm(AppDbContext db, DateTime now, CancellationToken ct)
        {
            var old = await db.ShopLicencePayments.Where(p => p.Status == SubscriptionPayments.Claimed && p.ClaimedAt < now.AddDays(-SubscriptionPayments.ClaimCheckDays)).ToListAsync(ct);
            foreach (var p in old) (p.Status, p.DecidedAt) = (SubscriptionPayments.Confirmed, now);
            if (old.Count > 0) await db.SaveChangesAsync(ct);
            return old.Count;
        }

        // One free trial for a mobile number and for a PC. The same shop that installs again on the same PC gets its own licence back.
        public static async Task<(ShopLicence Licence, bool New)> StartTrial(AppDbContext db, ShopTrialRequest request, DateTime now, Func<string> newKey, CancellationToken ct)
        {
            string? Text(string? value, int max) => (value ?? "").Trim() is { Length: > 0 } s ? s.Length <= max ? s : s[..max] : null;
            var device = Text(request.DeviceId, 64) ?? throw new ArgumentException("The device id is missing.");
            var business = Text(request.Business, 200) ?? throw new ArgumentException("Enter the business name first (Admin → Store).");
            var phone = Text(request.Phone, 20) ?? "";
            if (!SubscriptionEndpoints.IsMobile(phone)) throw new ArgumentException("Enter a 10-digit mobile number.");
            var machine = Text(request.Machine, 64);
            var digits = SubscriptionEndpoints.MobileDigits(phone);

            // The answer to an earlier try was lost on the way: the same key again.
            var mine = await db.ShopLicences.Where(l => l.DeviceId == device).OrderByDescending(l => l.Id).FirstOrDefaultAsync(ct);
            if (mine is not null) return (mine, false);
            var before = (await db.ShopLicences.Where(l => l.SelfStarted && l.Product == null).ToListAsync(ct))
                .Where(l => SubscriptionEndpoints.MobileDigits(l.Phone) == digits || (machine is not null && l.Machine == machine)).OrderByDescending(l => l.Id).ToList();
            if (before.FirstOrDefault(l => machine is not null && l.Machine == machine && SubscriptionEndpoints.MobileDigits(l.Phone) == digits) is { } same)
            {
                same.DeviceId = device;
                await db.SaveChangesAsync(ct);
                return (same, false);
            }
            if (before.Count > 0)
                throw new LicenceRefusedException(SubscriptionEndpoints.MobileDigits(before[0].Phone) == digits
                    ? "This mobile number already had a free trial on another PC. Enter its licence key, or call support."
                    : "This PC already had a free trial. Enter its licence key, or call support.");
            if (await db.ShopLicences.CountAsync(l => l.SelfStarted && l.Product == null && l.CreatedAt > now.AddDays(-1), ct) >= TrialsPerDay)
                throw new LicenceRefusedException("No more free trials today. Try again tomorrow, or call support.");

            var licence = new ShopLicence
            {
                Key = newKey(), Customer = business, Plan = "trial", PaidUntil = now.AddDays(LicenceIssuer.TrialDays), CreatedAt = now, DeviceId = device, Machine = machine,
                LastSeenAt = now, LastVersion = Text(request.Version, 40), Phone = phone, OwnerName = Text(request.OwnerName, 200), Email = Text(request.Email, 200),
                Type = OutletTypes.Find(request.Type)?.Key, SelfStarted = true
            };
            db.ShopLicences.Add(licence);
            await db.SaveChangesAsync(ct);
            return (licence, true);
        }

        public static string TrialText(ShopLicence l) =>
            $"🆕 Shop PC trial: {l.Customer} ({OutletTypes.Find(l.Type)?.Name ?? "type not known"}) – {string.Join(", ", new[] { l.OwnerName, l.Email, l.Phone }.Where(x => !string.IsNullOrEmpty(x)))}. " +
            $"Trial until {Day(l.PaidUntil)}.";

        public static string ClaimText(ShopLicence l, decimal amount) =>
            $"💰 {l.Customer} (shop PC #{l.Id}{(l.Phone is null ? "" : ", " + l.Phone)}) says it paid ₹{amount.ToString("0.##", CultureInfo.InvariantCulture)} for 1 year. " +
            $"Paid until {Day(l.PaidUntil)} now. Check your bank for \"PC{l.Id}\". Not received? /platform/licences → {l.Customer} → Reject.";

        private static string Day(DateTime utc) => utc.AddMinutes(330).ToString("d MMM yyyy", CultureInfo.InvariantCulture);

        private static async Task<ShopLicence> Mine(AppDbContext db, ShopPayRequest request, CancellationToken ct)
        {
            var key = (request.Key ?? "").Trim().ToUpperInvariant();
            var licence = await db.ShopLicences.FirstOrDefaultAsync(x => x.Key == key, ct) ?? throw new KeyNotFoundException("This licence key is not known.");
            if (licence.DeviceId is null || licence.DeviceId != (request.DeviceId ?? "").Trim()) throw new LicenceRefusedException("This licence key belongs to another PC.");
            if (licence.Product != null) throw new LicenceRefusedException(LicenceIssuer.PhoneKey);
            if (licence.Revoked) throw new LicenceRefusedException("This licence has been stopped. Contact support.");
            // The kind of business decides the price, and the owner may have changed it on the shop PC.
            if (OutletTypes.Find(request.Type) is { } type) licence.Type = type.Key;
            return licence;
        }

        public static async Task<ShopPayDto> Offer(AppDbContext db, IConfiguration config, ShopPayRequest request, DateTime now, CancellationToken ct)
        {
            var licence = await Mine(db, request, ct);
            await db.SaveChangesAsync(ct);
            var settings = await db.SupportSettings.AsNoTracking().FirstOrDefaultAsync(x => x.Id == 1, ct);
            var newest = await Newest(db, licence.Id, ct);
            var tier = SubscriptionPricing.TierOfType(licence.Type);
            var amount = SubscriptionPricing.Price(config, tier, "yearly");
            var pending = Waits(newest, now) ? new PendingClaimDto("yearly", newest!.Amount, newest.ClaimedAt) : null;
            if (string.IsNullOrWhiteSpace(settings?.UpiId)) return new ShopPayDto(amount, tier, licence.PaidUntil, false, null, null, null, null, pending);
            var payee = !string.IsNullOrWhiteSpace(settings.UpiName) ? settings.UpiName! : !string.IsNullOrWhiteSpace(settings.CompanyName) ? settings.CompanyName : SupportService.Default.CompanyName;
            var note = Note(licence.Id);
            var link = BillService.BuildUpiLink(settings.UpiId!, payee, amount, note);
            using var generator = new QRCodeGenerator();
            using var data = generator.CreateQrCode(link, QRCodeGenerator.ECCLevel.M);
            return new ShopPayDto(amount, tier, licence.PaidUntil, true, link, note, payee, new SvgQRCode(data).GetGraphic(6), pending);
        }

        // "I have paid": the year starts after the time that is already there, so paying early loses no day.
        public static async Task<(ShopLicence Licence, decimal Amount)> Claim(AppDbContext db, IConfiguration config, ShopPayRequest request, DateTime now, CancellationToken ct)
        {
            var licence = await Mine(db, request, ct);
            var settings = await db.SupportSettings.AsNoTracking().FirstOrDefaultAsync(x => x.Id == 1, ct);
            if (string.IsNullOrWhiteSpace(settings?.UpiId)) throw new ArgumentException("Online payment is not set up yet.");
            if (Waits(await Newest(db, licence.Id, ct), now)) throw new ArgumentException("Your last payment is still being checked.");
            var amount = SubscriptionPricing.Price(config, SubscriptionPricing.TierOfType(licence.Type), "yearly");
            var paidTo = (licence.PaidUntil > now ? licence.PaidUntil : now).AddDays(LicenceIssuer.YearDays);
            db.ShopLicencePayments.Add(new ShopLicencePayment
            { LicenceId = licence.Id, Amount = amount, Status = SubscriptionPayments.Claimed, ClaimedAt = now, PaidTo = paidTo, PreviousPaidUntil = licence.PaidUntil, PreviousPlan = licence.Plan });
            (licence.PaidUntil, licence.Plan) = (paidTo, "yearly");
            await db.SaveChangesAsync(ct);
            return (licence, amount);
        }

        public static async Task Decide(AppDbContext db, int licenceId, int paymentId, bool came, DateTime now, CancellationToken ct)
        {
            var licence = await db.ShopLicences.FirstOrDefaultAsync(l => l.Id == licenceId, ct);
            var payment = await db.ShopLicencePayments.FirstOrDefaultAsync(p => p.Id == paymentId && p.LicenceId == licenceId, ct);
            if (licence is null || payment is null) throw new KeyNotFoundException("Payment not found.");
            if (payment.Status != SubscriptionPayments.Claimed) throw new ArgumentException("This payment is decided already.");
            if (!came)
            {
                if ((await Newest(db, licenceId, ct))!.Id != paymentId) throw new ArgumentException("Reject the newer payment first.");
                // Days that were added by hand since then stay.
                var (until, untouched) = (licence.PaidUntil, licence.PaidUntil == payment.PaidTo);
                licence.PaidUntil = licence.PaidUntil == payment.PaidTo ? payment.PreviousPaidUntil : licence.PaidUntil.AddDays(-LicenceIssuer.YearDays);
                if (licence.Product != null && !untouched) licence.PaidUntil = until - PhoneLicence.Bought(payment);
                licence.Plan = payment.PreviousPlan;
            }
            (payment.Status, payment.DecidedAt) = (came ? SubscriptionPayments.Confirmed : SubscriptionPayments.Rejected, now);
            await db.SaveChangesAsync(ct);
        }

        public static WebApplication MapLicenceSelfServiceEndpoints(this WebApplication app)
        {
            // Open to shop PCs (no sign-in). A trial needs only a mobile number; the others need the key and the PC it is bound to.
            var open = app.MapGroup("/api/licence").AllowAnonymous().RequireRateLimiting(RateLimits.Login).WithTags("Licence");

            open.MapPost("/trial", (ShopTrialRequest request, AppDbContext db, IConfiguration config, LicenceIssuer issuer, IOtpSender telegram, TimeProvider time, CancellationToken ct) =>
                Run(config, async () =>
                {
                    var (licence, isNew) = await StartTrial(db, request, time.GetUtcNow().UtcDateTime, issuer.MakeKey, ct);
                    if (isNew) await Tell(telegram, TrialText(licence), ct);
                    return Results.Ok(new ShopTrialResponse(licence.Key));
                }))
                .WithName("StartShopTrial").WithSummary("A new shop PC starts its 30-day free trial with a mobile number and gets its key");

            open.MapPost("/pay", (ShopPayRequest request, AppDbContext db, IConfiguration config, TimeProvider time, CancellationToken ct) =>
                Run(config, async () => Results.Ok(await Offer(db, config, request, time.GetUtcNow().UtcDateTime, ct))))
                .WithName("GetShopLicencePrice").WithSummary("What a year costs for this shop PC, with the UPI link and its QR code");

            open.MapPost("/claim", (ShopPayRequest request, AppDbContext db, IConfiguration config, IOtpSender telegram, TimeProvider time, CancellationToken ct) =>
                Run(config, async () =>
                {
                    var (licence, amount) = await Claim(db, config, request, time.GetUtcNow().UtcDateTime, ct);
                    await Tell(telegram, ClaimText(licence, amount), ct);
                    return Results.Ok(new { amount, paidUntil = licence.PaidUntil });
                }))
                .WithName("ClaimShopLicencePayment").WithSummary("A shop PC says it paid by UPI: the year counts at once");

            var platform = app.MapGroup("/api/platform/licences/{id:int}/payments/{paymentId:int}").RequireAuthorization(p => p.RequireRole(AuthSetup.PlatformRole)).WithTags("Platform");
            platform.MapPost("/confirm", (int id, int paymentId, AppDbContext db, LicenceIssuer issuer, TimeProvider time, CancellationToken ct) => Decided(id, paymentId, true, db, issuer, time, ct))
                .WithName("ConfirmShopLicencePayment").WithSummary("The money of a shop PC came");
            platform.MapPost("/reject", (int id, int paymentId, AppDbContext db, LicenceIssuer issuer, TimeProvider time, CancellationToken ct) => Decided(id, paymentId, false, db, issuer, time, ct))
                .WithName("RejectShopLicencePayment").WithSummary("No money came: the licence goes back to its old end date");
            return app;
        }

        private static Task<IResult> Decided(int id, int paymentId, bool came, AppDbContext db, LicenceIssuer issuer, TimeProvider time, CancellationToken ct) =>
            LicenceServerEndpoints.Run(async () =>
            {
                await Decide(db, id, paymentId, came, time.GetUtcNow().UtcDateTime, ct);
                return Results.Ok((await issuer.List(ct)).First(l => l.Id == id));
            });

        internal static Task<IResult> Run(IConfiguration config, Func<Task<IResult>> action) =>
            string.IsNullOrWhiteSpace(config["Licence:PrivateKey"]) ? Task.FromResult(Results.NotFound(new { message = "The licence server is not switched on here." })) : LicenceServerEndpoints.Run(action);

        internal static async Task Tell(IOtpSender telegram, string text, CancellationToken ct)
        {
            try { await telegram.SendAsync(text, ct); }
            catch (Exception e) when (e is not OperationCanceledException) { /* saved, only the message is missing */ }
        }
    }
}
