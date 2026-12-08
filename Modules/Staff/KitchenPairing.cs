using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;

namespace POSSystem.Staff
{
    public record KitchenPairClaimRequest(string? Code, string? DeviceUserId, string? Name);

    // KDS1a: a TV or tablet shows a 6-digit code; the owner types it under Staff and the screen signs in as a kitchen screen device.
    // In memory like AppTwoFactor (no table): a server restart only loses codes younger than 10 minutes and the screen asks for a new one.
    public class KitchenPairing
    {
        public const int Minutes = 10;
        public const int MaxLive = 2000;
        public const int MaxWrong = 5;

        public sealed class KitchenPairCode
        {
            public string Code { get; init; } = string.Empty;
            public string PairId { get; init; } = string.Empty;
            public DateTimeOffset ExpiresAt { get; init; }
            public string? UserId { get; set; }
        }

        public enum KitchenPairState { Unknown, Expired, Waiting, Claimed }

        private readonly ConcurrentDictionary<string, KitchenPairCode> _byPair = new(StringComparer.Ordinal);
        private readonly ConcurrentDictionary<string, List<DateTimeOffset>> _wrong = new(StringComparer.Ordinal);
        private readonly object _gate = new();

        // Tests move the clock forward to expire codes.
        public Func<DateTimeOffset> Now { get; set; } = () => DateTimeOffset.UtcNow;

        public KitchenPairCode? Start()
        {
            lock (_gate)
            {
                var now = Now();
                foreach (var old in _byPair.Values.Where(e => e.ExpiresAt <= now).ToList()) _byPair.TryRemove(old.PairId, out _);
                if (_byPair.Count >= MaxLive) return null;
                string code;
                do { code = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6"); }
                while (_byPair.Values.Any(e => e.Code == code && e.ExpiresAt > now));
                var entry = new KitchenPairCode
                {
                    Code = code,
                    PairId = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_'),
                    ExpiresAt = now.AddMinutes(Minutes)
                };
                _byPair[entry.PairId] = entry;
                return entry;
            }
        }

        public (KitchenPairState State, KitchenPairCode? KitchenPairCode) Poll(string? pairId)
        {
            if (string.IsNullOrEmpty(pairId) || pairId.Length > 100 || !_byPair.TryGetValue(pairId, out var entry)) return (KitchenPairState.Unknown, null);
            if (entry.ExpiresAt <= Now()) { _byPair.TryRemove(pairId, out _); return (KitchenPairState.Expired, entry); }
            return entry.UserId == null ? (KitchenPairState.Waiting, entry) : (KitchenPairState.Claimed, entry);
        }

        public void Remove(string pairId) => _byPair.TryRemove(pairId, out _);

        public static string Clean(string? code) => new string((code ?? string.Empty).Where(c => !char.IsWhiteSpace(c)).ToArray());

        // The live, unclaimed entry with this code, or null.
        public KitchenPairCode? Find(string? code)
        {
            var clean = Clean(code);
            if (clean.Length != 6 || !clean.All(char.IsDigit)) return null;
            var now = Now();
            return _byPair.Values.FirstOrDefault(e => e.Code == clean && e.ExpiresAt > now && e.UserId == null);
        }

        public bool TooManyWrong(string ownerKey)
        {
            if (!_wrong.TryGetValue(ownerKey, out var list)) return false;
            var since = Now().AddMinutes(-Minutes);
            lock (list) { list.RemoveAll(t => t <= since); return list.Count >= MaxWrong; }
        }

        public void AddWrong(string ownerKey)
        {
            var list = _wrong.GetOrAdd(ownerKey, _ => new List<DateTimeOffset>());
            lock (list) list.Add(Now());
        }
    }

    public static class KitchenPairingEndpoints
    {
        private static IResult Expired() =>
            Results.Json(new { code = "pair-expired", message = "This code has expired. A new code is shown." }, statusCode: StatusCodes.Status410Gone);

        private static int TenantOf(ClaimsPrincipal user) => int.TryParse(user.FindFirstValue("tenant_id"), out var id) ? id : 0;

        private static int OutletOf(ClaimsPrincipal user) => int.TryParse(user.FindFirstValue("outlet_id"), out var id) ? id : 1;

        private static string RandomText(int length)
        {
            const string chars = "abcdefghijklmnopqrstuvwxyz0123456789";
            return new string(Enumerable.Range(0, length).Select(_ => chars[RandomNumberGenerator.GetInt32(chars.Length)]).ToArray());
        }

