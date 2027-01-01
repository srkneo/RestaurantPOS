using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using POSSystem.Data;
using POSSystem.Help;
using POSSystem.Models;
using POSSystem.Platform;

namespace POSSystem.Retail
{
    // HELP4: money typed wrong at the grocery counter, put right from the Help box: Cash instead of UPI (PAYFIX1), a khata payment
    // (KHFIX1), a supplier bill (SUPFIX1), cash in and out of the drawer (GCASH1). The corrections are the ones of the pages.
    public sealed class RetailMoneyChanges : IHelpChange
    {
        public sealed record PaidState(decimal Cash, decimal Upi);
        public sealed record MoneyState(decimal Amount);

        private readonly AppDbContext _db;
        private readonly UserManager<AppUser> _users;
        private readonly IMemoryCache _cache;

        public RetailMoneyChanges(AppDbContext db, UserManager<AppUser> users, IMemoryCache cache) => (_db, _users, _cache) = (db, users, cache);

        public async Task<LookFound?> FindAsync(ChangeAsk ask, CancellationToken ct)
        {
            if (!ask.Look.Has(Capabilities.Retail)) return null;
            if (ask.Kind == ChangeKinds.PayMethod) return await new RetailLook(_db).FindAsync(ask.Look with { Kind = "sale", Topic = "paid" }, ct);
            if (ask.Kind is not (ChangeKinds.TakeBackKhata or ChangeKinds.CancelPurchase or ChangeKinds.CashIn or ChangeKinds.CashOut)) return null;
            if (!ask.May(ChangeKinds.RolesOf(ask.Kind))) return LookFound.NotYours;
            if (ask.Kind == ChangeKinds.TakeBackKhata) return await KhataAsync(ask, ct);
            if (ask.Kind == ChangeKinds.CancelPurchase) return await PurchasesAsync(ask, ct);
            var shift = await RetailShifts.OpenShiftAsync(_db, ask.User);
            return shift is null ? LookFound.Nothing : new LookFound(new[] { new LookThing("drawer", shift.Id, shift.UserName, At: shift.OpenedAt) }, Sure: true);
        }

        // Payments that were not taken back, newest first. Only a name or an amount that fits one payment alone is sure.
        private async Task<LookFound> KhataAsync(ChangeAsk ask, CancellationToken ct)
        {
            var all = _db.RetailKhataEntries.AsNoTracking().Where(e => e.OutletId == _db.CurrentOutletId && e.Kind == RetailKhataEntry.Payment);
            var open = all.Where(e => e.CorrectsId == null && !_db.RetailKhataEntries.Any(c => c.CorrectsId == e.Id))
                .Join(_db.RetailCustomers.AsNoTracking(), e => e.RetailCustomerId, c => c.Id, (e, c) => new { e.Id, e.Amount, e.CreatedAt, c.Name });
            if (ask.Look.Id is { } id) return new LookFound((await open.Where(e => e.Id == id).ToListAsync(ct)).Select(e => new LookThing("khata", e.Id, e.Name, Total: e.Amount, At: e.CreatedAt)).ToList(), Sure: true);
            foreach (var word in ask.Look.Words) open = open.Where(e => e.Name.ToLower().Contains(word));
            if (ask.Was is { } was) open = open.Where(e => e.Amount == was);
            var found = (await open.OrderByDescending(e => e.Id).Take(LookKinds.Most + 1).ToListAsync(ct)).Select(e => new LookThing("khata", e.Id, e.Name, Total: e.Amount, At: e.CreatedAt)).ToList();
            return new LookFound(found, Sure: found.Count == 1 && (ask.Look.Words.Count > 0 || ask.Was is not null));
        }

        private async Task<LookFound> PurchasesAsync(ChangeAsk ask, CancellationToken ct)
        {
            var bills = _db.RetailPurchases.AsNoTracking().Where(p => p.OutletId == _db.CurrentOutletId && p.CancelledAt == null);
            if (ask.Look.Id is { } id) bills = bills.Where(p => p.Id == id);
            if (ask.Look.Number is { } number) bills = bills.Where(p => p.BillNo.ToLower() == number.ToLower());
            foreach (var word in ask.Look.Words) bills = bills.Where(p => p.Supplier.ToLower().Contains(word) || p.BillNo.ToLower() == word);
            var found = (await bills.OrderByDescending(p => p.Id).Take(LookKinds.Most + 1).Select(p => new { p.Id, p.Supplier, p.BillNo, p.Total, p.CreatedAt }).ToListAsync(ct))
                .Select(p => new LookThing("purchase", p.Id, $"{p.BillNo}, {p.Supplier}", Total: p.Total, At: p.CreatedAt)).ToList();
            return new LookFound(found, Sure: found.Count == 1 && (ask.Look.Id is not null || ask.Look.Number is not null || ask.Look.Words.Count > 0));
        }

