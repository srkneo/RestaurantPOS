using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using POSSystem.Models;

namespace POSSystem.Billing
{
    public record BillShareDto(int Number, int Of, int? Percent, decimal Amount);
    public record BillSharesDto(int BillId, string InvoiceNumber, decimal Total, decimal AmountPaid, decimal AmountDue, string Mode, int Version,
        IReadOnlyList<BillShareDto> Shares);

    // SPLIT2a (Mahesh, 13 Dec 2026): split what is still due on a bill equally (2-20 people) or by percent (2-10 parts adding
    // to 100). The bill stays one GST invoice; each share is paid as a normal cash or UPI payment on /api/bills/{id}/payments.
    // Shares are whole rupees that add up exactly to the amount due; spare rupees go to the first shares (100 in 3 = 34, 33, 33)
    // and any paise left go on share 1.
    public static class BillShares
    {
        public const int MinParts = 2, MaxParts = 20, MaxPercentParts = 10;

        public static IReadOnlyList<decimal> Split(decimal due, IReadOnlyList<int> weights)
        {
            if (weights.Count < MinParts) throw new ArgumentException("Split into at least 2 shares.");
            if (weights.Any(w => w <= 0)) throw new ArgumentException("Every share needs a part above 0.");
            var paise = (long)Math.Round(due * 100m, MidpointRounding.AwayFromZero);
            if (paise <= 0) throw new ArgumentException("Nothing is due on this bill.");
            var rupees = paise / 100;
            var sum = weights.Sum(w => (long)w);
            var shares = weights.Select(w => rupees * w / sum).ToArray();
            var spare = rupees - shares.Sum();
            for (var i = 0; i < spare; i++) shares[i]++;
            if (shares.Any(s => s < 1)) throw new ArgumentException("Each share must be at least 1 rupee. Use fewer shares.");
            var result = shares.Select(s => (decimal)s).ToArray();
            result[0] += (paise % 100) / 100m;
            return result;
        }

        // "60,40" -> [60, 40]; null when a part is not a whole number.
        public static List<int>? ParsePercents(string text)
        {
            var list = new List<int>();
            foreach (var part in text.Split(','))
            {
                if (!int.TryParse(part.Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out var n)) return null;
                list.Add(n);
            }
            return list;
        }

        public static BillSharesDto For(Bill bill, int? parts, string? percents)
        {
            if (bill.Status == BillStatus.Void) throw new ArgumentException("This bill is void.");
            if (bill.CreditedAt != null) throw new ArgumentException("This bill has a credit note.");
            if (parts.HasValue == !string.IsNullOrWhiteSpace(percents))
                throw new ArgumentException("Choose either a number of people or percents.");
            List<int> weights;
            int[]? shown = null;
            if (parts is { } n)
            {
                if (n < MinParts || n > MaxParts) throw new ArgumentException($"Split between {MinParts} and {MaxParts} people.");
                weights = Enumerable.Repeat(1, n).ToList();
            }
            else
            {
                weights = ParsePercents(percents!) ?? throw new ArgumentException("Percents must be whole numbers, like 60,40.");
                if (weights.Count < MinParts || weights.Count > MaxPercentParts) throw new ArgumentException($"Use between {MinParts} and {MaxPercentParts} percents.");
                if (weights.Any(w => w <= 0)) throw new ArgumentException("Every percent must be above 0.");
                if (weights.Sum() != 100) throw new ArgumentException("The percents must add up to 100.");
                shown = weights.ToArray();
            }
            var due = BillService.DueOf(bill);
            var amounts = Split(due, weights);
            var shares = amounts.Select((a, i) => new BillShareDto(i + 1, amounts.Count, shown?[i], a)).ToList();
            return new BillSharesDto(bill.Id, bill.InvoiceNumber, bill.Total, BillService.PaidOf(bill), due, shown == null ? "equal" : "percent", bill.Version, shares);
        }

        public static WebApplication MapBillShareEndpoints(this WebApplication app)
        {
            app.MapGet("/api/bills/{id:int}/shares", async (int id, int? parts, string? percents, BillService bills) =>
            {
                var bill = await bills.GetBill(id);
                if (bill == null) return Results.NotFound();
                if (bill.Status == BillStatus.Paid) return Results.Conflict(new { message = "This bill is already paid.", code = "paid" });
                try
                {
                    return Results.Ok(For(bill, parts, percents));
                }
                catch (ArgumentException ex)
                {
                    return Results.BadRequest(new { message = ex.Message });
                }
            })
            .RequireAuthorization(p => p.RequireRole("cashier", "manager", "admin"))
            .WithName("GetBillShares").WithSummary("Split the amount still due equally (?parts=3) or by percent (?percents=60,40)");
            return app;
        }
    }
}
