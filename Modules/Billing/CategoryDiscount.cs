using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Billing
{
    public record CategoryDiscountChoice(int Id, string Name, string Reason, bool[] Lines);

    // CATD1a (Mahesh, 13 Dec 2026): a discount (percent or rupees) on one category only, such as 10% off drinks.
    // It needs a reason, follows the same cashier limit (counted on the category's value) and is shared only over
    // that category's lines, before tax.
    public static class CategoryDiscount
    {
        public static async Task<bool[]> LinesOf(AppDbContext db, IReadOnlyList<OrderItem> items, int categoryId)
        {
            var ids = items.Select(i => i.MenuItemId).Distinct().ToList();
            var inCategory = await db.MenuItems.Where(m => ids.Contains(m.Id) && m.CategoryId == categoryId).Select(m => m.Id).ToListAsync();
            return items.Select(i => inCategory.Contains(i.MenuItemId)).ToArray();
        }

        // Value of the marked lines after any buy one get one offer.
        public static decimal ValueOf(IReadOnlyList<BillLineInput> inputs, IReadOnlyList<decimal> offers, IReadOnlyList<bool> lines) =>
            inputs.Select((x, i) => lines[i] ? BillCalculator.Paise(x.Quantity * x.UnitPrice) - BillCalculator.Paise(offers[i]) : 0m).Sum();

        public static async Task<CategoryDiscountChoice?> For(AppDbContext db, CreateBillRequest request, IReadOnlyList<OrderItem> items)
        {
            if (request.DiscountCategoryId is not { } id) return null;
            var category = await db.MenuCategories.Where(c => c.Id == id && c.OutletId == db.CurrentOutletId)
                .Select(c => new { c.Id, c.Name }).FirstOrDefaultAsync()
                ?? throw new ArgumentException("Choose a category of this business.");
            var reason = request.DiscountReason?.Trim();
            if (reason is not { Length: >= 3 and <= 100 }) throw new ArgumentException("Give a reason of 3 to 100 characters for a category discount.");
            var lines = await LinesOf(db, items, id);
            if (!lines.Any(x => x)) throw new ArgumentException($"No {category.Name} dishes are on this bill.");
            return new CategoryDiscountChoice(category.Id, category.Name, reason, lines);
        }
    }
}
