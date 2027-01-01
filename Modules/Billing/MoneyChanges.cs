using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Help;
using POSSystem.Models;
using POSSystem.Platform;

namespace POSSystem.Billing
{
    // HELP4: money typed wrong, put right from the Help box: Cash instead of UPI on a food bill (PAYFIX1) and an expense of today
    // (EXPFIX1). The corrections themselves are the ones of the pages; here is only the card before them and the way back.
    public sealed class MoneyChanges : IHelpChange
    {
        public sealed record PaymentState(int PaymentId, string Method, decimal Amount);
        // Id: the expense that stands now.
        public sealed record ExpenseState(int Id, string Category, decimal Amount, string PaidFrom, string? Note);

        private readonly AppDbContext _db;
        private readonly BillService _bills;
        private readonly ApprovalService _approvals;
        private readonly ExpenseService _expenses;
        private readonly IDataProtectionProvider _protection;

        public MoneyChanges(AppDbContext db, BillService bills, ApprovalService approvals, ExpenseService expenses, IDataProtectionProvider protection) =>
            (_db, _bills, _approvals, _expenses, _protection) = (db, bills, approvals, expenses, protection);

        public async Task<LookFound?> FindAsync(ChangeAsk ask, CancellationToken ct)
        {
            switch (ask.Kind)
            {
                case ChangeKinds.PayMethod:
                    return ask.Look.Food ? await new BillLook(_db).FindAsync(ask.Look with { Kind = "bill", Topic = "paid" }, ct) : null;
                case ChangeKinds.Expense or ChangeKinds.RemoveExpense:
                    if (!ask.Look.Has(Capabilities.Expenses)) return null;
                    return ask.May(ChangeKinds.RolesOf(ask.Kind)) ? await ExpensesAsync(ask, ct) : LookFound.NotYours;
                default:
                    return null;
            }
        }

        // The expenses of today that were not taken back. What was typed only makes the list shorter; one that fits is meant.
        private async Task<LookFound> ExpensesAsync(ChangeAsk ask, CancellationToken ct)
        {
            var today = _db.Expenses.AsNoTracking().Where(e => e.OutletId == _db.CurrentOutletId && e.BusinessDate == ask.Look.Today);
            var rows = await today.Where(e => e.CorrectsId == null && !today.Any(c => c.CorrectsId == e.Id)).OrderByDescending(e => e.Id).ToListAsync(ct);
            if (ask.Look.Id is { } id) return new LookFound(rows.Where(e => e.Id == id).Select(ThingOf).ToList(), Sure: true);
            var fits = rows.Where(e => ask.Look.Words.All(w => $"{e.Category} {e.Note}".Contains(w, StringComparison.OrdinalIgnoreCase)) && (ask.Was is null || e.Amount == ask.Was)).ToList();
            var asked = ask.Look.Words.Count > 0 || ask.Was is not null;
            return new LookFound((fits.Count > 0 ? fits : rows).Take(LookKinds.Most + 1).Select(ThingOf).ToList(), Sure: asked && fits.Count == 1);
        }

        private static LookThing ThingOf(Expense e) => new("expense", e.Id, string.IsNullOrEmpty(e.Note) ? e.Category : $"{e.Category}: {e.Note}", Total: e.Amount, At: e.At);

        public async Task<ChangePlan?> PlanAsync(LookThing thing, ChangeAsk ask, CancellationToken ct)
        {
            if (thing.Kind == "bill" && ask.Kind == ChangeKinds.PayMethod) return await PayAsync(thing, ask, Method(ask.To), ct);
            if (thing.Kind != "expense" || ask.Kind is not (ChangeKinds.Expense or ChangeKinds.RemoveExpense)) return null;
            await ChangeState.HoldAsync<Expense>(_db, thing.Id, ct);
            var old = await _db.Expenses.AsNoTracking().FirstOrDefaultAsync(e => e.Id == thing.Id && e.OutletId == _db.CurrentOutletId, ct);
            if (old is null) return null;
            if (ask.Kind == ChangeKinds.RemoveExpense) return Correct(thing, old, null, ask.Reason);
            if (ask.Value is not { } value || value <= 0 || value > ExpenseService.MaxExpense) return ChangePlan.No(thing, "expenseRange", amount: ExpenseService.MaxExpense);
            var amount = Math.Round(value, 2);
            return amount == old.Amount ? ChangePlan.No(thing, "same") : Correct(thing, old, new ExpenseRequest(old.Category, amount, old.PaidFrom.ToString(), old.Note), ask.Reason);
        }

