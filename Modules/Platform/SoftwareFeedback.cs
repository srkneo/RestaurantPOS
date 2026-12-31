using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using System.Linq;
using System.Security.Claims;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Models
{
    // FEED1 (owner, 25 Dec 2026): what a user of the software tells us: a problem, an idea or something else. On the cloud it holds the
    // lines of every business; on a shop PC its own lines, until they are sent (SentAt) and later for the answer. No filter per
    // business (the platform owner reads all), so every query for a business names it.
    [Index(nameof(TenantId), nameof(CreatedAt))]
    [Index(nameof(ClientId), IsUnique = true)]
    public class SoftwareFeedback
    {
        public long Id { get; set; }
        // Made by the sender: the same feedback sent twice stays one line.
        [MaxLength(40)] public string ClientId { get; set; } = "";
        // 0 on the cloud when it came from a shop PC; then LicenceId says which one.
        public int TenantId { get; set; }
        public int? LicenceId { get; set; }
        [MaxLength(10)] public string Kind { get; set; } = "other";
        [MaxLength(1000)] public string Text { get; set; } = "";
        [MaxLength(80)] public string Page { get; set; } = "/";
        [MaxLength(200)] public string Business { get; set; } = "";
        [MaxLength(30)] public string? BusinessType { get; set; }
        [MaxLength(450)] public string? UserId { get; set; }
        [MaxLength(200)] public string UserName { get; set; } = "";
        [MaxLength(20)] public string Role { get; set; } = "";
        [MaxLength(20)] public string? Phone { get; set; }
        [MaxLength(30)] public string Version { get; set; } = "";
        // web, shop-pc or phone (the offline Android app)
        [MaxLength(10)] public string Edition { get; set; } = "web";
        [MaxLength(200)] public string Device { get; set; } = "";
        [MaxLength(2)] public string Language { get; set; } = "en";
        // new, work or done
        [MaxLength(10)] public string Status { get; set; } = "new";
        [MaxLength(1000)] public string? Answer { get; set; }
        public DateTime? AnsweredAt { get; set; }
        public DateTime CreatedAt { get; set; }
        public DateTime? SentAt { get; set; }
    }
}

namespace POSSystem.Platform
{
    public record SendFeedbackRequest(string? Kind, string? Text, string? Page = null, string? Language = null, string? ClientId = null);
    public record OwnFeedbackDto(long Id, string Kind, string Text, string UserName, DateTime CreatedAt, bool Sent, string Status, string? Answer, DateTime? AnsweredAt);
    public record FeedbackLineDto(long Id, string Kind, string Text, string Page, string Business, int TenantId, int? LicenceId, string? BusinessType, string UserName, string Role,
        string? Phone, string Version, string Edition, string Device, string Language, string Status, string? Answer, DateTime? AnsweredAt, DateTime CreatedAt);
    public record FeedbackListDto(int New, int Work, int Done, IReadOnlyList<FeedbackLineDto> Lines);
    public record AnswerFeedbackRequest(string? Status, string? Answer);

    // What a shop PC sends to the cloud, and what comes back for each line.
    public record ShopFeedbackItem(string? ClientId, string? Kind, string? Text, string? Page, string? Business, string? BusinessType, string? UserName, string? Role,
        string? Phone, string? Version, string? Device, string? Language, DateTime CreatedAt);
    public record ShopFeedbackRequest(string? Key, string? DeviceId, List<ShopFeedbackItem>? Items, List<string>? Open);
    public record ShopFeedbackState(string ClientId, string Status, string? Answer, DateTime? AnsweredAt);
    public record ShopFeedbackResponse(List<ShopFeedbackState> Lines);

    public static class FeedbackRules
    {
        public const int MinText = 5;
        public const int MaxText = 1000;
        public const int PerDay = 50;
        public const int MaxLines = 500;
        public static readonly string[] Kinds = { "problem", "idea", "other" };
        public static readonly string[] States = { "new", "work", "done" };
        private static readonly string[] Languages = { "en", "gu", "hi" };
        private static readonly string[] Roles = { "admin", "manager", "accountant", "cashier", "waiter", "kitchen" };
        private static readonly Regex PagePattern = new("^/[a-z0-9/-]{0,79}$", RegexOptions.CultureInvariant);
        private static readonly Regex IdPattern = new("^[A-Za-z0-9-]{16,40}$", RegexOptions.CultureInvariant);

