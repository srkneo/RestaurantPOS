using System;
using System.Collections.Generic;
using System.Linq;

namespace POSSystem.Retail
{
    // P6-05a: RulePrice is today's price from an owner's price rule (RetailPriceRules), when one lowers the selling price.
    public record RetailPricedItem(RetailProduct Product, decimal Quantity, decimal? RulePrice = null, string? RuleName = null)
    {
        public decimal Price => RulePrice ?? Product.SellingPrice;
    }

    public record RetailBillLineDto(int ProductId, string Name, string? LocalName, string? Hsn, decimal GstRate, string Unit, decimal Quantity,
        decimal Mrp, decimal Price, decimal Total, decimal Saving, string? OfferName = null, decimal OfferSaving = 0m);

    public record RetailHsnRowDto(string Hsn, decimal GstRate, decimal Taxable, decimal Cgst, decimal Sgst);

    public record RetailBillDto(int? Id, int? Number, string Status, string? HoldName, IReadOnlyList<RetailBillLineDto> Lines,
        decimal MrpTotal, decimal Gross, string? DiscountName, decimal Discount, decimal RoundOff, decimal Total, decimal Saving,
        IReadOnlyList<RetailHsnRowDto> Hsn, decimal Cash, decimal Upi, decimal Change, DateTime? PaidAt, decimal Khata = 0m, int? CustomerId = null,
        int? DiscountId = null, string? BillNo = null, int? Year = null);

    // RTL03: grocery bill maths. Prices include GST. A bill discount is shared over the lines by their value, the last line
    // taking what rounding leaves. GST is worked out per line from what is left, and summed per HSN code and rate (CGST and
    // SGST half each). The bill is rounded to the rupee. "You saved" is the MRP total less what the customer pays.
    public static class RetailPricing
    {
        public static decimal Money(decimal value) => decimal.Round(value, 2, MidpointRounding.AwayFromZero);

        public static decimal DiscountOf(decimal gross, RetailDiscount? discount)
        {
            if (discount == null || gross <= 0) return 0m;
            var amount = Money(gross * discount.Percent / 100m);
            return discount.MaxAmount is { } cap && amount > cap ? cap : amount;
        }

        // Prices the items and fills the sale's totals and lines (a held sale's old lines are replaced).
        // RTL11a: the offer on a product (by product id) comes off its line first; the bill discount is then shared over what is left.
        public static void Fill(RetailSale sale, IReadOnlyList<RetailPricedItem> items, RetailDiscount? discount,
            IReadOnlyDictionary<int, RetailOffer>? offers = null)
        {
            var offerOf = items.Select(i => offers != null && offers.TryGetValue(i.Product.Id, out var o) ? o : null).ToList();
            // P6-05a: lines are priced at today's price (an owner's price rule can lower the selling price).
            var savings = items.Select((i, n) => RetailOffers.SavingOf(offerOf[n], i.Price, i.Quantity)).ToList();
            var totals = items.Select((i, n) => Money(i.Price * i.Quantity) - savings[n]).ToList();
            var gross = totals.Sum();
            var discountAmount = DiscountOf(gross, discount);
            var left = discountAmount;
            sale.Lines.Clear();
            for (var i = 0; i < items.Count; i++)
            {
                var product = items[i].Product;
                var share = gross <= 0 ? 0m : i == items.Count - 1 ? left : Money(discountAmount * totals[i] / gross);
                left -= share;
                var net = totals[i] - share;
                var taxable = Money(net * 100m / (100m + product.GstRate));
                sale.Lines.Add(new RetailSaleLine
                {
                    RetailProductId = product.Id,
                    Position = i + 1,
                    Name = product.Name,
                    LocalName = product.LocalName,
                    Hsn = product.Hsn,
                    GstRate = product.GstRate,
                    Unit = product.Unit,
                    Quantity = items[i].Quantity,
                    Mrp = product.Mrp,
                    Price = items[i].Price,
                    Total = totals[i],
                    OfferName = savings[i] > 0 ? offerOf[i]!.Name : null,
                    OfferSaving = savings[i],
                    Taxable = taxable,
                    Tax = net - taxable,
                });
            }
            var payable = gross - discountAmount;
            sale.MrpTotal = sale.Lines.Sum(l => Money(l.Mrp * l.Quantity));
            var rounded = RoundBill(payable, sale.MrpTotal);
            sale.Gross = gross;
            sale.DiscountName = discountAmount > 0 ? discount!.Name : null;
            // GAP01a: the discount picked, kept even when it takes nothing off yet, so a held bill opens with it.
            sale.RetailDiscountId = discount?.Id;
            sale.Discount = discountAmount;
            sale.RoundOff = rounded - payable;
            sale.Total = rounded;
            sale.Saving = Math.Max(0m, sale.MrpTotal - rounded);
        }

        // The bill is rounded to the rupee, half a rupee up. GAP03a (Mahesh, 15 Dec 2026): rounding up never makes the bill
        // more than the MRP total, so then it rounds down (0.375 kg sugar at MRP 44: ₹16.50 is ₹16, not ₹17).
        public static decimal RoundBill(decimal payable, decimal mrpTotal)
        {
            var rounded = decimal.Round(payable, 0, MidpointRounding.AwayFromZero);
            return rounded > payable && rounded > mrpTotal ? decimal.Floor(payable) : rounded;
        }

        public static IReadOnlyList<RetailHsnRowDto> HsnRows(IEnumerable<RetailSaleLine> lines) =>
            lines.GroupBy(l => new { Hsn = l.Hsn ?? string.Empty, l.GstRate })
                .OrderBy(g => g.Key.GstRate).ThenBy(g => g.Key.Hsn, StringComparer.Ordinal)
                .Select(g =>
                {
                    var tax = g.Sum(l => l.Tax);
                    var cgst = Money(tax / 2m);
                    return new RetailHsnRowDto(g.Key.Hsn, g.Key.GstRate, g.Sum(l => l.Taxable), cgst, tax - cgst);
                }).ToList();

        public static RetailBillDto ToDto(RetailSale sale) => new(
            sale.Id == 0 ? null : sale.Id, sale.Number, sale.Status, sale.HoldName,
            sale.Lines.OrderBy(l => l.Position).Select(l => new RetailBillLineDto(l.RetailProductId, l.Name, l.LocalName, l.Hsn, l.GstRate, l.Unit,
                l.Quantity, l.Mrp, l.Price, l.Total, Math.Max(0m, Money(l.Mrp * l.Quantity) - l.Total), l.OfferName, l.OfferSaving)).ToList(),
            sale.MrpTotal, sale.Gross, sale.DiscountName, sale.Discount, sale.RoundOff, sale.Total, sale.Saving,
            HsnRows(sale.Lines), sale.Cash, sale.Upi, sale.Change, sale.PaidAt, sale.Khata, sale.RetailCustomerId, sale.RetailDiscountId,
            sale.BillNo, sale.FinancialYear);
    }
}
