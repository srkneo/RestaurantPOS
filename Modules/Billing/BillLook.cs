using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Help;
using POSSystem.Models;

namespace POSSystem.Billing
{
    // HELP3: bills for the Help box. Only who may open a bill (owner, manager, cashier) sees its number and money; everybody else
    // learns about an order only if it is billed and paid, as on the Tables screen.
    public sealed class BillLook : IHelpLook
    {
        private const string Allowed = "allowed by ";
        private static readonly string[] Till = { "cashier", "manager", "admin" };
        private readonly AppDbContext _db;

        public BillLook(AppDbContext db) => _db = db;

        public async Task<LookFound?> FindAsync(LookAsk ask, CancellationToken ct)
        {
            if (!ask.Food || ask.Kind is not ("bill" or "unpaid")) return null;
            if (!ask.May(Till)) return LookFound.NotYours;
            var bills = _db.Bills.AsNoTracking().Where(b => b.OutletId == _db.CurrentOutletId);
            if (ask.Id is { } id) return new LookFound(await ListAsync(bills.Where(b => b.Id == id), ct), Sure: true);
            var day = ask.Day ?? ask.Today;
            var ofDay = bills.Where(b => b.BusinessDate == day);
            if (ask.Kind == "unpaid") return new LookFound(await ListAsync(ofDay.Where(b => b.Status == BillStatus.Unpaid && b.DueCustomerId == null).OrderBy(b => b.Id), ct));
            // By the guest's mobile number, of any day: with "+" the finder never takes it for a bill number.
            if (ask.Phone is { } phone)
            {
                var guest = await ListAsync(BillFinder.Fitting(bills, "+" + phone).OrderByDescending(b => b.Id), ct);
                return new LookFound(guest, Sure: guest.Count == 1);
            }
            if (ask.Number is { } asked)
            {
                var whole = asked.Trim().ToUpperInvariant();
                if (whole.Contains('/')) return new LookFound(await ListAsync(bills.Where(b => b.InvoiceNumber.ToUpper() == whole), ct), Sure: true);
                // Bill numbers start again on 1 April: the bill of this year is meant, an older one is only offered.
                var year = BillNumbers.FinancialYearOf(ask.Today);
                var last = await bills.Where(b => b.FinancialYear == year).MaxAsync(b => (int?)b.Sequence, ct);
                if (ask.Count is not { } number) return new LookFound(Array.Empty<LookThing>(), Last: last?.ToString());
                var same = bills.Where(b => b.Sequence == number);
                var hit = await ListAsync(same.Where(b => b.FinancialYear == year), ct);
                return hit.Count > 0 ? new LookFound(hit, Sure: true) : new LookFound(await ListAsync(same.OrderByDescending(b => b.FinancialYear), ct), Last: last?.ToString());
            }
            if (ask.Topic == "why") ofDay = ofDay.Where(b => b.Status == BillStatus.Void || b.CreditedAt != null);
            if (ask.Topic == "discount") ofDay = ofDay.Where(b => b.Discount > 0);
            return new LookFound(await ListAsync(ofDay.OrderByDescending(b => b.Id), ct));
        }

        public async Task<LookTold?> TellAsync(LookThing thing, LookAsk ask, CancellationToken ct)
        {
            if (thing.Kind is not ("bill" or "order")) return null;
            var bills = _db.Bills.AsNoTracking().Include(b => b.Payments).Include(b => b.Lines).Where(b => b.OutletId == _db.CurrentOutletId);
            var bill = thing.Kind == "bill" ? await bills.FirstOrDefaultAsync(b => b.Id == thing.Id, ct)
                : await bills.Where(b => b.KitchenOrderId == thing.Id).OrderBy(b => b.Status == BillStatus.Void).ThenByDescending(b => b.Id).FirstOrDefaultAsync(ct);
            if (bill is null) return thing.Kind == "order" ? new LookTold(new[] { new LookFact("order.noBill", "paid") }) : null;
            if (!ask.May(Till))
                return new LookTold(new[] { new LookFact(bill.Status switch { BillStatus.Paid => "order.paid", BillStatus.Void => "order.noBill", _ => bill.DueCustomerId is null ? "order.notPaid" : "order.paid" }, "paid") });
            var facts = new List<LookFact>();
            if (thing.Kind == "order") facts.Add(new LookFact("order.bill", "bill", Amount: bill.Total, Text: bill.InvoiceNumber));
            facts.AddRange(await PaidAsync(bill, ask, ct));
            facts.AddRange(await DiscountAsync(bill, ask, ct));
            if (thing.Kind == "order") return new LookTold(facts);
            facts.Add(new LookFact(bill.CashierName is null ? "bill.made" : "bill.madeBy", "who", At: bill.IssuedAt, By: bill.CashierName));
            facts.Add(new LookFact("items", "items", Count: bill.Lines.Where(l => l.ChargeKind == null).Sum(l => l.Quantity), Amount: bill.Total,
                Text: LookNames.Few(bill.Lines.OrderBy(l => l.Id).Where(l => l.ChargeKind == null).Select(l => $"{l.Quantity} x {l.ItemName}"))));
            return new LookTold(facts);
        }