        // Spaces and lines stay as they were typed; other control characters go.
        public static string Clean(string? text, int max)
        {
            var plain = new string((text ?? "").Replace("\r\n", "\n").Where(c => c == '\n' || !char.IsControl(c)).ToArray()).Trim();
            return plain.Length <= max ? plain : plain[..max].Trim();
        }

        private static string? Short(string? text, int max) => Clean(text?.Replace('\n', ' '), max) is { Length: > 0 } s ? s : null;

        public static string? Problem(string? kind, string? text)
        {
            if (!Kinds.Contains(kind)) return "Choose problem, idea or other.";
            var typed = (text ?? "").Trim().Length;
            if (typed < MinText) return "Write a few words more, so that we understand it.";
            return typed > MaxText ? "Keep it under 1,000 letters." : null;
        }

        public static SoftwareFeedback Row(string? clientId, string kind, string? text, string? page, string? business, string? type, string? user, string? role,
            string? phone, string? version, string? device, string? language, DateTime created) => new()
        {
            ClientId = clientId is not null && IdPattern.IsMatch(clientId) ? clientId : Guid.NewGuid().ToString("N"),
            Kind = kind, Text = Clean(text, MaxText), Page = page is not null && PagePattern.IsMatch(page) ? page : "/",
            Business = Short(business, 200) ?? "", BusinessType = Short(type, 30), UserName = Short(user, 200) ?? "", Role = Roles.Contains(role) ? role! : "",
            Phone = Short(phone, 20), Version = Short(version, 30) ?? "", Device = Short(device, 200) ?? "",
            Language = Languages.Contains(language) ? language! : "en", CreatedAt = DateTime.SpecifyKind(created, DateTimeKind.Utc)
        };

        // The business, the person, the role and the phone come from the sign-in, never from the screen.
        public static async Task<SoftwareFeedback> FromStaff(AppDbContext db, ClaimsPrincipal caller, SendFeedbackRequest request, string? version, string? device, DateTime now, CancellationToken ct)
        {
            var id = caller.FindFirst(ClaimTypes.NameIdentifier)?.Value;
            var person = id is null ? null : await db.Users.IgnoreQueryFilters().AsNoTracking().Where(u => u.Id == id).Select(u => new { u.DisplayName, u.Email }).FirstOrDefaultAsync(ct);
            var tenant = await db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == db.CurrentTenantId, ct);
            var outlet = await db.Outlets.AsNoTracking().FirstOrDefaultAsync(o => o.Id == db.CurrentOutletId, ct);
            var row = Row(request.ClientId, request.Kind!, request.Text, request.Page, tenant?.Name, tenant?.OutletType,
                !string.IsNullOrWhiteSpace(person?.DisplayName) ? person.DisplayName : person?.Email ?? caller.Identity?.Name,
                Roles.FirstOrDefault(caller.IsInRole), string.IsNullOrWhiteSpace(tenant?.OwnerPhone) ? outlet?.Phone : tenant.OwnerPhone, version, device, request.Language, now);
            row.TenantId = db.CurrentTenantId;
            row.UserId = id;
            return row;
        }

        public static string TelegramText(SoftwareFeedback f)
        {
            var icon = f.Kind == "problem" ? "🔴 Problem" : f.Kind == "idea" ? "💡 Idea" : "💬 Feedback";
            var who = string.Join(", ", new[] { f.UserName, f.Role, f.Phone }.Where(x => !string.IsNullOrWhiteSpace(x)));
            var text = f.Text.Length <= 600 ? f.Text : f.Text[..600] + "…";
            return $"{icon} from {f.Business}{(f.Edition == "web" ? "" : f.Edition == PhoneLicence.Product ? " (phone app)" : " (shop PC)")}\n{text}\n\n{who}\nPage {f.Page}, version {f.Version}\nAnswer it: /platform/feedback";
        }

        public static FeedbackLineDto Line(SoftwareFeedback f) => new(f.Id, f.Kind, f.Text, f.Page, f.Business, f.TenantId, f.LicenceId, f.BusinessType, f.UserName, f.Role, f.Phone, f.Version,
            f.Edition, f.Device, f.Language, f.Status, f.Answer, f.AnsweredAt, f.CreatedAt);
    }
}
