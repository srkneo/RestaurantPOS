using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using POSSystem.Models;

namespace POSSystem.Retail
{
    // P7-01a (Mahesh, 15 Dec 2026): an order a grocery outlet sends to its supplier. It starts as a draft, is sent (the owner
    // shares the order text on WhatsApp or SMS from the phone), and the goods are received against it in one or more
    // deliveries. Each delivery is a supplier bill (RetailPurchase), so stock and cost prices come in the usual way.
    // An order with nothing left to come is received; one closed early keeps what came and is closed; one closed before
    // anything came is cancelled.
    public class RetailPurchaseOrder : TenantEntity
    {
        public const string Draft = "draft";
        public const string Sent = "sent";
        public const string Part = "part";
        public const string Received = "received";
        public const string Closed = "closed";
        public const string Cancelled = "cancelled";

        public int Id { get; set; }
        // 1, 2, 3... per outlet, printed as PO-1, PO-2.
        public int Number { get; set; }
        [MaxLength(100)] public string Supplier { get; set; } = string.Empty;
        // Trimmed and in small letters, the same key a supplier bill uses.
        [MaxLength(100)] public string SupplierKey { get; set; } = string.Empty;
        // The supplier's mobile, 10 digits, for the WhatsApp link; optional.
        [MaxLength(10)] public string? SupplierPhone { get; set; }
        // The day the shop wants the goods; optional.
        public DateOnly? ExpectedOn { get; set; }
        [MaxLength(200)] public string? Note { get; set; }
        [MaxLength(10)] public string Status { get; set; } = Draft;
        // Ordered quantity times the expected cost, for lines that have a cost.
        public decimal Total { get; set; }
        public DateTime? SentAt { get; set; }
        public DateTime? ClosedAt { get; set; }
        public List<RetailPurchaseOrderLine> Lines { get; set; } = new();
    }

    public class RetailPurchaseOrderLine : TenantEntity
    {
        public int Id { get; set; }
        public int RetailPurchaseOrderId { get; set; }
        public int RetailProductId { get; set; }
        public decimal Quantity { get; set; }
        // The cost the shop expects to pay; empty when the owner leaves it to the supplier's bill.
        public decimal? CostPrice { get; set; }
        // What came in so far, over all deliveries.
        public decimal Received { get; set; }
    }
}
