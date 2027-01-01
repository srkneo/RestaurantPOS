using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;

namespace POSSystem.Help
{
    // HELP4: the Help box changes something, after a card and a Yes. Each module makes the plan of its own changes through
    // IHelpChange; the same code shows the card, asks again on Yes, writes the log and undoes (HelpChangeEndpoints).
    // Money that was typed wrong goes through the corrections of the app itself (PAYFIX1, EXPFIX1, KHFIX1, SUPFIX1, GCASH1): the old line
    // stays. Never: the items or the total of a bill, the amount of a payment, refunds, tax, staff, passwords, many at once.
    public static class ChangeKinds
    {
        public const string CancelOrder = "order-cancel";
        public const string MoveOrder = "order-move";
        public const string Quantity = "order-quantity";
        public const string Price = "price";
        public const string SoldOut = "soldout";
        public const string Available = "available";
        public const string Remove = "remove";
        public const string Stock = "stock";
        public const string RemoveHeld = "held-remove";
        // The corrections.
        public const string PayMethod = "pay-method";
        public const string Expense = "expense";
        public const string RemoveExpense = "expense-remove";
        public const string TakeBackKhata = "khata-takeback";
        public const string CancelPurchase = "purchase-cancel";
        public const string CashIn = "cash-in";
        public const string CashOut = "cash-out";
        public static readonly string[] All =
        {
            CancelOrder, MoveOrder, Quantity, Price, SoldOut, Available, Remove, Stock, RemoveHeld, PayMethod, Expense, RemoveExpense, TakeBackKhata, CancelPurchase, CashIn, CashOut
        };

        // The same people as on the page where it is done without the Help box; also for Undo.
        public static string[] RolesOf(string kind) => kind switch
        {
            MoveOrder or Quantity => new[] { "admin", "manager", "cashier", "waiter" },
            CancelOrder or RemoveHeld or PayMethod or Expense or RemoveExpense or CashIn or CashOut => new[] { "admin", "manager", "cashier" },
            _ => new[] { "admin", "manager" }
        };

        // Orders and food bills stop when the subscription has ended, as on their pages (AuthSetup).
        public static bool Sells(string kind, string? thingKind) => kind is CancelOrder or MoveOrder or Quantity || (kind == PayMethod && thingKind == "bill");
    }

    // What the person typed, read by our own rules in the client. Look finds the thing; the rest is the wish.
    // Line: the dish on the order (its row), after "which one do you mean?". To: the other table. Value: a price or a quantity.
    public sealed record ChangeAsk(string Kind, LookAsk Look)
    {
        public string? ThingKind { get; init; }
        public decimal? Value { get; init; }
        // The amount as it is now ("from 150 to 50"); it only helps to find the right line.
        public decimal? Was { get; init; }
        public string? To { get; init; }
        public int? Line { get; init; }
        public string? Reason { get; init; }

        public ClaimsPrincipal User => Look.User;
        public bool May(params string[] roles) => Look.May(roles);
    }

