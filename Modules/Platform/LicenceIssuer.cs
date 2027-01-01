using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Platform
{
    public partial record ShopLicenceDto(int Id, string Key, string Customer, string Plan, string State, DateTime PaidUntil, bool Revoked,
        bool DeviceBound, DateTime? LastSeenAt, string? LastVersion, DateTime CreatedAt, string UpdateMode, string? PinnedVersion, int? TenantId = null,
        string? Phone = null, string? OwnerName = null, string? Email = null, string? Type = null, bool SelfStarted = false, ShopPaymentDto? Payment = null);

    // SELF1: the newest payment of a licence.
    public record ShopPaymentDto(int Id, decimal Amount, string Status, DateTime ClaimedAt);

    public record ShopLicenceUpdatesRequest(string? Mode, string? Version);

    public record CreateShopLicenceRequest(string? Customer, string? Plan, int? Days);

    public record ExtendShopLicenceRequest(int Days, string? Plan);

    // The licence server says no (stopped, ended, or another PC uses the key): 403.
    public class LicenceRefusedException : Exception
    {
        public LicenceRefusedException(string message) : base(message) { }
    }

    // Creates and manages shop licences, and signs the leases shop PCs ask for. Signing needs Licence:PrivateKey (cloud server only).
    public class LicenceIssuer
    {
        public const int TrialDays = 30;
        public const int YearDays = 365;
        public const int LeaseDays = 7;
        public const int MaxDays = 1100;
        public static readonly string[] Plans = { "trial", "yearly" };
        public const string PhoneKey = "This key belongs to the phone app. Contact support for a shop PC licence.";

        // No 0, O, 1, I, L: keys are read out over the phone.
        private const string Alphabet = "ABCDEFGHJKMNPQRSTVWXYZ23456789";

        private readonly AppDbContext _db;
        private readonly IConfiguration _config;
        private readonly TimeProvider _time;

        public LicenceIssuer(AppDbContext db, IConfiguration config, TimeProvider time)
        {
            _db = db;
            _config = config;
            _time = time;
        }

        private DateTime Now => _time.GetUtcNow().UtcDateTime;

        public static Dictionary<string, string[]> Validate(CreateShopLicenceRequest request)
        {
            var errors = new Dictionary<string, string[]>();
            if (string.IsNullOrWhiteSpace(request.Customer)) errors["customer"] = new[] { "Enter the customer name." };
            else if (request.Customer.Trim().Length > 200) errors["customer"] = new[] { "The name is too long." };
            if (request.Plan is not null && !Plans.Contains(request.Plan.Trim().ToLowerInvariant())) errors["plan"] = new[] { "Plan must be trial or yearly." };
            if (request.Days is < 1 or > MaxDays) errors["days"] = new[] { $"Days must be between 1 and {MaxDays}." };
            return errors;
        }

        public ShopLicenceDto Describe(ShopLicence l, ShopLicencePayment? payment = null) => ForEveryLicence(l, payment) with { Product = l.Product };

        private ShopLicenceDto ForEveryLicence(ShopLicence l, ShopLicencePayment? payment)
        {
            var now = Now;
            var state = l.Revoked ? "Revoked" : now > l.PaidUntil ? "Expired" : l.Plan == "trial" ? "Trial" : "Active";
            return new ShopLicenceDto(l.Id, l.Key, l.Customer, l.Plan, state, l.PaidUntil, l.Revoked, l.DeviceId is not null, l.LastSeenAt, l.LastVersion, l.CreatedAt,
                UpdateModeOf(l), l.PinnedVersion, l.TenantId, l.Phone, l.OwnerName, l.Email, l.Type, l.SelfStarted,
                payment is null ? null : new ShopPaymentDto(payment.Id, payment.Amount, payment.Status, payment.ClaimedAt));
        }

        public async Task<List<ShopLicenceDto>> List(CancellationToken ct)
        {
            var newest = (await _db.ShopLicencePayments.AsNoTracking().ToListAsync(ct)).GroupBy(p => p.LicenceId).ToDictionary(g => g.Key, g => g.MaxBy(p => p.Id));
            var now = Now;
            var play = (await _db.PlayPayments.AsNoTracking().Where(p => !p.Closed && p.Expires > now).ToListAsync(ct)).GroupBy(p => p.LicenceId).ToDictionary(g => g.Key, g => g.Any(p => p.Renews) ? "renews" : "ends");
            return (await _db.ShopLicences.AsNoTracking().OrderByDescending(x => x.CreatedAt).ThenByDescending(x => x.Id).ToListAsync(ct))
                .Select(l => Describe(l, newest.GetValueOrDefault(l.Id)) with { Play = play.GetValueOrDefault(l.Id) }).ToList();
        }

        public async Task<ShopLicenceDto> Create(CreateShopLicenceRequest request, CancellationToken ct)
        {
            var plan = (request.Plan ?? "trial").Trim().ToLowerInvariant();
            var days = request.Days ?? (plan == "trial" ? TrialDays : YearDays);
            var now = Now;
            var licence = new ShopLicence
            {
                Key = NewKey(), Customer = request.Customer!.Trim(), Plan = plan,
                PaidUntil = now.AddDays(days), CreatedAt = now
            };
            _db.ShopLicences.Add(licence);
            await _db.SaveChangesAsync(ct);
            return Describe(licence);
        }

        // Adds days to the end of the paid period (or to today when it has already ended).
        public async Task<ShopLicenceDto> Extend(int id, ExtendShopLicenceRequest request, CancellationToken ct)
        {
            if (request.Days is < 1 or > MaxDays) throw new ArgumentException($"Days must be between 1 and {MaxDays}.");
            var phoneMonth = request.Plan == PhoneLicence.Monthly && await _db.ShopLicences.AnyAsync(l => l.Id == id && l.Product == PhoneLicence.Product, ct);
            if (phoneMonth) request = request with { Plan = null };
            if (request.Plan is not null && !Plans.Contains(request.Plan.Trim().ToLowerInvariant())) throw new ArgumentException("Plan must be trial or yearly.");
            var licence = await Find(id, ct);
            var now = Now;
            licence.PaidUntil = (licence.PaidUntil > now ? licence.PaidUntil : now).AddDays(request.Days);
            if (request.Plan is not null) licence.Plan = request.Plan.Trim().ToLowerInvariant();
            if (phoneMonth) licence.Plan = PhoneLicence.Monthly;
            await _db.SaveChangesAsync(ct);
            return Describe(licence);
        }

        public async Task<ShopLicenceDto> SetRevoked(int id, bool revoked, CancellationToken ct)
        {
            var licence = await Find(id, ct);
            licence.Revoked = revoked;
            await _db.SaveChangesAsync(ct);
            return Describe(licence);
        }

        // For a shop that moved to a new PC.
        public async Task<ShopLicenceDto> ResetDevice(int id, CancellationToken ct)
        {
            var licence = await Find(id, ct);
            licence.DeviceId = null;
            await _db.SaveChangesAsync(ct);
            return Describe(licence);
        }

        // Automatic updates for one shop. Pinned keeps the shop on that version (it never goes back to an older one by itself).
        public async Task<ShopLicenceDto> SetUpdates(int id, ShopLicenceUpdatesRequest request, CancellationToken ct)
        {
            var mode = (request.Mode ?? "").Trim().ToLowerInvariant();
            if (Array.IndexOf(ShopUpdates.Modes, mode) < 0) throw new ArgumentException("Choose auto, early, paused or pinned.");
            var version = (request.Version ?? "").Trim().TrimStart('v', 'V');
            if (mode == "pinned" && !ShopUpdates.IsVersion(version)) throw new ArgumentException("Enter the version to keep, like 1.7.3.");
            var licence = await Find(id, ct);
            licence.UpdateMode = mode;
            licence.PinnedVersion = mode == "pinned" ? version : null;
            await _db.SaveChangesAsync(ct);
            return Describe(licence);
        }

        private static string UpdateModeOf(ShopLicence l) => string.IsNullOrEmpty(l.UpdateMode) ? "auto" : l.UpdateMode;

        // A one-time code for a shop owner who forgot the password. Support reads it out; the shop PC gets its hash with
        // the next renewal (the reset page asks for one). A new code replaces the old one.
        public async Task<OwnerResetCodeDto> CreateOwnerReset(int id, CancellationToken ct)
        {
            var licence = await Find(id, ct);
            var chars = RandomNumberGenerator.GetBytes(8).Select(b => Alphabet[b % Alphabet.Length]).ToArray();
            var code = new string(chars, 0, 4) + "-" + new string(chars, 4, 4);
            licence.OwnerResetHash = OwnerReset.Hash(code);
            licence.OwnerResetExpires = Now.Add(OwnerReset.Lifetime);
            await _db.SaveChangesAsync(ct);
            return new OwnerResetCodeDto(code, licence.OwnerResetExpires.Value);
        }

        // A shop PC asks for a fresh lease. The lease never reaches past the paid period.
        public async Task<RenewResponse> Renew(RenewRequest request, CancellationToken ct)
        {
            var privateKeyText = _config["Licence:PrivateKey"];
            if (string.IsNullOrWhiteSpace(privateKeyText)) throw new KeyNotFoundException("The licence server is not switched on here.");

            var key = (request.Key ?? "").Trim().ToUpperInvariant();
            var deviceId = (request.DeviceId ?? "").Trim();
            if (deviceId.Length is 0 or > 64) throw new ArgumentException("The device id is missing.");

            var licence = await _db.ShopLicences.FirstOrDefaultAsync(x => x.Key == key, ct)
                ?? throw new KeyNotFoundException("This licence key is not known. Check the key and try again.");
            if (licence.Product != null) throw new LicenceRefusedException(PhoneKey);
            if (licence.Revoked) throw new LicenceRefusedException("This licence has been stopped. Contact support.");

            var now = Now;
            var payment = await LicenceSelfService.Newest(_db, licence.Id, ct);
            // SELF1: after a rejected payment the PC must hear its old end date, also when that is over; otherwise it would go on with
            // the year it was given.
            if (now > licence.PaidUntil && payment is not { Status: SubscriptionPayments.Rejected })
                throw new LicenceRefusedException($"This licence ended on {licence.PaidUntil.ToString("d MMM yyyy", System.Globalization.CultureInfo.InvariantCulture)}. Open Admin → Licence and pay for a year.");

            if (licence.DeviceId is null) licence.DeviceId = deviceId;
            else if (licence.DeviceId != deviceId) throw new LicenceRefusedException("This licence key is already used on another PC. Contact support.");

            licence.LastSeenAt = now;
            var version = request.Version ?? "";
            licence.LastVersion = version.Length <= 40 ? version : version[..40];
            await _db.SaveChangesAsync(ct);

            // C5: a shop PC linked to a cloud restaurant gets that restaurant's capabilities (its own list AND its plan), signed with the lease.
            // Not linked, or the restaurant no longer exists = no list = every capability (today's behaviour).
            string[]? capabilities = null;
            if (licence.TenantId is int tenantId)
            {
                var tenant = await _db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == tenantId, ct);
                if (tenant != null) capabilities = PlanCapabilities.Effective(tenant, _config).ToArray();
            }

            // A Windows shop PC checks once a month by itself and has 15 days more without internet (owner, 25 Dec 2026).
            var lease = now.AddDays(!request.Offline ? LeaseDays : LicenceSelfService.Waits(payment, now) ? LicenceSelfService.PendingLeaseDays : LicenceSelfService.MonthLeaseDays);
            // The support secret is made from the private key, the licence and this PC, so the platform can show the same day code later.
            var payload = new LicencePayload(licence.Id.ToString(), licence.Customer, licence.Plan, now, lease < licence.PaidUntil ? lease : licence.PaidUntil, licence.PaidUntil,
                SupportDayCode.SecretFor(privateKeyText, licence.Id, deviceId), capabilities);
            using var privateKey = Licence.PrivateKeyFromBase64(privateKeyText);
            var reset = licence.OwnerResetHash is not null && licence.OwnerResetExpires > now
                ? new OwnerResetInfoDto(licence.OwnerResetHash, licence.OwnerResetExpires.Value) : null;
            return new RenewResponse(Licence.Sign(payload, privateKey), now, null, new UpdatePolicyDto(UpdateModeOf(licence), licence.PinnedVersion), reset);
        }

        private async Task<ShopLicence> Find(int id, CancellationToken ct) =>
            await _db.ShopLicences.FirstOrDefaultAsync(x => x.Id == id, ct) ?? throw new KeyNotFoundException("Licence not found.");

        public string MakeKey() => NewKey();

        private static string NewKey()
        {
            var bytes = RandomNumberGenerator.GetBytes(20);
            var chars = bytes.Select(b => Alphabet[b % Alphabet.Length]).ToArray();
            return "POS-" + string.Join("-", Enumerable.Range(0, 4).Select(i => new string(chars, i * 5, 5)));
        }
    }
}