        private async Task<List<LookFact>> PaidAsync(Bill bill, LookAsk ask, CancellationToken ct)
        {
            var facts = new List<LookFact>();
            if (bill.Status == BillStatus.Void)
            {
                facts.Add(new LookFact("bill.void", "paid why", At: bill.VoidedAt, Reason: bill.VoidReason));
                if (bill.VoidApprovedBy is not null) facts.Add(new LookFact("bill.voidBy", "who why", By: await PersonAsync(bill.VoidApprovedBy, ct)));
                return facts;
            }
            if (bill.CreditedAt is not null)
            {
                var note = await _db.CreditNotes.AsNoTracking().Where(c => c.BillId == bill.Id).Select(c => new { c.Number, c.Reason, c.ApprovedBy }).FirstOrDefaultAsync(ct);
                facts.Add(new LookFact("bill.credited", "paid why", At: bill.CreditedAt, Text: note?.Number, Reason: note?.Reason));
            }
            var paid = bill.Payments.Sum(p => p.Amount);
            if (bill.Status == BillStatus.Paid) facts.Add(new LookFact("bill.paid", "paid", At: bill.PaidAt, Amount: bill.Total));
            else if (bill.DueCustomerId is not null) facts.Add(new LookFact("bill.due", "paid", At: bill.DueAt, Amount: bill.Total - paid));
            else facts.Add(new LookFact(paid > 0 ? "bill.partPaid" : "bill.notPaid", "paid", Amount: bill.Total - paid));
            foreach (var p in bill.Payments.OrderBy(p => p.Id))
            {
                var by = await HelpPeople.NameAsync(_db, p.ReceivedBy, ct);
                facts.Add(new LookFact($"pay.{p.Method.ToString().ToLowerInvariant()}{(by is null ? "" : "By")}", "money", At: p.ReceivedAt, By: by, Amount: p.Amount));
            }
            facts.AddRange(await PaymentLook.ChangedAsync(_db, PaymentChange.RestaurantBill, bill.Id, ask, ct));
            return facts;
        }

        private async Task<List<LookFact>> DiscountAsync(Bill bill, LookAsk ask, CancellationToken ct)
        {
            var facts = new List<LookFact>();
            // What was on offer for everybody (buy one get one) is not a discount that a person gave.
            if (bill.Discount <= 0) facts.Add(new LookFact("bill.noDiscount", "discount"));
            else
            {
                var worth = bill.ItemsTotal - bill.BuyOneGetOneValue;
                var percent = worth > 0 ? Math.Round(bill.Discount * 100m / worth, 1) : 0m;
                var key = bill.CouponCode is not null ? "bill.coupon" : bill.CustomerGroupName is not null ? "bill.group" : bill.DiscountCategoryName is not null ? "bill.categoryDiscount"
                    : bill.CashierName is null ? "bill.discount" : "bill.discountBy";
                facts.Add(new LookFact(key, "discount", At: bill.IssuedAt, By: bill.CashierName, Amount: bill.Discount, Count: percent,
                    Text: bill.CouponCode ?? bill.CustomerGroupName ?? bill.DiscountCategoryName, Reason: bill.DiscountReason));
                if (await ApprovedByAsync(bill, ct) is { } allowed)
                    facts.Add(ask.May("admin") ? new LookFact("bill.discountAllowed", "discount", By: await PersonAsync(allowed, ct)) : new LookFact("bill.discountAskOwner", "discount"));
            }
            if (bill.BuyOneGetOneValue > 0) facts.Add(new LookFact("bill.bogo", "discount", Amount: bill.BuyOneGetOneValue));
            if (bill.ComplimentaryValue > 0) facts.Add(new LookFact("bill.free", "discount", Amount: bill.ComplimentaryValue, Reason: bill.ComplimentaryReason));
            return facts;
        }

        // A discount above the cashier's limit is in the activity log: "Discount of 20% (cashier limit 10%) allowed by Asha".
        private async Task<string?> ApprovedByAsync(Bill bill, CancellationToken ct)
        {
            var key = bill.KitchenOrderId.ToString();
            var rows = await _db.AuditLogs.AsNoTracking().Where(l => l.EntityType == "KitchenOrder" && l.EntityId == key && l.Action == "Approve")
                .OrderByDescending(l => l.Id).Select(l => l.Details).Take(20).ToListAsync(ct);
            foreach (var text in rows.Select(TextOf))
                if (text is not null && text.StartsWith("Discount of ", StringComparison.Ordinal) && text.IndexOf(Allowed, StringComparison.Ordinal) is var at and > 0) return text[(at + Allowed.Length)..];
            return null;
        }

        private static string? TextOf(string? details)
        {
            try
            {
                using var json = JsonDocument.Parse(details ?? "{}");
                return json.RootElement.TryGetProperty("approval", out var text) && text.ValueKind == JsonValueKind.String ? text.GetString() : null;
            }
            catch (JsonException)
            {
                return null;
            }
        }

        // An approver is kept as a sign-in name or as a display name: the display name is what staff know.
        private async Task<string> PersonAsync(string name, CancellationToken ct) =>
            await _db.Users.AsNoTracking().Where(u => u.TenantId == _db.CurrentTenantId && (u.UserName == name || u.Email == name) && u.DisplayName != null && u.DisplayName != "")
                .Select(u => u.DisplayName).FirstOrDefaultAsync(ct) ?? name;

        private static async Task<List<LookThing>> ListAsync(IQueryable<Bill> bills, CancellationToken ct) =>
            (await bills.Take(LookKinds.Most + 1).Select(b => new { b.Id, b.InvoiceNumber, b.OrderLabel, b.TokenNumber, b.Total, b.IssuedAt, b.BusinessDate }).ToListAsync(ct))
                .Select(b => new LookThing("bill", b.Id, b.InvoiceNumber, b.OrderLabel.StartsWith("Table ", StringComparison.Ordinal) ? b.OrderLabel[6..] : null,
                    b.OrderLabel.StartsWith("Table ", StringComparison.Ordinal) ? null : b.OrderLabel, b.Total, b.IssuedAt, b.BusinessDate)).ToList();
    }
}
