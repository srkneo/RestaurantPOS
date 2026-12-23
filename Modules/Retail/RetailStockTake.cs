using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using POSSystem.Models;

namespace POSSystem.Retail
{
    // P7-02a (Mahesh, 15 Dec 2026): a stock take counts many products of an outlet in one go, by several people with
    // handheld scanners or phones. One take at a time is open per outlet. Posting it saves one count move per product whose
    // count differs; nothing changes stock before that. Category limits the take to one category of products.
    public class RetailStockTake : TenantEntity
    {
        public const string Open = "open";
        public const string Posted = "posted";
        public const string Cancelled = "cancelled";

        public int Id { get; set; }
        // Counts per outlet: Stock take 1, 2, 3.
        public int Number { get; set; }
        [MaxLength(60)] public string? Category { get; set; }
        [MaxLength(80)] public string? Note { get; set; }
        [MaxLength(10)] public string Status { get; set; } = Open;
        // Set when posted, so the list doesn't add the counts again.
        public int Products { get; set; }
        public int Zeroed { get; set; }
        public decimal ShortValue { get; set; }
        public decimal ExtraValue { get; set; }
        public DateTime? PostedAt { get; set; }
        [MaxLength(450)] public string? PostedBy { get; set; }
        public List<RetailStockTakeCount> Counts { get; set; } = new();
    }

    // One scan or typed count. The counted quantity of a product is the sum of its rows, so two people scanning at once
    // never overwrite each other. Before is the stock on hand when the product's first row was saved: posting compares
    // the count with it, so sales made after a shelf was counted still come off.
    public class RetailStockTakeCount : TenantEntity
    {
        public int Id { get; set; }
        public int RetailStockTakeId { get; set; }
        public int RetailProductId { get; set; }
        public decimal Quantity { get; set; }
        public decimal Before { get; set; }
    }
}
