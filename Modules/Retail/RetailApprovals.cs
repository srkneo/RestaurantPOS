using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Caching.Memory;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Retail
{
    // P6-02a (Mahesh, 15 Dec 2026): the manager PIN at the grocery counter. The owner or a manager types their PIN on the
    // cashier's screen to allow a removal. It is the same PIN as on the restaurant screens (Staff > PIN, stored hashed);
    // Retail keeps its own check because it may not use Billing's types. Five wrong PINs lock the counter's PIN for 15
    // minutes for the whole business.
    public static class RetailApprovals
    {
        public const int MaxWrongTries = 5;
        public static readonly TimeSpan LockTime = TimeSpan.FromMinutes(15);
        public const string PinHeader = "X-Manager-Pin";
        private static readonly string[] ApproverRoles = { "manager", "admin" };
        private static readonly Regex PinPattern = new(@"^\d{4,6}$");

        public static bool IsKeeper(ClaimsPrincipal user) => ApproverRoles.Any(user.IsInRole);

        private static IResult Refused(int status, string code, string message) =>
            Results.Json(new { message, code }, statusCode: status);

        // Who allows it: the owner or manager doing it themselves, otherwise the manager whose PIN was typed.
        // Answers the approver's name, or the refusal to send back (403 no PIN or wrong PIN, 429 locked).
        public static async Task<(string? ApprovedBy, IResult? Problem)> ApproveAsync(AppDbContext db, UserManager<AppUser> users,
            IMemoryCache cache, ClaimsPrincipal caller, string? pin)
        {
            if (IsKeeper(caller)) return (RetailShifts.NameOf(caller), null);
            var key = $"retail-pin-tries:{db.CurrentTenantId}";
            cache.TryGetValue(key, out int tries);
            if (tries >= MaxWrongTries) return (null, Refused(429, "too-many", "Too many wrong PINs. Wait 15 minutes and try again."));
            if (string.IsNullOrWhiteSpace(pin)) return (null, Refused(403, "pin-required", "A manager PIN is needed for this."));
            var typed = pin.Trim();
            if (PinPattern.IsMatch(typed))
            {
                foreach (var user in await ApproversAsync(db, users))
                {
                    if (users.PasswordHasher.VerifyHashedPassword(user, user.PinHash!, typed) == PasswordVerificationResult.Failed) continue;
                    cache.Remove(key);
                    var name = !string.IsNullOrWhiteSpace(user.DisplayName) ? user.DisplayName! : user.Email ?? user.Id;
                    return (name.Length > 100 ? name[..100] : name, null);
                }
            }
            cache.Set(key, tries + 1, LockTime);
            return (null, Refused(403, "wrong-pin", "Wrong manager PIN."));
        }

        private static async Task<List<AppUser>> ApproversAsync(AppDbContext db, UserManager<AppUser> users)
        {
            var tenant = db.CurrentTenantId;
            var list = new List<AppUser>();
            foreach (var role in ApproverRoles)
                list.AddRange((await users.GetUsersInRoleAsync(role)).Where(u => u.TenantId == tenant && u.IsActive && u.PinHash != null));
            return list;
        }
    }
}
