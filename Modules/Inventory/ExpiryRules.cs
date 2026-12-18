using System;
using System.Collections.Generic;
using System.Linq;

namespace POSSystem.Inventory
{
    // EXP1a: first expiry first out. A decrease of an item (use, sale, waste, a lower count) takes from its dated batches,
    // the one that expires first, then the oldest delivery; stock bought with no date is used after all dated batches.
    // Stock with no expiry date never shows on the expiry list and is never wasted as expired.
    public static class ExpiryRules
    {
        public const int MaxBatchLength = 30;
        public const int SoonDays = 7;
        public const int MaxListDays = 90;
        public const int MaxYearsAhead = 10;

        public static void Take(IEnumerable<StockMove> batches, decimal amount)
        {
            if (amount <= 0) return;
            foreach (var batch in batches.Where(b => b.ExpiresOn != null && b.Remaining > 0).OrderBy(b => b.ExpiresOn).ThenBy(b => b.Id))
            {
                var take = Math.Min(batch.Remaining!.Value, amount);
                batch.Remaining -= take;
                amount -= take;
                if (amount <= 0) return;
            }
        }
    }

    public record ExpiryLineDto(int BatchId, int StockItemId, string Item, string Unit, string? Batch, DateOnly ExpiresOn, int DaysLeft, decimal Remaining);
    public record ExpiryListDto(DateOnly Today, int Days, IReadOnlyList<ExpiryLineDto> Expired, IReadOnlyList<ExpiryLineDto> Expiring);
}
