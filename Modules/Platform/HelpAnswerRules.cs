using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Platform
{
    // One text in three languages. Gujarati and Hindi may be empty: then the English text is shown.
    public record HelpTexts(string? En, string? Gu, string? Hi);
    public record HelpSteps(string[]? En, string[]? Gu, string[]? Hi);
    // Types: for which business types (keys of OutletTypes); empty = every type.
    public record HelpDocument(HelpTexts Q, string? Words, HelpSteps Steps, string[]? Types);
    public record HelpAnswerDto(string Id, HelpDocument Answer, bool On, string? ChangedBy, DateTime ChangedAt);
    public record PublicHelpAnswer(string Id, HelpTexts Q, string? Words, HelpSteps Steps, string[] Types);

    // HELP1c: answers that the platform owner writes on "Questions without an answer". Plain text only: "<" and "{" are refused,
    // "->" becomes an arrow, and the screen shows the text as text.
    public static class HelpAnswerRules
    {
        // The address is one more page of the public user guide: /api/public/guide/help-answers.
        public const string Slug = "help-answers";
        public const int MaxQuestion = 150;
        public const int MaxStep = 200;
        public const int MaxWords = 1000;
        private static readonly Regex IdPattern = new("^[a-z0-9]+(-[a-z0-9]+)*$", RegexOptions.CultureInvariant);
        private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

        public static bool IsId(string? id) => id is { Length: >= 2 and <= 50 } && IdPattern.IsMatch(id);

        private static string? Line(string? text)
        {
            if (string.IsNullOrWhiteSpace(text)) return null;
            var plain = new string(text.Select(c => char.IsControl(c) ? ' ' : c).ToArray()).Replace("->", "→", StringComparison.Ordinal);
            return Regex.Replace(plain, @"\s+", " ").Trim();
        }

        private static string[]? Lines(string[]? steps)
        {
            var clean = (steps ?? Array.Empty<string>()).Select(Line).OfType<string>().ToArray();
            return clean.Length == 0 ? null : clean;
        }

        public static HelpDocument Clean(HelpDocument d) => new(
            new HelpTexts(Line(d.Q?.En), Line(d.Q?.Gu), Line(d.Q?.Hi)), Line(d.Words),
            new HelpSteps(Lines(d.Steps?.En), Lines(d.Steps?.Gu), Lines(d.Steps?.Hi)),
            (d.Types ?? Array.Empty<string>()).Distinct().ToArray());

        // Works on the cleaned document.
        public static Dictionary<string, string[]> Validate(string? id, HelpDocument d)
        {
            var errors = new Dictionary<string, string[]>();
            void Add(string field, string message) => errors.TryAdd(field, new[] { message });
            if (!IsId(id)) Add("id", "The short name has 2 to 50 small letters, digits and dashes, for example bill-print-red.");
            if (d.Q.En is null) Add("q.en", "Write the question in English.");
            if (d.Steps.En is null) Add("steps.en", "Write 2 to 6 steps in English.");
            foreach (var (lang, q, steps) in new[] { ("en", d.Q.En, d.Steps.En), ("gu", d.Q.Gu, d.Steps.Gu), ("hi", d.Q.Hi, d.Steps.Hi) })
            {
                if (q is { Length: > MaxQuestion }) Add("q." + lang, $"Keep the question under {MaxQuestion} letters.");
                if (steps is not null && steps.Length is < 2 or > 6) Add("steps." + lang, "Write 2 to 6 steps.");
                if (steps is not null && steps.Any(s => s.Length > MaxStep)) Add("steps." + lang, $"Keep each step under {MaxStep} letters.");
                if (lang != "en" && (q is null) != (steps is null)) Add((q is null ? "q." : "steps.") + lang, "Write the question and the steps in this language, or leave both empty.");
                if (new[] { q }.Concat(steps ?? Array.Empty<string>()).Any(s => s?.IndexOfAny(new[] { '<', '>', '{', '}' }) >= 0))
                    Add("steps." + lang, "Plain text only, without < > { }. An arrow is ->");
            }
            if (d.Words is { Length: > MaxWords }) Add("words", $"Keep the other words under {MaxWords} letters.");
            if (d.Words?.IndexOfAny(new[] { '<', '>', '{', '}' }) >= 0) Add("words", "Plain text only, without < > { }.");
            if (d.Types!.Any(t => OutletTypes.Find(t) is null)) Add("types", "This business type is not known.");
            return errors;
        }

        public static string Write(HelpDocument d) => JsonSerializer.Serialize(d, Json);
        public static HelpDocument Read(string document) => JsonSerializer.Deserialize<HelpDocument>(document, Json)!;

        public static async Task<List<HelpAnswerDto>> List(AppDbContext db, CancellationToken ct) =>
            (await db.HelpAnswers.AsNoTracking().OrderBy(a => a.Id).ToListAsync(ct))
                .Select(a => new HelpAnswerDto(a.Id, Read(a.Document), a.On, a.ChangedBy, a.ChangedAt)).ToList();

        // GET /api/public/guide/help-answers: only what is switched on. A signed-in shop gets the answers for its own business type,
        // a shop PC (no sign-in) gets all and chooses itself. The browser asks again with the ETag and gets 304 when nothing changed.
        public static async Task<IResult> Public(HttpContext http, AppDbContext db, CancellationToken ct)
        {
            string? type = null;
            if (http.User.Identity?.IsAuthenticated == true && db.CurrentTenantId > 0)
                type = await db.Tenants.IgnoreQueryFilters().AsNoTracking().Where(t => t.Id == db.CurrentTenantId).Select(t => t.OutletType).FirstOrDefaultAsync(ct);
            var rows = await db.HelpAnswers.AsNoTracking().Where(a => a.On).OrderBy(a => a.Id).ToListAsync(ct);
            var answers = rows.Select(a => (a.Id, D: Read(a.Document)))
                .Where(a => type is null || a.D.Types is not { Length: > 0 } || a.D.Types.Contains(type))
                .Select(a => new PublicHelpAnswer(a.Id, a.D.Q, a.D.Words, a.D.Steps, a.D.Types ?? Array.Empty<string>())).ToList();
            var body = JsonSerializer.Serialize(new { answers }, Json);
            var tag = "\"" + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(body)))[..32] + "\"";
            http.Response.Headers.ETag = tag;
            http.Response.Headers.CacheControl = "private, no-cache";
            http.Response.Headers.Vary = "Cookie";
            return http.Request.Headers.IfNoneMatch.ToString().Contains(tag, StringComparison.Ordinal)
                ? Results.StatusCode(StatusCodes.Status304NotModified)
                : Results.Content(body, "application/json; charset=utf-8");
        }
    }
}
