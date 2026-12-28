using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using POSSystem.Models;

namespace POSSystem.Data
{
    public record QuickSignInRequest(string? Key, string? Pin);
    public record QuickPinRequest(string? Password, string? Pin);

    // QUICK1 (owner, 27 Dec 2026: "easy way to sign in, without typing the password every time"): on a shop PC a person who signed in
    // with the password once may choose a PIN for this one device. Later: tap the own name, type the PIN. The PIN lives (hashed) only
    // in an encrypted cookie of that device, so it opens nothing anywhere else. A new password, a switched-off login or an
    // authenticator app ends it; wrong PINs count like wrong passwords (5 lock the sign-in for 15 minutes).
    public static partial class QuickSignIn
    {
        public const string CookieName = "pos.quick";
        public const int MaxPeople = 8;
        private const int Days = 90;

        private sealed record Person(string Id, string Stamp, string PinHash);

        [GeneratedRegex(@"^[0-9]{4,6}\z")]
        private static partial Regex PinPattern();

        // Not 0000, 1234 or 654321: the first ones that anybody tries.
        public static bool IsEasyPin(string pin)
        {
            var steps = pin.Zip(pin.Skip(1), (a, b) => b - a).Distinct().ToList();
            return steps.Count == 1 && steps[0] is 0 or 1 or -1;
        }

        private static bool OnShopPc(IConfiguration config) => string.Equals(config["Licence:Required"], "true", StringComparison.OrdinalIgnoreCase);

        private static IDataProtector Protector(IDataProtectionProvider protection) => protection.CreateProtector("pos.quick-sign-in.v1");

        private static List<Person> Read(HttpContext http, IDataProtectionProvider protection)
        {
            if (http.Request.Cookies[CookieName] is not { Length: > 0 } text) return new();
            try
            {
                return JsonSerializer.Deserialize<List<Person>>(Protector(protection).Unprotect(text)) ?? new();
            }
            catch (Exception e) when (e is CryptographicException or JsonException)
            {
                return new();
            }
        }

        private static void Write(HttpContext http, IDataProtectionProvider protection, List<Person> people)
        {
            var options = new CookieOptions { HttpOnly = true, SameSite = SameSiteMode.Strict, Secure = http.Request.IsHttps, Path = "/api/auth", IsEssential = true, MaxAge = TimeSpan.FromDays(Days) };
            if (people.Count == 0) http.Response.Cookies.Delete(CookieName, new CookieOptions { Path = "/api/auth" });
            else http.Response.Cookies.Append(CookieName, Protector(protection).Protect(JsonSerializer.Serialize(people)), options);
        }

