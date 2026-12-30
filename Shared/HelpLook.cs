using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Help
{
    // HELP3: the Help box looks something up ("is bill 120 paid?"). It only reads. Each module answers for its own things through
    // IHelpLook, so no module reads the tables of another one. The app finds every IHelpLook by itself; nothing is registered.
    //
    // Kind: what is asked about (LookKinds). Topic: what the person wants to know first (state, why, who, paid, discount, price, stock).
    public sealed record LookAsk(string Kind, string Topic, ClaimsPrincipal User, Func<string, bool> Has, DateOnly Today)
    {
        public int? Id { get; init; }
        public string? Number { get; init; }
        // The mobile number of a guest, or its last digits: only digits.
        public string? Phone { get; init; }
        public string? Table { get; init; }
        public string? Name { get; init; }
        public DateOnly? Day { get; init; }

        public bool May(params string[] roles) => roles.Any(User.IsInRole);
        // A shop that sells from the menu; a grocery shop without tables and stock items has no food orders (the menu uses the same rule).
        public bool Food => !Has("retail") || Has("tables") || Has("stock");
        public int? Count => int.TryParse(Number, out var n) && n > 0 ? n : null;
        public IReadOnlyList<string> Words => (Name ?? "").ToLowerInvariant().Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Take(6).ToList();
    }

    // One order, bill, table or product that fits. Name is its number or its name.
    public sealed record LookThing(string Kind, int Id, string Name, string? Table = null, string? Who = null, decimal? Total = null, DateTime? At = null, DateOnly? Day = null);

    // One line of the answer. The words are in the client (helpLook.<key>), in the language on the screen; what staff typed stays as typed.
    public sealed record LookFact(string Key, string Topics, DateTime? At = null, string? By = null, decimal? Amount = null, decimal? Count = null, string? Text = null, string? Reason = null);

    // Sure: exactly what was asked for. Not sure (no number, another day): the box asks which one. Last: the newest number there is.
    public sealed record LookFound(IReadOnlyList<LookThing> Things, bool Sure = false, string? Last = null)
    {
        public static readonly LookFound Nothing = new(Array.Empty<LookThing>());
        // This role may not see it.
        public static readonly LookFound NotYours = new(Array.Empty<LookThing>());
    }

    // Also: another thing that belongs to the answer, like the order on a table.
    public sealed record LookTold(IReadOnlyList<LookFact> Facts, LookThing? Also = null);

    public static class LookKinds
    {
        // Asked about one thing, or a list (the bills on hold, not paid, taken off; the orders that are open).
        public static readonly string[] One = { "order", "bill", "table", "item" };
        public static readonly string[] Lists = { "held", "unpaid", "open", "removed" };
        // The kinds of a thing that was chosen from a list.
        public static readonly string[] Things = { "order", "bill", "sale", "table", "dish", "ingredient", "product", "held" };
        public static readonly string[] Topics = { "state", "why", "who", "paid", "discount", "price", "stock" };
        public const int Most = 8;
    }

    public interface IHelpLook
    {
        // null = not a question for this module, or not a feature of this shop.
        Task<LookFound?> FindAsync(LookAsk ask, CancellationToken ct);
        // null = nothing to say about this thing.
        Task<LookTold?> TellAsync(LookThing thing, LookAsk ask, CancellationToken ct);
    }

    public static class LookNames
    {
        public static string Few(IEnumerable<string> all)
        {
            var list = all.ToList();
            return string.Join(", ", list.Take(LookKinds.Most)) + (list.Count > LookKinds.Most ? ", ..." : "");
        }

        // Everything that has the typed words. One hit, or one with exactly this name, is meant; more than one: the box asks which one.
        public static LookFound Best(IReadOnlyList<LookThing> found, LookAsk ask)
        {
            var typed = string.Join(' ', ask.Words);
            var same = found.Where(t => string.Equals(t.Name.Trim(), typed, StringComparison.OrdinalIgnoreCase) || string.Equals(t.Who?.Trim(), typed, StringComparison.OrdinalIgnoreCase)).ToList();
            return same.Count == 1 ? new LookFound(same, Sure: true) : new LookFound(found, Sure: found.Count == 1);
        }
    }

    public static class HelpPeople
    {
        // The name of the person behind an id, as staff know it; a support session is never shown as one of their own people.
        public static async Task<string?> NameAsync(AppDbContext db, string? userId, CancellationToken ct)
        {
            if (string.IsNullOrEmpty(userId)) return null;
            var person = await db.Users.IgnoreQueryFilters().AsNoTracking().Where(u => u.Id == userId).Select(u => new { u.DisplayName, u.Email, u.IsSupport }).FirstOrDefaultAsync(ct);
            return person is null ? null : person.IsSupport ? "Support" : string.IsNullOrWhiteSpace(person.DisplayName) ? person.Email : person.DisplayName.Trim();
        }
    }

    public static class PaymentLook
    {
        // PAYFIX1: "Cash became UPI" on a paid bill, food and grocery. Who allowed it is in the activity log, so only the owner gets the name.
        public static async Task<IReadOnlyList<LookFact>> ChangedAsync(AppDbContext db, string kind, int billId, LookAsk ask, CancellationToken ct) =>
            (await db.PaymentChanges.AsNoTracking().Where(c => c.OutletId == db.CurrentOutletId && c.Kind == kind && c.DocumentId == billId).OrderBy(c => c.Id).ToListAsync(ct))
                .Select(c => new LookFact((c.ToUpi ? "pay.toUpi" : "pay.toCash") + (ask.May("admin") && c.ApprovedBy.Length > 0 ? "By" : ""), "money paid", At: c.At, By: ask.May("admin") && c.ApprovedBy.Length > 0 ? c.ApprovedBy : null, Amount: c.Amount)).ToList();
    }
}
