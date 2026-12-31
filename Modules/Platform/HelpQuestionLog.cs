using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Platform
{
    public record AskedQuestion(string? Text, string? Language, string? Page, string? AnswerId);
    // One line of the list: the same question of several shops is counted together.
    public record QuestionLine(string Text, int Count, int Shops, string[] Languages, string[] Pages, string[] Versions, string? AnswerId, DateTime LastAt);

    // HELP1c: keeps what the Help box could not answer, so that the next version, or an added answer, can.
    // Kept: the text, language, page, version and date. At most 200 letters, 90 days and 500 questions per shop.
    public static class HelpQuestionLog
    {
        public const int MaxText = 200;
        public const int KeepDays = 90;
        public const int KeepPerShop = 500;
        public const int MaxLines = 300;
        private static readonly Regex Mail = new(@"\S+@\S+", RegexOptions.CultureInvariant);
        // 6 digits or more, also with spaces or dashes between them and in Gujarati or Hindi digits: a phone, a card, an account.
        private static readonly Regex LongNumber = new(@"\d(?:[\s-]?\d){5,}", RegexOptions.CultureInvariant);
        private static readonly Regex PagePattern = new("^/[a-z/-]{0,79}$", RegexOptions.CultureInvariant);
        private static readonly string[] Languages = { "en", "gu", "hi" };

        public static string Clean(string? text)
        {
            var plain = LongNumber.Replace(Mail.Replace(text is { Length: > 1000 } ? text[..1000] : text ?? "", ""), "");
            plain = Regex.Replace(plain, @"[\s\p{Cc}]+", " ").Trim();
            return plain.Length <= MaxText ? plain : plain[..MaxText].Trim();
        }

        // Two questions are the same when only capitals, marks or spaces differ.
        public static string SameAs(string text) => Regex.Replace(text.ToLowerInvariant(), @"[^\p{L}\p{M}\p{Nd}]+", " ").Trim();

        public static async Task<bool> Keep(AppDbContext db, AskedQuestion asked, string? version, DateTime now, CancellationToken ct, int? phone = null)
        {
            // phone: the offline Android app, a number below zero (OfflineHelp).
            var shop = phone ?? db.CurrentTenantId;
            var text = Clean(asked.Text);
            if (SameAs(text).Length < 2 || shop == 0 || (shop < 0 && phone is null)) return false;
            db.HelpQuestions.Add(new HelpQuestion
            {
                TenantId = shop,
                Text = text,
                Language = Languages.Contains(asked.Language) ? asked.Language! : "en",
                Page = asked.Page is not null && PagePattern.IsMatch(asked.Page) ? asked.Page : "/",
                Version = version is { Length: <= 29 } ? char.IsDigit(version.FirstOrDefault()) ? "v" + version : version : "",
                AnswerId = HelpAnswerRules.IsId(asked.AnswerId) ? asked.AnswerId : null,
                AskedAt = now
            });
            await db.SaveChangesAsync(ct);
            await Tidy(db, shop, now, ct);
            return true;
        }

        // Older than 90 days goes away for every shop; of this shop only the newest 500 stay.
        private static async Task Tidy(AppDbContext db, int tenant, DateTime now, CancellationToken ct)
        {
            var old = await db.HelpQuestions.Where(q => q.AskedAt < now.AddDays(-KeepDays)).ToListAsync(ct);
            var more = await db.HelpQuestions.Where(q => q.TenantId == tenant).OrderByDescending(q => q.AskedAt).ThenByDescending(q => q.Id).Skip(KeepPerShop).ToListAsync(ct);
            if (old.Count + more.Count == 0) return;
            db.HelpQuestions.RemoveRange(old.Concat(more).Distinct());
            await db.SaveChangesAsync(ct);
        }

        // tenant null = every shop (the platform owner).
        public static async Task<List<QuestionLine>> List(AppDbContext db, int? tenant, DateTime now, CancellationToken ct)
        {
            var from = now.AddDays(-KeepDays);
            var rows = await db.HelpQuestions.AsNoTracking().Where(q => q.AskedAt >= from && (tenant == null || q.TenantId == tenant)).ToListAsync(ct);
            return rows.GroupBy(q => SameAs(q.Text)).Select(g =>
            {
                var last = g.OrderByDescending(q => q.AskedAt).ThenByDescending(q => q.Id).First();
                string[] Most(Func<HelpQuestion, string> of) => g.GroupBy(of).OrderByDescending(x => x.Count()).ThenBy(x => x.Key, StringComparer.Ordinal).Select(x => x.Key).Where(x => x.Length > 0).Take(3).ToArray();
                return new QuestionLine(last.Text, g.Count(), g.Select(q => q.TenantId).Distinct().Count(), Most(q => q.Language), Most(q => q.Page), Most(q => q.Version), last.AnswerId, last.AskedAt);
            }).OrderByDescending(l => l.Count).ThenByDescending(l => l.LastAt).Take(MaxLines).ToList();
        }

        // The same question of every shop leaves the list, because it is answered now or is not about the software.
        public static async Task<int> Remove(AppDbContext db, string? text, CancellationToken ct)
        {
            var same = SameAs(Clean(text));
            if (same.Length == 0) return 0;
            var ids = (await db.HelpQuestions.AsNoTracking().Select(q => new { q.Id, q.Text }).ToListAsync(ct)).Where(q => SameAs(q.Text) == same).Select(q => q.Id).ToList();
            db.HelpQuestions.RemoveRange(await db.HelpQuestions.Where(q => ids.Contains(q.Id)).ToListAsync(ct));
            await db.SaveChangesAsync(ct);
            return ids.Count;
        }
    }
}
