using System;
using System.Collections.Generic;
using System.Linq;
using POSSystem.Models;

namespace POSSystem.Billing
{
    public record BillLineInput(string Name, int Quantity, decimal UnitPrice, decimal TaxRate);
    // BOGO1a: Offer is the part of Discount that is an offer such as buy one get one.
    public record BillLineResult(string Name, int Quantity, decimal UnitPrice, decimal TaxRate, decimal Amount, decimal Discount,
        decimal TaxableValue, decimal Cgst, decimal Sgst, decimal Offer = 0m);
    public record TaxSummaryRow(decimal TaxRate, decimal TaxableValue, decimal Cgst, decimal Sgst);
    // CHG1a: a packing or delivery charge on the bill (Kind is "Packing" or "Delivery").
    public record ChargeInput(string Kind, string Name, decimal Amount);
    public record BillTotals(IReadOnlyList<BillLineResult> Lines, decimal ItemsTotal, decimal Discount, decimal TaxableValue,
        decimal Cgst, decimal Sgst, decimal RoundOff, decimal Total, decimal OfferTotal = 0m);

    // All bill money maths in one place. Amounts are rounded to paise (half away from zero), the total to whole rupees.
    public static class BillCalculator
    {
        public static decimal Paise(decimal value) => Math.Round(value, 2, MidpointRounding.AwayFromZero);

        // discount: rupees off the items total (before tax when prices exclude tax; off the price paid when they include it).
        // BOGO1a: offers (one per line, optional) come off each line first; the discount is then shared over what is left.
        // CATD1a: discountOn (one flag per line, optional) limits the discount to the marked lines, such as one category.
        public static BillTotals Calculate(IReadOnlyList<BillLineInput> lines, TaxMode mode, bool pricesIncludeTax, decimal discount,
            IReadOnlyList<decimal>? offers = null, IReadOnlyList<bool>? discountOn = null)
        {
            if (lines.Count == 0) throw new ArgumentException("A bill needs at least one item.");
            var amounts = lines.Select(l => Paise(l.Quantity * l.UnitPrice)).ToList();
            var itemsTotal = amounts.Sum();
            if (offers != null && offers.Count != lines.Count) throw new ArgumentException("Give one offer amount for each line.");
            var lineOffers = amounts.Select((_, i) => offers == null ? 0m : Paise(offers[i])).ToList();
            if (lineOffers.Where((o, i) => o < 0 || o > amounts[i]).Any()) throw new ArgumentException("An offer must be between 0 and its line.");
            var afterOffers = amounts.Select((a, i) => a - lineOffers[i]).ToList();
            var offerTotal = lineOffers.Sum();
            discount = Paise(discount);
            if (discountOn != null && discountOn.Count != lines.Count) throw new ArgumentException("Mark each line for the discount.");
            var discountBase = afterOffers.Select((a, i) => discountOn == null || discountOn[i] ? a : 0m).ToList();
            if (discount < 0 || discount > discountBase.Sum()) throw new ArgumentException("The discount must be between 0 and the items total.");

            var shares = ShareDiscount(discountBase, discount);
            var results = new List<BillLineResult>();
            for (var i = 0; i < lines.Count; i++)
            {
                var line = lines[i];
                var net = afterOffers[i] - shares[i];
                decimal taxable = net, cgst = 0m, sgst = 0m;
                if (mode == TaxMode.Regular && line.TaxRate > 0)
                {
                    if (pricesIncludeTax)
                    {
                        // Price already contains GST: take the tax out, keep the line total equal to what the customer pays.
                        var preTax = Paise(net * 100m / (100m + line.TaxRate));
                        cgst = Paise(preTax * line.TaxRate / 200m);
                        sgst = cgst;
                        taxable = net - cgst - sgst;
                    }
                    else
                    {
                        cgst = Paise(net * line.TaxRate / 200m);
                        sgst = cgst;
                    }
                }
                results.Add(new BillLineResult(line.Name, line.Quantity, line.UnitPrice, line.TaxRate, amounts[i], lineOffers[i] + shares[i], taxable, cgst, sgst,
                    lineOffers[i]));
            }

            var taxableTotal = results.Sum(r => r.TaxableValue);
            var cgstTotal = results.Sum(r => r.Cgst);
            var sgstTotal = results.Sum(r => r.Sgst);
            var beforeRounding = taxableTotal + cgstTotal + sgstTotal;
            var total = Math.Round(beforeRounding, 0, MidpointRounding.AwayFromZero);
            return new BillTotals(results, itemsTotal, discount, taxableTotal, cgstTotal, sgstTotal, total - beforeRounding, total, offerTotal);
        }

