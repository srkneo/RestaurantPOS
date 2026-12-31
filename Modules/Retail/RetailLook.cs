using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Help;
using POSSystem.Models;
using POSSystem.Platform;

namespace POSSystem.Retail
{
    // HELP3: grocery bills, held bills, products and what was taken off a bill, for the Help box. The same people as on the pages:
    // prices and bills for the counter, stock and the removals for the owner and the manager.
    public sealed class RetailLook : IHelpLook
    {
        private readonly AppDbContext _db;

        public RetailLook(AppDbContext db) => _db = db;

        private IQueryable<RetailSale> Sales => _db.RetailSales.AsNoTracking().Where(s => s.OutletId == _db.CurrentOutletId);

        public async Task<LookFound?> FindAsync(LookAsk ask, CancellationToken ct)
        {
            // Grocery bills have no mobile number.
            if (!ask.Has(Capabilities.Retail) || ask.Phone is not null) return null;
            return ask.Kind switch
            {
                "bill" or "sale" or "held" => ask.May("admin", "manager", "cashier") ? await BillsAsync(ask, ct) : LookFound.NotYours,
                "item" or "product" => ask.May("admin", "manager", "cashier") ? await ProductsAsync(ask, ct) : LookFound.NotYours,
                "removed" => ask.May("admin", "manager") ? await RemovedAsync(ask, ct) : LookFound.NotYours,
                _ => null
            };
        }

        public async Task<LookTold?> TellAsync(LookThing thing, LookAsk ask, CancellationToken ct) => thing.Kind switch
        {
            "sale" or "held" => await TellBillAsync(thing, ask, ct),
            "product" => await TellProductAsync(thing, ask, ct),
            _ => null
        };

        private async Task<LookFound> BillsAsync(LookAsk ask, CancellationToken ct)
        {
            if (ask.Kind == "held")
                return new LookFound(await ListAsync(Sales.Where(s => s.Status == RetailSale.Held && (ask.Id == null || s.Id == ask.Id)).OrderBy(s => s.Id), ct), Sure: ask.Id is not null);
            var paid = Sales.Where(s => s.Status == RetailSale.Paid);
            if (ask.Id is { } id) return new LookFound(await ListAsync(paid.Where(s => s.Id == id), ct), Sure: true);
            if (ask.Number is { } asked)
            {
                var whole = asked.Trim().ToUpperInvariant();
                if (whole.Contains('/')) return new LookFound(await ListAsync(paid.Where(s => s.BillNo != null && s.BillNo.ToUpper() == whole), ct), Sure: true);
                var year = RetailBillNumbers.YearOf(ask.Today);
                var last = await paid.Where(s => s.FinancialYear == year).MaxAsync(s => s.Number, ct);
                if (ask.Count is not { } number) return new LookFound(Array.Empty<LookThing>(), Last: last?.ToString());
                var same = paid.Where(s => s.Number == number);
                var hit = await ListAsync(same.Where(s => s.FinancialYear == year), ct);
                return hit.Count > 0 ? new LookFound(hit, Sure: true) : new LookFound(await ListAsync(same.OrderByDescending(s => s.FinancialYear), ct), Last: last?.ToString());
            }
            // A paid grocery bill is never void, so "why" has nothing to show here.
            if (ask.Topic == "why") return LookFound.Nothing;
            if (ask.Topic == "discount") paid = paid.Where(s => s.Discount > 0);
            return new LookFound(await ListAsync(paid.OrderByDescending(s => s.Id), ct));
        }

        private async Task<LookTold?> TellBillAsync(LookThing thing, LookAsk ask, CancellationToken ct)
        {
            var sale = await Sales.Include(s => s.Lines).FirstOrDefaultAsync(s => s.Id == thing.Id, ct);
            if (sale is null) return null;
            var facts = new List<LookFact>();
            if (sale.Status == RetailSale.Held) facts.Add(new LookFact("sale.held", "state paid", At: sale.CreatedAt, Amount: sale.Total));
            else
            {
                facts.Add(new LookFact(sale.PaidByName is null ? "bill.paid" : "sale.paidBy", "paid who", At: sale.PaidAt, By: sale.PaidByName, Amount: sale.Total));
                foreach (var (key, amount) in new[] { ("pay.cash", sale.Cash - sale.Change), ("pay.upi", sale.Upi), ("sale.khata", sale.Khata) })
                    if (amount > 0) facts.Add(new LookFact(key, "money", At: sale.PaidAt, Amount: amount));
            }
            facts.AddRange(await PaymentLook.ChangedAsync(_db, PaymentChange.GroceryBill, sale.Id, ask, ct));
            facts.Add(sale.Discount > 0 ? new LookFact(sale.PaidByName is null ? "sale.discount" : "sale.discountBy", "discount", By: sale.PaidByName, Amount: sale.Discount, Text: sale.DiscountName) : new LookFact("bill.noDiscount", "discount"));
            var offers = sale.Lines.Sum(l => l.OfferSaving);
            if (offers > 0) facts.Add(new LookFact("sale.offers", "discount", Amount: offers));
            var back = await _db.RetailReturns.AsNoTracking().Where(r => r.RetailSaleId == sale.Id).OrderBy(r => r.Id).Select(r => new { r.CreatedAt, r.Amount, r.Reason }).ToListAsync(ct);
            facts.AddRange(back.Select(r => new LookFact("sale.returned", "paid", At: r.CreatedAt, Amount: r.Amount, Reason: r.Reason)));
            var lines = sale.Lines.OrderBy(l => l.Position).Select(l => $"{l.Quantity:0.###} x {l.Name}").ToList();
            facts.Add(new LookFact("lines", "items", Count: lines.Count, Text: LookNames.Few(lines)));
            return new LookTold(facts);
        }