        public async Task<ChangePlan?> PlanAsync(LookThing thing, ChangeAsk ask, CancellationToken ct) => (thing.Kind, ask.Kind) switch
        {
            ("sale", ChangeKinds.PayMethod) => await PayAsync(thing, ask, ask.To?.ToLowerInvariant(), ct),
            ("khata", ChangeKinds.TakeBackKhata) => await TakeBackAsync(thing, ask, ct),
            ("purchase", ChangeKinds.CancelPurchase) => await CancelAsync(thing, ask, ct),
            ("drawer", ChangeKinds.CashIn or ChangeKinds.CashOut) => await CashAsync(thing, ask, ask.Kind == ChangeKinds.CashIn, ask.Value, ask.Reason),
            _ => null
        };

        public async Task<ChangePlan?> PlanUndoAsync(ChangeMade made, ChangeAsk ask, CancellationToken ct)
        {
            if (made.ThingKind == "sale" && made.Kind == ChangeKinds.PayMethod)
            {
                var before = ChangeState.Read<PaidState>(made.Before);
                return await PayAsync(new LookThing("sale", made.ThingId, made.ThingName), ask, before.Cash > 0 ? "cash" : "upi", ct);
            }
            if (made.ThingKind != "drawer") return null;
            var thing = new LookThing("drawer", made.ThingId, made.ThingName);
            // The drawer of a closed shift was counted; and nobody moves cash in the drawer of another person.
            if ((await RetailShifts.OpenShiftAsync(_db, ask.User))?.Id != made.ThingId) return ChangePlan.No(thing, "shiftOver", page: "/retail/shifts");
            var amount = Math.Abs(ChangeState.Read<MoneyState>(made.After).Amount - ChangeState.Read<MoneyState>(made.Before).Amount);
            return await CashAsync(thing, ask, made.Kind == ChangeKinds.CashOut, amount, "Undo", needsReason: false);
        }

        private async Task<ChangePlan?> PayAsync(LookThing thing, ChangeAsk ask, string? to, CancellationToken ct)
        {
            await ChangeState.HoldAsync<RetailSale>(_db, thing.Id, ct);
            var sale = await _db.RetailSales.AsNoTracking().FirstOrDefaultAsync(s => s.Id == thing.Id && s.OutletId == _db.CurrentOutletId && s.Status == RetailSale.Paid, ct);
            if (sale is null || to is not ("cash" or "upi")) return null;
            var now = new PaidState(sale.Cash - sale.Change, sale.Upi);
            var amount = to == "upi" ? now.Cash : now.Upi;
            if (amount <= 0) return ChangePlan.No(thing, to == "upi" ? "noCash" : "noUpi", page: "/retail/billing");
            var outlet = await _db.Outlets.AsNoTracking().FirstAsync(o => o.Id == sale.OutletId, ct);
            if (sale.PaidAt is not { } paidAt || BusinessClock.BusinessDate(paidAt, outlet.TimeZone, outlet.BusinessDayStartHour) != ask.Look.Today) return ChangePlan.No(thing, "payDay");
            if (await _db.RetailReturns.AnyAsync(r => r.RetailSaleId == sale.Id, ct)) return ChangePlan.No(thing, "someReturned");
            if (sale.RetailShiftId is { } shift && await _db.RetailShifts.AnyAsync(s => s.Id == shift && s.ClosedAt != null, ct)) return ChangePlan.No(thing, "shiftCounted");
            return new ChangePlan
            {
                Thing = thing with { Total = sale.Total, At = paidAt }, NeedsPin = !RetailApprovals.IsKeeper(ask.User), Also = new[] { "sameAmount", "drawerChanges" },
                // Paid half in cash and half by UPI: afterwards all of it is on one side, and the halves can not come back from here.
                WayBack = now.Cash == 0 || now.Upi == 0,
                Lines = new[] { ChangeLine.Money("cash", now.Cash, to == "cash" ? now.Cash + now.Upi : 0m), ChangeLine.Money("upi", now.Upi, to == "upi" ? now.Cash + now.Upi : 0m) },
                Before = ChangeState.Write(now), After = ChangeState.Write(to == "upi" ? new PaidState(0m, now.Cash + now.Upi) : new PaidState(now.Cash + now.Upi, 0m)),
                Run = async pin => ChangeRun.Of(await RetailPaymentFix.ChangeAsync(sale.Id, to, pin, _db, _users, _cache, ask.User), _db.PaymentChanges.Local.OrderByDescending(c => c.Id).FirstOrDefault()?.ApprovedBy)
            };
        }

