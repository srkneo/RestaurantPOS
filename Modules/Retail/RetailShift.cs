using System;
using System.ComponentModel.DataAnnotations;
using POSSystem.Models;

namespace POSSystem.Retail
{
    // P6-01a (Mahesh, 15 Dec 2026): one cashier's shift at a grocery counter. The cashier opens it with the cash put in the
    // drawer (the float), bills during it, and closes it by counting the drawer note by note. The difference between the
    // count and the cash the shift should hold is kept for the owner or manager.
    public class RetailShift : TenantEntity
    {
        public int Id { get; set; }
        // Who the shift belongs to: the signed-in user's id, and their name as shown on the reports.
        [MaxLength(450)] public string UserId { get; set; } = string.Empty;
        [MaxLength(100)] public string UserName { get; set; } = string.Empty;
        public DateTime OpenedAt { get; set; }
        public decimal OpeningCash { get; set; }
        public DateTime? ClosedAt { get; set; }
        [MaxLength(100)] public string? ClosedBy { get; set; }
        // Kept when the shift closes, so the Z report never changes afterwards.
        public decimal? ExpectedCash { get; set; }
        public decimal? CountedCash { get; set; }
        public decimal? Difference { get; set; }
        // The count, like "500x2 100x3 10x4" (value x how many).
        [MaxLength(200)] public string? Counts { get; set; }
        [MaxLength(200)] public string? CloseNote { get; set; }
    }

    // P6-01a: the grocery counter's own settings, one row per outlet (no row: everything off).
    public class RetailSetting : TenantEntity
    {
        public int Id { get; set; }
        // Cashiers must open a shift before they can take payment (off by default).
        public bool ShiftsRequired { get; set; }
        // P6-02a (Mahesh, 15 Dec 2026): a cashier needs a manager PIN to take an item off a bill, clear a bill or remove a
        // held bill (off by default). The owner or manager never types a PIN for their own removals.
        public bool VoidPinRequired { get; set; }
        // P6-04a (Mahesh, 15 Dec 2026): read barcodes printed by the weighing scale (off by default). ScalePrefix is the two
        // digits such labels start with (20 to 29, empty means 21); ScaleValue says what the label carries after the PLU:
        // "weight" in grams (empty means weight) or "price" in paise.
        public bool ScaleLabels { get; set; }
        [MaxLength(2)] public string? ScalePrefix { get; set; }
        [MaxLength(10)] public string? ScaleValue { get; set; }
    }

    // P6-02a (Mahesh, 15 Dec 2026): something taken off at the counter before payment: one item off the bill ("line"), the
    // whole bill cleared ("bill"), or a held bill removed ("held"). Kept for the owner, with who allowed it.
    public class RetailVoid : TenantEntity
    {
        public const string Line = "line";
        public const string Bill = "bill";
        public const string HeldBill = "held";

        public int Id { get; set; }
        [MaxLength(10)] public string Kind { get; set; } = Line;
        // The item (line) or the held bill's name (held); null for a cleared bill.
        public int? RetailProductId { get; set; }
        public int? RetailSaleId { get; set; }
        [MaxLength(200)] public string? Name { get; set; }
        public decimal Quantity { get; set; }
        public decimal Amount { get; set; }
        // How many items the bill had (1 for a line).
        public int Lines { get; set; }
        [MaxLength(100)] public string? Reason { get; set; }
        [MaxLength(450)] public string UserId { get; set; } = string.Empty;
        [MaxLength(100)] public string UserName { get; set; } = string.Empty;
        // The manager whose PIN was typed, or the owner or manager who did it; null when no PIN was needed.
        [MaxLength(100)] public string? ApprovedBy { get; set; }
        public int? RetailShiftId { get; set; }
    }
}