        // What the page sends back for a name: not the id of the login.
        private static string KeyOf(string userId) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("quick:" + userId)))[..16];

        private static bool MayUse(AppUser user) => user.IsActive && !user.IsDevice && !user.IsPlatformAdmin && !user.IsSupport && !user.TwoFactorEnabled;

        // The login of this entry, or null when it must sign in with the password again.
        private static async Task<AppUser?> Valid(UserManager<AppUser> users, Person person)
        {
            var user = await users.FindByIdAsync(person.Id);
            return user != null && MayUse(user) && user.SecurityStamp == person.Stamp ? user : null;
        }

        private static IResult Problem(string field, string message) =>
            Results.ValidationProblem(new Dictionary<string, string[]> { [field] = new[] { message } });

        public static WebApplication MapQuickSignIn(this WebApplication app)
        {
            var group = app.MapGroup("/api/auth/quick").WithTags("Sign in");

            group.MapGet("/", async (HttpContext http, IConfiguration config, IDataProtectionProvider protection, UserManager<AppUser> users) =>
            {
                if (!OnShopPc(config)) return Results.Ok(new { available = false, people = Array.Empty<object>(), mine = false, offer = false });
                var me = http.User.FindFirstValue(ClaimTypes.NameIdentifier) is { Length: > 0 } id ? await users.FindByIdAsync(id) : null;
                var people = new List<object>();
                var mine = false;
                foreach (var person in Read(http, protection))
                {
                    if (await Valid(users, person) is not { } user) continue;
                    people.Add(new { key = KeyOf(user.Id), name = string.IsNullOrWhiteSpace(user.DisplayName) ? user.Email : user.DisplayName });
                    mine |= user.Id == me?.Id;
                }
                http.Response.Headers.CacheControl = "no-store";
                return Results.Ok(new { available = true, people, mine, offer = me != null && MayUse(me) && !mine });
            }).AllowAnonymous().WithName("QuickSignInPeople").WithSummary("Shop PC: who may sign in on this device with a PIN");

            group.MapPost("/", async (QuickSignInRequest request, HttpContext http, IConfiguration config, IDataProtectionProvider protection,
                UserManager<AppUser> users, SignInManager<AppUser> signIn, AppDbContext db) =>
            {
                if (!OnShopPc(config)) return Results.NotFound();
                var people = Read(http, protection);
                var person = people.FirstOrDefault(p => KeyOf(p.Id) == request.Key);
                var user = person == null ? null : await Valid(users, person);
                if (user == null || !await db.Tenants.AnyAsync(t => t.Id == user.TenantId && t.IsActive))
                    return Results.Json(new { code = "password-needed", message = "Sign in with your password this time." }, statusCode: StatusCodes.Status401Unauthorized);

                http.Items[POSSystem.Logging.SecurityEvents.UserItem] = user.Id;
                if (!await users.IsLockedOutAsync(user) && PinPattern().IsMatch(request.Pin ?? "")
                    && users.PasswordHasher.VerifyHashedPassword(user, person!.PinHash, request.Pin!) != PasswordVerificationResult.Failed)
                {
                    await users.ResetAccessFailedCountAsync(user);
                    Write(http, protection, people); // 90 more days
                    await signIn.SignInAsync(user, new AuthenticationProperties { IsPersistent = false });
                    return Results.Ok();
                }
                if (!await users.IsLockedOutAsync(user)) await users.AccessFailedAsync(user);
                return await users.IsLockedOutAsync(user)
                    ? Results.Json(new { code = "locked-out", message = "Too many wrong tries. Wait 15 minutes." }, statusCode: StatusCodes.Status423Locked)
                    : Results.Json(new { code = "wrong-pin", message = "The PIN is not right." }, statusCode: StatusCodes.Status401Unauthorized);
            }).AllowAnonymous().RequireRateLimiting(RateLimits.Login).WithName("QuickSignIn").WithSummary("Shop PC: sign in on this device with a PIN");

            // The password again: nobody makes a PIN for a person who only left the till open.
            group.MapPut("/", async (QuickPinRequest request, HttpContext http, IConfiguration config, IDataProtectionProvider protection,
                UserManager<AppUser> users, SignInManager<AppUser> signIn) =>
            {
                if (!OnShopPc(config)) return Results.NotFound();
                var user = await users.FindByIdAsync(http.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "");
                if (user == null || !MayUse(user)) return Problem("pin", "This login always needs its password.");
                var check = await signIn.CheckPasswordSignInAsync(user, request.Password ?? "", lockoutOnFailure: true);
                if (!check.Succeeded) return Problem("password", check.IsLockedOut ? "Too many wrong tries. Wait 15 minutes." : "The password is not right.");
                var pin = request.Pin ?? "";
                if (!PinPattern().IsMatch(pin)) return Problem("pin", "Type 4 to 6 digits.");
                if (IsEasyPin(pin)) return Problem("pin", "This PIN is too easy. Choose another one.");
                if (user.PinHash != null && users.PasswordHasher.VerifyHashedPassword(user, user.PinHash, pin) != PasswordVerificationResult.Failed)
                    return Problem("pin", "Your manager PIN is typed on other people's screens. Choose another one here.");

                var people = Read(http, protection).Where(p => p.Id != user.Id).ToList();
                people.Insert(0, new Person(user.Id, user.SecurityStamp ?? "", users.PasswordHasher.HashPassword(user, pin)));
                Write(http, protection, people.Take(MaxPeople).ToList());
                return Results.Ok();
            }).RequireAuthorization().RequireRateLimiting(RateLimits.Login).WithName("SetQuickPin").WithSummary("Shop PC: choose a PIN for this device");

            group.MapDelete("/", (HttpContext http, IDataProtectionProvider protection) =>
            {
                var id = http.User.FindFirstValue(ClaimTypes.NameIdentifier);
                Write(http, protection, Read(http, protection).Where(p => p.Id != id).ToList());
                return Results.Ok();
            }).RequireAuthorization().WithName("RemoveQuickPin").WithSummary("Take my PIN off this device");

            return app;
        }
    }
}