        private async Task<ChangePlan?> TakeBackAsync(LookThing thing, ChangeAsk ask, CancellationToken ct)
        {
            await ChangeState.HoldAsync<RetailKhataEntry>(_db, thing.Id, ct);
            var payment = await _db.RetailKhataEntries.AsNoTracking().FirstOrDefaultAsync(e => e.Id == thing.Id && e.Kind == RetailKhataEntry.Payment && e.CorrectsId == null, ct);
            if (payment is null || await _db.RetailKhataEntries.AnyAsync(e => e.CorrectsId == thing.Id, ct)) return null;
            var owes = (await RetailKhataBook.BalancesAsync(_db, new[] { payment.RetailCustomerId })).GetValueOrDefault(payment.RetailCustomerId);
            return Once(thing, new[] { ChangeLine.Money("owes", owes, owes + payment.Amount) }, new[] { "bothLines", "drawerChanges" }, new MoneyState(owes), new MoneyState(owes + payment.Amount),
                async () => await RetailKhataBook.TakeBackAsync(payment.Id, new RetailKhataTakeBackRequest(ChangeState.Cut(ask.Reason, 80)), _db));
        }

        private async Task<ChangePlan?> CancelAsync(LookThing thing, ChangeAsk ask, CancellationToken ct)
        {
            await ChangeState.HoldAsync<RetailPurchase>(_db, thing.Id, ct);
            var bill = await _db.RetailPurchases.AsNoTracking().FirstOrDefaultAsync(p => p.Id == thing.Id && p.OutletId == _db.CurrentOutletId, ct);
            if (bill is not { CancelledAt: null }) return null;
            if (bill.RetailPurchaseOrderId is not null) return ChangePlan.No(thing, "fromOrder", page: "/retail/stock");
            return Once(thing, new[] { ChangeLine.Word("bill", "valid", "cancelled"), ChangeLine.Money("amount", bill.Total, 0m) }, new[] { "stockGoesOut", "costBack", "billStays" }, new MoneyState(bill.Total), new MoneyState(0m),
                async () => await RetailPurchaseCancel.CancelAsync(bill.Id, new RetailPurchaseCancelRequest(ChangeState.Cut(ask.Reason, 80)), _db, ask.User));
        }

        // A correction without a way back from here: the right line is typed again on its page.
        private static ChangePlan Once(LookThing thing, IReadOnlyList<ChangeLine> lines, IReadOnlyList<string> also, MoneyState before, MoneyState after, Func<Task<Microsoft.AspNetCore.Http.IResult>> correct) => new()
        {
            Thing = thing, Lines = lines, Also = also, Needs = new[] { "reason" }, WayBack = false, Before = ChangeState.Write(before), After = ChangeState.Write(after), Run = async _ => ChangeRun.Of(await correct())
        };

        private async Task<ChangePlan> CashAsync(LookThing thing, ChangeAsk ask, bool cashIn, decimal? value, string? reason, bool needsReason = true)
        {
            if (value is not { } amount || amount <= 0 || amount > RetailCashDrawer.MaxAmount || decimal.Round(amount, 2) != amount) return ChangePlan.No(thing, "expenseRange", amount: RetailCashDrawer.MaxAmount);
            var shift = await RetailShifts.OpenShiftAsync(_db, ask.User);
            if (shift is null) return ChangePlan.No(thing, "shiftOver", page: "/retail/shifts");
            var held = (await RetailShifts.ReportAsync(_db, shift)).ExpectedCash;
            if (!cashIn && amount > held) return ChangePlan.No(thing, "drawerLow", amount: held);
            return new ChangePlan
            {
                Thing = thing, Needs = needsReason ? new[] { "reason" } : Array.Empty<string>(), Also = new[] { "shiftReport" }, Lines = new[] { ChangeLine.Money("drawer", held, cashIn ? held + amount : held - amount) },
                Before = ChangeState.Write(new MoneyState(held)), After = ChangeState.Write(new MoneyState(cashIn ? held + amount : held - amount)),
                Run = async _ => ChangeRun.Of(await RetailCashDrawer.MoveAsync(new RetailCashMoveRequest(cashIn ? RetailCashMove.In : RetailCashMove.Out, amount, ChangeState.Cut(reason, 100)), _db, ask.User))
            };
        }
    }
}