        public static WebApplication MapKitchenPairing(this WebApplication app)
        {
            app.MapPost("/api/kitchen-pair/start", (KitchenPairing pairing) =>
            {
                var entry = pairing.Start();
                if (entry == null)
                    return Results.Json(new { message = "Too many screens are pairing. Try again in a minute." }, statusCode: StatusCodes.Status503ServiceUnavailable);
                return Results.Ok(new { code = entry.Code, pairId = entry.PairId, expiresAt = entry.ExpiresAt, now = pairing.Now() });
            }).AllowAnonymous().RequireRateLimiting(RateLimits.Login).WithTags("Staff")
              .WithName("KitchenPairStart").WithSummary("A kitchen screen asks for a 6-digit pairing code");

            app.MapGet("/api/kitchen-pair/{pairId}", async (string pairId, KitchenPairing pairing, UserManager<AppUser> users,
                SignInManager<AppUser> signIn, AppDbContext db, CancellationToken ct) =>
            {
                var (state, entry) = pairing.Poll(pairId);
                if (state == KitchenPairing.KitchenPairState.Unknown) return Results.Json(new { code = "pair-unknown" }, statusCode: StatusCodes.Status404NotFound);
                if (state == KitchenPairing.KitchenPairState.Expired) return Expired();
                if (state == KitchenPairing.KitchenPairState.Waiting) return Results.Ok(new { status = "waiting", expiresAt = entry!.ExpiresAt, now = pairing.Now() });

                pairing.Remove(pairId); // one use
                var user = await users.FindByIdAsync(entry!.UserId!);
                if (user == null || !user.IsActive || !user.IsDevice || !await users.IsInRoleAsync(user, "kitchen")) return Expired();
                if (!await db.Tenants.AnyAsync(t => t.Id == user.TenantId && t.IsActive, ct)) return Expired();

                // Same as the login endpoint for devices: a persistent 30-day session.
                var props = new AuthenticationProperties { IsPersistent = true, ExpiresUtc = DateTimeOffset.UtcNow.AddDays(AuthSetup.DeviceLoginDays) };
                await signIn.SignInAsync(user, props);
                return Results.Ok(new { status = "paired" });
            }).AllowAnonymous().RequireRateLimiting(RateLimits.Login).WithTags("Staff")
              .WithName("KitchenPairPoll").WithSummary("The kitchen screen checks whether its code was paired");

            app.MapPost("/api/staff/kitchen-pair", async (KitchenPairClaimRequest req, ClaimsPrincipal caller, KitchenPairing pairing,
                UserManager<AppUser> users, AppDbContext db) =>
            {
                var ownerKey = caller.FindFirstValue(ClaimTypes.NameIdentifier) ?? "tenant-" + TenantOf(caller);
                if (pairing.TooManyWrong(ownerKey))
                    return Results.Json(new { code = "pair-too-many", message = "Too many wrong codes. Wait 10 minutes." }, statusCode: StatusCodes.Status429TooManyRequests);

                var entry = pairing.Find(req.Code);
                if (entry == null)
                {
                    pairing.AddWrong(ownerKey);
                    return Results.Json(new { code = "pair-code-invalid", message = "This code is wrong or expired. Look at the screen for the current code." },
                        statusCode: StatusCodes.Status404NotFound);
                }

                var tenantId = TenantOf(caller);
                AppUser? device;
                if (!string.IsNullOrWhiteSpace(req.DeviceUserId))
                {
                    device = await users.FindByIdAsync(req.DeviceUserId);
                    if (device == null || device.TenantId != tenantId || !device.IsDevice || !await users.IsInRoleAsync(device, "kitchen"))
                        return Results.Json(new { code = "device-not-found", message = "Kitchen screen not found." }, statusCode: StatusCodes.Status404NotFound);
                }
                else
                {
                    var name = string.IsNullOrWhiteSpace(req.Name) ? "Kitchen screen" : req.Name.Trim();
                    if (name.Length > 100) return Results.ValidationProblem(new Dictionary<string, string[]> { ["name"] = new[] { "Enter a name of up to 100 characters." } });
                    var email = $"kitchen-{RandomText(8)}@device.allinone-pos.local";
                    device = new AppUser
                    {
                        UserName = email,
                        Email = email,
                        EmailConfirmed = true,
                        DisplayName = name,
                        IsActive = true,
                        IsDevice = true,
                        TenantId = tenantId,
                        OutletId = OutletOf(caller)
                    };
                    // Nobody sees or types this password; the screen signs in through the pairing code.
                    var password = RandomText(28) + "Aa1!";
                    var created = await users.CreateAsync(device, password);
                    if (!created.Succeeded)
                        return Results.Json(new { message = "Could not add the kitchen screen. Try again." }, statusCode: StatusCodes.Status500InternalServerError);
                    await users.AddToRoleAsync(device, "kitchen");
                }

                entry.UserId = device.Id;
                db.AuditLogs.Add(new AuditLog
                {
                    TenantId = tenantId,
                    Action = "Kitchen screen paired",
                    EntityType = nameof(AppUser),
                    EntityId = device.Id,
                    Details = JsonSerializer.Serialize(new { name = device.DisplayName })
                });
                await db.SaveChangesAsync();
                return Results.Ok(new { deviceUserId = device.Id, name = device.DisplayName });
            }).RequireAuthorization(p => p.RequireRole("admin")).RequireCapability(Capabilities.KitchenScreen).WithTags("Staff")
              .WithName("KitchenPairClaim").WithSummary("The owner pairs a kitchen screen by typing the code it shows");

            app.MapPost("/api/staff/{id}/sign-out-device", async (string id, ClaimsPrincipal caller, UserManager<AppUser> users, AppDbContext db) =>
            {
                var user = await users.FindByIdAsync(id);
                if (user == null || user.TenantId != TenantOf(caller) || !user.IsDevice) return Results.NotFound();
                await users.UpdateSecurityStampAsync(user);
                db.AuditLogs.Add(new AuditLog
                {
                    TenantId = user.TenantId,
                    Action = "Kitchen screen signed out",
                    EntityType = nameof(AppUser),
                    EntityId = user.Id,
                    Details = JsonSerializer.Serialize(new { name = user.DisplayName })
                });
                await db.SaveChangesAsync();
                return Results.Ok();
            }).RequireAuthorization(p => p.RequireRole("admin")).WithTags("Staff")
              .WithName("SignOutKitchenScreen").WithSummary("Sign a kitchen screen device out; it shows the login page within a minute");

            return app;
        }
    }
}