        // CHG1a: charges come after the discount (a discount never reduces them) and are taxed at the bill's GST rate as part
        // of the same supply: the highest dish rate on a regular GST bill, no tax otherwise. Then the total is rounded again.
        // Returns the new totals and one line per charge, in the order given (charges of 0 are left out by the caller).
        public static (BillTotals Totals, IReadOnlyList<BillLineResult> Charges) AddCharges(BillTotals totals, IReadOnlyList<ChargeInput> charges,
            TaxMode mode, bool pricesIncludeTax)
        {
            var rate = mode == TaxMode.Regular ? totals.Lines.Select(l => l.TaxRate).DefaultIfEmpty(0m).Max() : 0m;
            var chargeLines = new List<BillLineResult>();
            foreach (var charge in charges)
            {
                var amount = Paise(charge.Amount);
                if (amount < 0) throw new ArgumentException("A charge cannot be below 0.");
                decimal chargeTaxable = amount, chargeCgst = 0m, chargeSgst = 0m;
                if (rate > 0)
                {
                    if (pricesIncludeTax)
                    {
                        var preTax = Paise(amount * 100m / (100m + rate));
                        chargeCgst = Paise(preTax * rate / 200m);
                        chargeSgst = chargeCgst;
                        chargeTaxable = amount - chargeCgst - chargeSgst;
                    }
                    else
                    {
                        chargeCgst = Paise(amount * rate / 200m);
                        chargeSgst = chargeCgst;
                    }
                }
                chargeLines.Add(new BillLineResult(charge.Name, 1, amount, rate, amount, 0m, chargeTaxable, chargeCgst, chargeSgst));
            }
            if (chargeLines.Count == 0) return (totals, chargeLines);
            var taxableTotal = totals.TaxableValue + chargeLines.Sum(c => c.TaxableValue);
            var cgstTotal = totals.Cgst + chargeLines.Sum(c => c.Cgst);
            var sgstTotal = totals.Sgst + chargeLines.Sum(c => c.Sgst);
            var beforeRounding = taxableTotal + cgstTotal + sgstTotal;
            var total = Math.Round(beforeRounding, 0, MidpointRounding.AwayFromZero);
            return (totals with { TaxableValue = taxableTotal, Cgst = cgstTotal, Sgst = sgstTotal, RoundOff = total - beforeRounding, Total = total },
                chargeLines);
        }

        // Each line gets its share of the discount by amount, rounded down to paise; the paise left over go one each to the lines
        // that lost most in rounding. Shares add up exactly, and no share is below 0 or above its line
        // (the old way gave the remainder to the largest line, which could go below 0 for tiny discounts).
        public static IReadOnlyList<decimal> ShareDiscount(IReadOnlyList<decimal> amounts, decimal discount)
        {
            var total = amounts.Sum();
            var shares = new decimal[amounts.Count];
            if (discount == 0 || total == 0) return shares;
            var exact = amounts.Select(a => discount * a / total).ToArray();
            for (var i = 0; i < amounts.Count; i++) shares[i] = Math.Floor(exact[i] * 100m) / 100m;
            var left = (int)Math.Round((discount - shares.Sum()) * 100m);
            var order = Enumerable.Range(0, amounts.Count)
                .OrderByDescending(i => exact[i] - shares[i]).ThenByDescending(i => amounts[i]).ThenBy(i => i).ToList();
            for (var k = 0; k < left; k++) shares[order[k % order.Count]] += 0.01m;
            return shares;
        }

        public static IReadOnlyList<TaxSummaryRow> TaxSummary(IEnumerable<BillLine> lines) => lines
            .GroupBy(l => l.TaxRate)
            .OrderBy(g => g.Key)
            .Select(g => new TaxSummaryRow(g.Key, g.Sum(l => l.TaxableValue), g.Sum(l => l.Cgst), g.Sum(l => l.Sgst)))
            .ToList();
    }

    // Invoice numbers: PREFIX/YY-YY/000001, at most 16 characters (GST rule), new series each financial year (April to March).
    public static class BillNumbers
    {
        public const int MaxLength = 16;

        public static int FinancialYearOf(DateOnly date) => date.Month >= 4 ? date.Year : date.Year - 1;

        public static string Format(string prefix, int financialYear, int sequence)
        {
            var year = $"{financialYear % 100:00}-{(financialYear + 1) % 100:00}";
            var width = Math.Max(MaxLength - prefix.Length - year.Length - 2, 1);
            return $"{prefix}/{year}/{sequence.ToString().PadLeft(width, '0')}";
        }
    }
}