    // One line of the card: now -> after. Type: money, count, text, or word (helpChange.word.<value> in the client).
    public sealed record ChangeLine(string Key, string Type, string? Before, string? After, string? Name = null)
    {
        public static ChangeLine Money(string key, decimal before, decimal after) => new(key, "money", Text(before), Text(after));
        public static ChangeLine Count(string key, decimal before, decimal after, string? name = null) => new(key, "count", Text(before), Text(after), name);
        public static ChangeLine Word(string key, string before, string after) => new(key, "word", before, after);
        private static string Text(decimal value) => value.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture);
    }

    // Why it is not done (helpChange.no.<key>) and what to do instead; Page opens the normal window for it.
    public sealed record ChangeRefusal(string Key, string? Text = null, decimal? Amount = null, string? Page = null);

    public sealed record ChangeOption(string Id, string Name);

    // A change that was worked out from the real data and is not made yet. Before and After are the whole state of the thing for the log.
    public sealed class ChangePlan
    {
        public required LookThing Thing { get; init; }
        public IReadOnlyList<ChangeLine> Lines { get; init; } = Array.Empty<ChangeLine>();
        // What else happens (helpChange.also.<key>), like "the kitchen sees that it is cancelled".
        public IReadOnlyList<string> Also { get; init; } = Array.Empty<string>();
        public ChangeRefusal? Refusal { get; init; }
        // More than one dish of the order fits: the person picks, we never guess.
        public IReadOnlyList<LookThing> Choices { get; init; } = Array.Empty<LookThing>();
        // Asked before Yes: "reason", or "table" with Options to choose from.
        public IReadOnlyList<string> Needs { get; init; } = Array.Empty<string>();
        public IReadOnlyList<ChangeOption> Options { get; init; } = Array.Empty<ChangeOption>();
        public bool NeedsPin { get; init; }
        public string Before { get; init; } = "{}";
        public string After { get; init; } = "{}";
        // Changes the rows that were read; the caller saves them together with the log.
        public Action Make { get; init; } = () => { };
        // Who allows it when a manager PIN is needed: the name, or the refusal to send back.
        public Func<string?, Task<(string? ApprovedBy, IResult? Problem)>>? Approve { get; init; }
        // Instead of Make and Approve: the correction of the app itself, which checks, asks for the PIN, writes its own log and saves.
        public Func<string?, Task<ChangeRun>>? Run { get; init; }
        // False: there is no way back from here. The card says so before Yes (helpChange.noWay.<kind>).
        public bool WayBack { get; init; } = true;
        // After the save: tells the kitchen and the other tills.
        public Func<Task> Tell { get; init; } = () => Task.CompletedTask;

        public static ChangePlan No(LookThing thing, string key, string? text = null, decimal? amount = null, string? page = null) => new() { Thing = thing, Refusal = new ChangeRefusal(key, text, amount, page) };

        // The state that the card was made from. On Yes it must still be the same, else something changed meanwhile and the card is shown
        // new. The reason, the PIN and the chosen table are typed on the card, so they are not part of it.
        public string Stamp => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"{Thing.Kind}|{Thing.Id}|{Before}|{string.Join(',', Needs)}")))[..32];
    }

    // What a correction answered: the refusal to send back, who allowed it, and the state after it (when an id is only known then).
    public sealed record ChangeRun(IResult? Problem, string? ApprovedBy = null, string? After = null)
    {
        // The corrections answer as their addresses do; everything from 400 on is a refusal.
        public static ChangeRun Of(IResult answer, string? approvedBy = null) => answer is IStatusCodeHttpResult { StatusCode: >= 400 } ? new ChangeRun(answer) : new ChangeRun(null, approvedBy);
    }

    // A line of the log, as its module needs it to undo the change.
    public sealed record ChangeMade(string Kind, string ThingKind, int ThingId, string ThingName, string Before, string After, DateTime At);

    public interface IHelpChange
    {
        // null = not a change of this module, or not a feature of this shop.
        Task<LookFound?> FindAsync(ChangeAsk ask, CancellationToken ct);
        // The row is locked while a transaction is open, so what the plan says is still true when it is saved.
        // null = the thing is gone, or it belongs to another module.
        Task<ChangePlan?> PlanAsync(LookThing thing, ChangeAsk ask, CancellationToken ct);
        // The way back. Refused (Key "changedAgain", "dayOver" ...) when something came in between.
        Task<ChangePlan?> PlanUndoAsync(ChangeMade made, ChangeAsk ask, CancellationToken ct);
    }

    public static class PriceRules
    {
        // A price that becomes three times as high or a third is often a slip ("2200" for "220"): the card says so.
        public static string[] Also(decimal before, decimal after, params string[] always) =>
            before > 0 && (after >= before * 3 || after <= before / 3) ? always.Prepend("bigStep").ToArray() : always;
    }

    public static class ChangeState
    {
        private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

        public static string Write<T>(T state) => JsonSerializer.Serialize(state, Json);
        public static T Read<T>(string json) => JsonSerializer.Deserialize<T>(json, Json)!;
        // PostgreSQL keeps jsonb in its own order and a price with two places, so the values are compared and not the text.
        public static bool Same<T>(string json, T now) => JsonElement.DeepEquals(JsonSerializer.SerializeToElement(Read<T>(json), Json), JsonSerializer.SerializeToElement(now, Json));

        // Holds the row until the transaction ends. Without a transaction (the card is only shown) nothing is locked.
        public static async Task HoldAsync<T>(AppDbContext db, int id, CancellationToken ct) where T : class
        {
            if (!db.Database.IsRelational() || db.Database.CurrentTransaction is null) return;
            var type = db.Model.FindEntityType(typeof(T))!;
            // The name of the table comes from our own model, never from the outside.
#pragma warning disable EF1002
            await db.Database.ExecuteSqlRawAsync($"SELECT 1 FROM \"{type.GetSchema() ?? "public"}\".\"{type.GetTableName()}\" WHERE \"Id\" = {{0}} FOR UPDATE", new object[] { id }, ct);
#pragma warning restore EF1002
        }

        public static string? Cut(string? text, int length) => string.IsNullOrWhiteSpace(text) ? null : text.Trim() is var t && t.Length > length ? t[..length] : t;
        public static LookThing Named(string kind, int id, string name) => new(kind, id, name);
    }
}