        public async Task<ChangePlan?> PlanUndoAsync(ChangeMade made, ChangeAsk ask, CancellationToken ct)
        {
            if (made.ThingKind == "bill" && made.Kind == ChangeKinds.PayMethod)
            {
                var before = ChangeState.Read<PaymentState>(made.Before);
                return await PayAsync(new LookThing("bill", made.ThingId, made.ThingName), ask with { Line = before.PaymentId }, Enum.Parse<PaymentMethod>(before.Method), ct);
            }
            if (made.ThingKind != "expense") return null;
            var (was, now) = (ChangeState.Read<ExpenseState>(made.Before), ChangeState.Read<ExpenseState>(made.After));
            await ChangeState.HoldAsync<Expense>(_db, now.Id, ct);
            var old = await _db.Expenses.AsNoTracking().FirstOrDefaultAsync(e => e.Id == now.Id && e.OutletId == _db.CurrentOutletId, ct);
            if (old is null) return null;
            var thing = ThingOf(old);
            if (old.BusinessDate != ask.Look.Today) return ChangePlan.No(thing, "expenseDay", page: "/expenses");
            if (await _db.Expenses.AnyAsync(e => e.CorrectsId == old.Id, ct)) return ChangePlan.No(thing, "changedAgain", page: "/expenses");
            return Correct(thing, old, new ExpenseRequest(was.Category, was.Amount, was.PaidFrom, was.Note), "Undo", needsReason: false);
        }

        private static PaymentMethod? Method(string? to) => to?.ToLowerInvariant() switch { "upi" => PaymentMethod.Upi, "cash" => PaymentMethod.Cash, _ => null };

        private async Task<ChangePlan?> PayAsync(LookThing thing, ChangeAsk ask, PaymentMethod? to, CancellationToken ct)
        {
            var bill = await _db.Bills.AsNoTracking().Include(b => b.Payments).FirstOrDefaultAsync(b => b.Id == thing.Id && b.OutletId == _db.CurrentOutletId, ct);
            if (bill is null || to is null) return null;
            if (bill.Status == BillStatus.Void || bill.CreditedAt is not null) return ChangePlan.No(thing, "billGone");
            var from = to == PaymentMethod.Upi ? PaymentMethod.Cash : PaymentMethod.Upi;
            var fits = bill.Payments.Where(p => p.Method == from && (ask.Line is null || p.Id == ask.Line)).OrderBy(p => p.Id).ToList();
            if (fits.Count == 0) return ChangePlan.No(thing, from == PaymentMethod.Cash ? "noCash" : "noUpi", page: "/orders");
            if (fits.Count > 1) return new ChangePlan { Thing = thing, Choices = fits.Select(p => new LookThing("line", p.Id, p.Method == PaymentMethod.Upi ? "UPI" : "Cash", Total: p.Amount, At: p.ReceivedAt)).ToList() };
            var payment = fits[0];
            var outlet = await _db.Outlets.AsNoTracking().FirstAsync(o => o.Id == bill.OutletId, ct);
            if (BusinessClock.BusinessDate(payment.ReceivedAt, outlet.TimeZone, outlet.BusinessDayStartHour) != ask.Look.Today) return ChangePlan.No(thing, "payDay");
            return new ChangePlan
            {
                Thing = thing with { Total = payment.Amount, At = payment.ReceivedAt }, NeedsPin = !(ask.User.IsInRole("admin") || ask.User.IsInRole("manager")), Also = new[] { "sameAmount", "drawerChanges" },
                Lines = new[] { ChangeLine.Word("paid", from.ToString().ToLowerInvariant(), to.Value.ToString().ToLowerInvariant()) },
                Before = ChangeState.Write(new PaymentState(payment.Id, from.ToString(), payment.Amount)), After = ChangeState.Write(new PaymentState(payment.Id, to.Value.ToString(), payment.Amount)),
                Run = async pin =>
                {
                    var answer = await PaymentFix.ChangeAsync(bill.Id, payment.Id, new PaymentMethodRequest(to.ToString(), bill.Version, pin), ask.User, _db, _bills, _approvals, _protection);
                    return ChangeRun.Of(answer, _db.PaymentChanges.Local.OrderByDescending(c => c.Id).FirstOrDefault()?.ApprovedBy);
                }
            };
        }

        // Expense null: it did not happen at all. Then the way back is to enter it again.
        private ChangePlan Correct(LookThing thing, Expense old, ExpenseRequest? right, string? reason, bool needsReason = true) => new()
        {
            Thing = thing, Needs = needsReason ? new[] { "reason" } : Array.Empty<string>(), WayBack = right is not null, Lines = new[] { ChangeLine.Money("amount", old.Amount, right?.Amount ?? 0m) },
            Also = old.PaidFrom == ExpensePaidFrom.Till ? new[] { "bothLines", "drawerChanges" } : new[] { "bothLines" }, Before = ChangeState.Write(StateOf(old)), After = ChangeState.Write(StateOf(old)),
            Run = async _ =>
            {
                try
                {
                    var made = await _expenses.Correct(old.Id, new ExpenseCorrectionRequest(ChangeState.Cut(reason, 60), right));
                    return new ChangeRun(null, After: ChangeState.Write(StateOf(made ?? old)));
                }
                catch (Exception e) when (e is ArgumentException or KeyNotFoundException or InvalidOperationException)
                {
                    return new ChangeRun(Results.BadRequest(new { message = e.Message }));
                }
            }
        };

        private static ExpenseState StateOf(Expense e) => new(e.Id, e.Category, e.Amount, e.PaidFrom.ToString(), e.Note);
    }
}
