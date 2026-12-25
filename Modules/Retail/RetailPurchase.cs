using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using POSSystem.Models;

namespace POSSystem.Retail
{
    // RTL07b (Mahesh, 15 Dec 2026): one supplier bill entered at a grocery outlet. Each line brings stock in as a
    // purchase move and sets the product's cost price (and MRP when the bill gives one).
    public class RetailPurchase : TenantEntity
    {
        public int Id { get; set; }
        [MaxLength(100)] public string Supplier { get; set; } = string.Empty;
        // The supplier's name trimmed and in small letters, so "Shree Traders" and " shree traders" are one supplier.
        [MaxLength(100)] public string SupplierKey { get; set; } = string.Empty;
        [MaxLength(40)] public string BillNo { get; set; } = string.Empty;
        public DateTime BillDate { get; set; }
        [MaxLength(200)] public string? Note { get; set; }
        public decimal Total { get; set; }
        // P7-01a (Mahesh, 15 Dec 2026): the purchase order this bill delivered, when it was received against one.
        public int? RetailPurchaseOrderId { get; set; }
        // SUPFIX1 (owner, 24 Dec 2026): a bill typed wrong is cancelled with a reason and typed again. It stays in the list, never removed.
        public DateTime? CancelledAt { get; set; }
        [MaxLength(100)] public string? CancelledBy { get; set; }
        [MaxLength(80)] public string? CancelReason { get; set; }
        public List<RetailPurchaseLine> Lines { get; set; } = new();
    }

    public class RetailPurchaseLine : TenantEntity
    {
        public int Id { get; set; }
        public int RetailPurchaseId { get; set; }
        public int RetailProductId { get; set; }
        public decimal Quantity { get; set; }
        public decimal CostPrice { get; set; }
        // The MRP printed on the bill or the pack; empty keeps the product's MRP.
        public decimal? Mrp { get; set; }
        public decimal LineTotal { get; set; }
        // P7-04a (Mahesh, 15 Dec 2026): batch number and expiry date printed on the pack, when typed; the expiry makes a
        // RetailBatch.
        [MaxLength(40)] public string? BatchNo { get; set; }
        public DateOnly? ExpiryDate { get; set; }
    }
}
