using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;

namespace POSSystem.Menu
{
    // SC1: short codes typed on the POS (12, CPD). Letters A-Z and digits only, stored in capitals, unique per outlet among the
    // dishes that have one; leading zeros are kept ("07" is not "7").
    public static class MenuShortCodes
    {
        public const int MaxLength = 10;
        public const string BadCodeMessage = "A short code is 1 to 10 letters (A-Z) or digits (0-9).";

        public static string TakenMessage(string code, string itemName) => $"Short code {code} is already used by {itemName}.";

        // Empty or spaces = no code; otherwise the code in capitals. False when it has other characters or is too long.
        public static bool TryNormalize(string? raw, out string? code)
        {
            code = null;
            var trimmed = raw?.Trim() ?? string.Empty;
            if (trimmed.Length == 0) return true;
            var upper = trimmed.ToUpperInvariant();
            if (upper.Length > MaxLength || !upper.All(IsCodeChar)) return false;
            code = upper;
            return true;
        }

        private static bool IsCodeChar(char c) => char.IsAsciiLetterUpper(c) || char.IsAsciiDigit(c);

        // Numbers the dishes without a code 1, 2, 3 ... in menu order, skipping numbers already used. Existing codes never change.
        public static async Task<int> NumberMissing(AppDbContext db)
        {
            var categoryOrder = await db.MenuCategories.Where(c => c.OutletId == db.CurrentOutletId).ToDictionaryAsync(c => c.Id, c => c.SortOrder);
            var items = await db.MenuItems.Where(m => m.OutletId == db.CurrentOutletId && !m.IsDeleted).ToListAsync();
            var used = items.Where(m => m.ShortCode != null).Select(m => m.ShortCode!).ToHashSet();
            var missing = items.Where(m => m.ShortCode == null)
                .OrderBy(m => m.CategoryId is int categoryId && categoryOrder.TryGetValue(categoryId, out var order) ? order : int.MaxValue)
                .ThenBy(m => m.SortOrder).ThenBy(m => m.Name).ThenBy(m => m.Id).ToList();
            var next = 1;
            foreach (var item in missing)
            {
                while (used.Contains(next.ToString(CultureInfo.InvariantCulture))) next++;
                item.ShortCode = next.ToString(CultureInfo.InvariantCulture);
                used.Add(item.ShortCode);
            }
            if (missing.Count > 0) await db.SaveChangesAsync();
            return missing.Count;
        }
    }
}