        private async Task<LookFound> ProductsAsync(LookAsk ask, CancellationToken ct)
        {
            // A product that is switched off is only for the owner and the manager, as on the Products page.
            var products = _db.RetailProducts.AsNoTracking();
            if (!ask.May("admin", "manager")) products = products.Where(p => p.IsActive);
            if (ask.Id is { } id) return new LookFound(await ProductListAsync(products.Where(p => p.Id == id), ct), Sure: true);
            if (ask.Words.Count == 0) return LookFound.Nothing;
            var code = RetailRules.NormalizeCode(ask.Name ?? "");
            var byCode = await ProductListAsync(products.Where(p => p.ShortCode == code || p.Barcodes.Any(b => b.Code == code)), ct);
            if (byCode.Count == 1) return new LookFound(byCode, Sure: true);
            foreach (var word in ask.Words) products = products.Where(p => p.Name.ToLower().Contains(word) || (p.LocalName != null && p.LocalName.ToLower().Contains(word)) || (p.Brand != null && p.Brand.ToLower().Contains(word)));
            return LookNames.Best(await ProductListAsync(products.OrderBy(p => p.Name.Length).ThenBy(p => p.Name), ct), ask);
        }

        private async Task<LookTold?> TellProductAsync(LookThing thing, LookAsk ask, CancellationToken ct)
        {
            var product = await _db.RetailProducts.AsNoTracking().FirstOrDefaultAsync(p => p.Id == thing.Id, ct);
            var keeper = ask.May("admin", "manager");
            if (product is null || !(product.IsActive || keeper)) return null;
            var facts = new List<LookFact>();
            var rule = (await RetailPriceRules.ForAsync(_db, new[] { product })).GetValueOrDefault(product.Id);
            if (rule is not null) facts.Add(new LookFact("price.today", "price", Amount: rule.Price, Text: rule.Name));
            facts.Add(new LookFact(rule is null ? $"price.{product.Unit}" : "price.normal", "price", Amount: product.SellingPrice));
            if (product.Mrp > product.SellingPrice) facts.Add(new LookFact("price.mrp", "price", Amount: product.Mrp));
            if (!product.IsActive) facts.Add(new LookFact("product.off", "state why"));
            if (keeper)
            {
                var left = (await RetailStock.OnHandAsync(_db, new[] { product.Id })).GetValueOrDefault(product.Id);
                facts.Add(new LookFact(product.ReorderLevel is { } low && left <= low ? "stock.low" : "stock.left", "stock", Count: left, Text: product.Unit));
            }
            else facts.Add(new LookFact("stock.askOwner", "stock"));
            return new LookTold(facts);
        }

        private async Task<LookFound> RemovedAsync(LookAsk ask, CancellationToken ct)
        {
            var (range, _) = await RetailReports.RangeAsync(_db, (ask.Day ?? ask.Today).ToString("yyyy-MM-dd"), (ask.Day ?? ask.Today).ToString("yyyy-MM-dd"));
            if (range is null) return LookFound.Nothing;
            var rows = await _db.RetailVoids.AsNoTracking().Where(v => v.OutletId == _db.CurrentOutletId && v.CreatedAt >= range.Start && v.CreatedAt < range.End)
                .OrderByDescending(v => v.Id).Take(LookKinds.Most + 1).ToListAsync(ct);
            return new LookFound(rows.Select(v => new LookThing(v.Kind == RetailVoid.Line ? "removed" : "removedBill", v.Id, v.Name ?? "", Who: v.UserName, Total: v.Amount, At: v.CreatedAt)).ToList());
        }

        private static async Task<List<LookThing>> ProductListAsync(IQueryable<RetailProduct> products, CancellationToken ct) =>
            (await products.Take(LookKinds.Most + 1).Select(p => new { p.Id, p.Name, p.LocalName, p.SellingPrice }).ToListAsync(ct))
                .Select(p => new LookThing("product", p.Id, p.Name, Who: p.LocalName, Total: p.SellingPrice)).ToList();

        private static async Task<List<LookThing>> ListAsync(IQueryable<RetailSale> sales, CancellationToken ct) =>
            (await sales.Take(LookKinds.Most + 1).Select(s => new { s.Id, s.Status, s.BillNo, s.Number, s.HoldName, s.Total, s.PaidAt, s.CreatedAt }).ToListAsync(ct))
                .Select(s => new LookThing(s.Status == RetailSale.Held ? "held" : "sale", s.Id, s.Status == RetailSale.Held ? s.HoldName ?? "" : s.BillNo ?? $"{s.Number}", Total: s.Total, At: s.PaidAt ?? s.CreatedAt)).ToList();
    }
}
