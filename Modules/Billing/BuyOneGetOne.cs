using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Billing
{
    // BOGO1a (Mahesh, 13 Dec 2026): buy one get one. The owner or a manager marks a dish on the menu form. When the bill is
    // made with ApplyBuyOneGetOne, for each marked dish (same dish and same size, all lines together) half the quantity,
    // rounded down, is free. Only the dish or size price is free: add-ons and choices stay charged. Weighed, open and
    // complimentary lines never count. It is an owner-set offer, so the cashier discount limit and PIN do not apply.
    public static class BuyOneGetOne
    {
        public const string Label = "Buy 1 Get 1";

        // One offer amount per line of `ordered` (same order), 0 where the line has no free pieces.
        public static async Task<IReadOnlyList<decimal>> OffersFor(AppDbContext db, IReadOnlyList<OrderItem> ordered)
        {
            var menuIds = ordered.Select(i => i.MenuItemId).Distinct().ToList();
            // Tenant and outlet come from the query filters, so another business's flag is never read.
            var eligible = await db.MenuItems.Where(m => menuIds.Contains(m.Id) && m.BuyOneGetOne && !m.IsOpenItem)
                .ToDictionaryAsync(m => m.Id, m => m.Price);
            if (eligible.Count == 0) return new decimal[ordered.Count];
            var variantIds = ordered.Where(i => i.VariantId.HasValue).Select(i => i.VariantId!.Value).Distinct().ToList();
            var variants = await db.ItemVariants.Where(v => variantIds.Contains(v.Id)).ToDictionaryAsync(v => v.Id, v => v.Price);
            return Offers(ordered, eligible, variants);
        }

        public static IReadOnlyList<decimal> Offers(IReadOnlyList<OrderItem> ordered, IReadOnlyDictionary<int, decimal> eligible,
            IReadOnlyDictionary<int, decimal> variantPrices)
        {
            var offers = new decimal[ordered.Count];
            var groups = Enumerable.Range(0, ordered.Count)
                .Where(n => Counts(ordered[n], eligible))
                .GroupBy(n => (ordered[n].MenuItemId, ordered[n].VariantId));
            foreach (var group in groups)
            {
                var free = group.Sum(n => ordered[n].Quantity) / 2;
                foreach (var n in group)
                {
                    if (free == 0) break;
                    var line = ordered[n];
                    var take = Math.Min(free, line.Quantity);
                    var basePrice = line.VariantId is { } v && variantPrices.TryGetValue(v, out var size) ? size : eligible[line.MenuItemId];
                    // The menu price may have changed since the order: never more than the price the line was sold at.
                    var piece = Math.Min(basePrice, line.UnitPrice);
                    offers[n] = Math.Min(BillCalculator.Paise(take * piece), BillCalculator.Paise(line.Quantity * line.UnitPrice));
                    free -= take;
                }
            }
            return offers;
        }

        private static bool Counts(OrderItem line, IReadOnlyDictionary<int, decimal> eligible) =>
            line.Quantity > 0 && !line.Complimentary && !line.IsOpenItem && line.Measure == null && eligible.ContainsKey(line.MenuItemId);
    }
}
