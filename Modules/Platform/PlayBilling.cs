using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Platform
{
    public record PhonePlayRequest(string? Key, string? Phone, string? Token);
    // What the app needs for the Play Store. On: it may offer the two plans. State: of the payment that runs now, or null.
    public record PhonePlayDto(bool On, string Package, string Product, string Monthly, string Yearly, string? State, string? Plan, DateTime? Until, bool Renews);

    public record PlaySetupDto(bool On, string Package, string Product, string Monthly, string Yearly, string? Account, decimal MonthPrice, decimal YearPrice, string? Problem, DateTime? ProblemAt, int Paying);
    // Key: the whole JSON file of the service account, only when it is new.
    public record PlaySetupRequest(bool On, string? Package, string? Product, string? Monthly, string? Yearly, string? Key, decimal? MonthPrice, decimal? YearPrice);
    public record PlayTestDto(bool Ok, string Message, List<PlayPlan> Plans);

    // OFFA9b (owner, 31 Dec 2026): an offline app from the Play Store is paid through Google Play, a month or a year that renews by itself. All that depends on
    // the Play Console is typed at /platform/licences; nothing is in the code. Google tells how long a subscription runs, and the licence follows it.
    public class PlayBilling
    {
        public const string Pending = "PENDING";
        // Somebody whose card failed can still pay for 60 days; after that nobody asks Google again.
        public const int ForgetDays = 60;
        private const string Purpose = "google-play-key";
        private static readonly Regex TokenText = new("^[0-9A-Za-z._-]{20,2000}$", RegexOptions.CultureInvariant);
        private static readonly Regex PackageText = new("^[a-zA-Z][a-zA-Z0-9_]*(\\.[a-zA-Z][a-zA-Z0-9_]*)+$", RegexOptions.CultureInvariant);
        private static readonly Regex ProductText = new("^[a-z0-9][a-z0-9_.]{0,39}$", RegexOptions.CultureInvariant);
        private static readonly Regex PlanText = new("^[a-z0-9][a-z0-9-]{0,62}$", RegexOptions.CultureInvariant);

        private readonly AppDbContext _db;
        private readonly IPlayStore _store;
        private readonly IDataProtectionProvider _protection;
        private readonly IConfiguration _config;
        private readonly TimeProvider _time;

        public PlayBilling(AppDbContext db, IPlayStore store, IDataProtectionProvider protection, IConfiguration config, TimeProvider time) =>
            (_db, _store, _protection, _config, _time) = (db, store, protection, config, time);

        private DateTime Now => _time.GetUtcNow().UtcDateTime;

        public static string Hash(string token) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token))).ToLowerInvariant();

        private async Task<PlaySetup> Setup(CancellationToken ct) => await _db.PlaySetups.FirstOrDefaultAsync(x => x.Id == 1, ct) ?? new PlaySetup { Id = 1 };

        private PlayKey? KeyOf(PlaySetup setup)
        {
            if (setup.SecretKey is null || setup.Account is null) return null;
            try { return new PlayKey(setup.Account, _protection.CreateProtector(Purpose).Unprotect(setup.SecretKey)); }
            catch (CryptographicException) { return null; }
        }

        public async Task<PlaySetupDto> Look(CancellationToken ct)
        {
            var (s, now) = (await Setup(ct), Now);
            var paying = await _db.PlayPayments.CountAsync(p => !p.Closed && p.Expires > now, ct);
            return new PlaySetupDto(s.On, s.Package, s.Product, s.Monthly, s.Yearly, KeyOf(s)?.Email, await PhoneLicence.Price(_db, _config, PhoneLicence.Monthly, ct), await PhoneLicence.Price(_db, _config, PhoneLicence.Yearly, ct),
                s.Problem, s.ProblemAt, paying);
        }

        public async Task<(PlaySetupDto? Saved, Dictionary<string, string[]> Errors)> Save(PlaySetupRequest request, CancellationToken ct)
        {
            var errors = new Dictionary<string, string[]>();
            string Good(string field, string? value, Regex rule, string message)
            {
                var text = (value ?? "").Trim();
                if (!rule.IsMatch(text) || text.Length > 150) errors[field] = new[] { message };
                return text;
            }
            var setup = await Setup(ct);
            var package = Good("package", request.Package, PackageText, "Copy the package name from the Play Console, like in.vyompos.offline.");
            var product = Good("product", request.Product, ProductText, "Copy the product ID of the subscription from the Play Console.");
            var monthly = Good("monthly", request.Monthly, PlanText, "Copy the ID of the monthly base plan from the Play Console.");
            var yearly = Good("yearly", request.Yearly, PlanText, "Copy the ID of the yearly base plan from the Play Console.");
            if (monthly == yearly && !errors.ContainsKey("yearly")) errors["yearly"] = new[] { "The two base plans need different IDs." };
            if (request.MonthPrice is <= 0 or > 100_000) errors["monthprice"] = new[] { "Enter a price from 1 to 1,00,000." };
            if (request.YearPrice is <= 0 or > 100_000) errors["yearprice"] = new[] { "Enter a price from 1 to 1,00,000." };
            PlayKey? key = null;
            if (!string.IsNullOrWhiteSpace(request.Key))
            {
                key = request.Key.Length > 20_000 ? null : GooglePlay.ReadKey(request.Key);
                if (key is null) errors["key"] = new[] { "This is not the key file of a service account. Paste the whole JSON file." };
            }
            else if (request.On && KeyOf(setup) is null) errors["key"] = new[] { "Paste the key file first, then switch it on." };
            if (errors.Count > 0) return (null, errors);

            if (_db.Entry(setup).State == EntityState.Detached) _db.PlaySetups.Add(setup);
            (setup.On, setup.Package, setup.Product, setup.Monthly, setup.Yearly, setup.UpdatedAt) = (request.On, package, product, monthly, yearly, Now);
            (setup.MonthPrice, setup.YearPrice) = (request.MonthPrice ?? setup.MonthPrice, request.YearPrice ?? setup.YearPrice);
            if (key != null) (setup.Account, setup.SecretKey, setup.Problem, setup.ProblemAt) = (key.Email, _protection.CreateProtector(Purpose).Protect(key.PrivateKey), null, null);
            await _db.SaveChangesAsync(ct);
            return (await Look(ct), errors);
        }

        // "Test": asks Google for the subscription with what is saved, so that a wrong name is seen before the first shop pays.
        public async Task<PlayTestDto> Test(CancellationToken ct)
        {
            var setup = await Setup(ct);
            if (KeyOf(setup) is not { } key) return new PlayTestDto(false, "Paste the key file first.", new());
            try
            {
                var plans = await _store.Plans(key, setup.Package, setup.Product, ct);
                var missing = new[] { setup.Monthly, setup.Yearly }.Where(id => !plans.Any(p => p.Id == id && p.Active)).ToList();
                if (missing.Count == 0) await Note(setup, null, ct);
                return missing.Count == 0 ? new PlayTestDto(true, "Google Play answers and both plans are active.", plans)
                    : new PlayTestDto(false, $"Google answers, but this base plan is missing or not active: {string.Join(", ", missing)}.", plans);
            }
            catch (PlayException e)
            {
                return new PlayTestDto(false, e.Message, new());
            }
        }

        private async Task Note(PlaySetup setup, string? problem, CancellationToken ct)
        {
            if (setup.Problem == problem || _db.Entry(setup).State == EntityState.Detached) return;
            (setup.Problem, setup.ProblemAt) = (problem is { Length: > 300 } ? problem[..300] : problem, problem is null ? null : Now);
            await _db.SaveChangesAsync(ct);
        }

        // Moves the licence with the subscription: the days that were left before the first payment stay, and a refund takes its days back.
        private void Follow(ShopLicence licence, PlayPayment payment, PlayState state, DateTime from, PlaySetup setup, DateTime now)
        {
            var until = state.Expires ?? payment.Expires;
            var moved = licence.PaidUntil + (until - from);
            if (until > from && moved < until) moved = until;
            if (until != from) licence.PaidUntil = moved;
            payment.Plan = state.Plan == setup.Yearly ? PhoneLicence.Yearly : PhoneLicence.Monthly;
            if (until > now) licence.Plan = payment.Plan;
            (payment.State, payment.Expires, payment.Renews, payment.CheckedAt) = (state.State, until, state.Renews, now);
        }

        private async Task Arrived(PlaySetup setup, PlayKey key, PlayPayment payment, CancellationToken ct)
        {
            if (payment.Acknowledged) return;
            try
            {
                await _store.Acknowledge(key, setup.Package, setup.Product, payment.Token, ct);
                payment.Acknowledged = true;
                await _db.SaveChangesAsync(ct);
            }
            catch (PlayException e)
            {
                // The next question of the app tries it again.
                await Note(setup, "A payment is not confirmed yet: " + e.Message, ct);
            }
        }

        // The app has a payment from the Play Store. True: it is new.
        public async Task<(ShopLicence Licence, PlayPayment? Payment, bool New)> Take(PhonePlayRequest request, CancellationToken ct)
        {
            var licence = await PhoneLicence.Mine(_db, request.Key, request.Phone, ct);
            var setup = await Setup(ct);
            if (KeyOf(setup) is not { } key) throw new ArgumentException("Payment with Google Play is not set up yet. Your payment is safe; the app tries again.");
            var token = request.Token ?? "";
            if (!TokenText.IsMatch(token)) throw new ArgumentException("This is not a payment of Google Play.");
            PlayState state;
            try { state = await _store.Read(key, setup.Package, token, ct); }
            catch (PlayException e) when (e.Gone) { throw new ArgumentException("Google does not know this payment."); }
            catch (PlayException e)
            {
                await Note(setup, e.Message, ct);
                throw;
            }
            if (state.Product != setup.Product) throw new ArgumentException("This payment is for something else.");
            if (state.State == Pending || state.Expires is null) return (licence, null, false);

            var (hash, now) = (Hash(token), Now);
            var payment = await _db.PlayPayments.FirstOrDefaultAsync(p => p.TokenHash == hash, ct);
            if (payment != null && payment.LicenceId != licence.Id) throw new LicenceRefusedException("This payment belongs to another shop. Contact support.");
            var isNew = payment is null;
            if (payment is null)
            {
                if (state.Expires <= now) throw new ArgumentException("This payment has ended.");
                var oldHash = state.Replaced is { } old ? Hash(old) : null;
                var before = oldHash is null ? null : await _db.PlayPayments.FirstOrDefaultAsync(p => p.TokenHash == oldHash && p.LicenceId == licence.Id, ct);
                payment = new PlayPayment { LicenceId = licence.Id, Token = token, TokenHash = hash, Expires = now, CreatedAt = now };
                _db.PlayPayments.Add(payment);
                // One that took over goes on where the other one ended.
                Follow(licence, payment, state, before?.Expires ?? now, setup, now);
                if (before != null) before.Closed = true;
            }
            else Follow(licence, payment, state, payment.Expires, setup, now);
            payment.Acknowledged = state.Acknowledged;
            try { await _db.SaveChangesAsync(ct); }
            // The same payment came twice at the same moment; the app asks again and finds it.
            catch (DbUpdateException) when (isNew) { throw new PlayException("This payment is being saved."); }
            await Arrived(setup, key, payment, ct);
            return (licence, payment, isNew);
        }

        // The app asks once a day how long it is paid: then Google is asked too. Without an answer the licence stays as it is.
        public async Task Refresh(ShopLicence licence, CancellationToken ct)
        {
            var now = Now;
            var payment = await _db.PlayPayments.Where(p => p.LicenceId == licence.Id && !p.Closed).OrderByDescending(p => p.Expires).FirstOrDefaultAsync(ct);
            if (payment is null || (payment.Expires > now && payment.Acknowledged && payment.CheckedAt > now.AddHours(-20))) return;
            var setup = await Setup(ct);
            if (KeyOf(setup) is not { } key) return;
            if (payment.Expires < now.AddDays(-ForgetDays)) payment.Closed = true;
            else
            {
                try
                {
                    var state = await _store.Read(key, setup.Package, payment.Token, ct);
                    Follow(licence, payment, state, payment.Expires, setup, now);
                    payment.Acknowledged = state.Acknowledged;
                    await _db.SaveChangesAsync(ct);
                    await Arrived(setup, key, payment, ct);
                    return;
                }
                catch (PlayException e) when (e.Gone) { payment.Closed = true; }
                catch (PlayException e) { await Note(setup, e.Message, ct); }
            }
            await _db.SaveChangesAsync(ct);
        }

        public async Task<PhoneLicenceDto> Describe(ShopLicence licence, CancellationToken ct, bool waits = false)
        {
            var (setup, now) = (await Setup(ct), Now);
            var payment = await _db.PlayPayments.AsNoTracking().Where(p => p.LicenceId == licence.Id && !p.Closed).OrderByDescending(p => p.Expires).FirstOrDefaultAsync(ct);
            var play = new PhonePlayDto(setup.On && KeyOf(setup) != null, setup.Package, setup.Product, setup.Monthly, setup.Yearly,
                waits ? Pending : payment?.State, payment?.Plan, payment?.Expires, payment?.Renews ?? false);
            return await PhoneLicence.Describe(_db, _config, licence, now, ct) with { Play = play };
        }

        public static string PaidText(ShopLicence l, PlayPayment p) =>
            $"💰 {l.Customer} (phone app #{l.Id}, {l.Phone}) paid for {(p.Plan == PhoneLicence.Yearly ? "1 year" : "1 month")} with Google Play. Paid until {l.PaidUntil.AddMinutes(330).ToString("d MMM yyyy", CultureInfo.InvariantCulture)}.";
    }

    public static class PlayBillingEndpoints
    {
        public static void MapPlayBillingEndpoints(this WebApplication app)
        {
            var group = app.MapGroup("/api/platform/play-billing").RequireAuthorization(p => p.RequireRole(AuthSetup.PlatformRole)).WithTags("Platform");

            group.MapGet("/", async (PlayBilling play, CancellationToken ct) => Results.Ok(await play.Look(ct)))
                .WithName("GetPlayBilling").WithSummary("How the offline Android app is paid: Google Play, its names and the UPI prices. The key is never shown");

            group.MapPut("/", async (PlaySetupRequest request, PlayBilling play, CancellationToken ct) =>
            {
                var (saved, errors) = await play.Save(request, ct);
                return saved is null ? Results.ValidationProblem(errors) : Results.Ok(saved);
            })
                .WithName("SavePlayBilling").WithSummary("Save the names from the Play Console, the key of the service account and the prices, and switch it on or off");

            group.MapPost("/test", async (PlayBilling play, CancellationToken ct) => Results.Ok(await play.Test(ct)))
                .WithName("TestPlayBilling").WithSummary("Ask Google for the subscription with the saved key");
        }
    }
}
