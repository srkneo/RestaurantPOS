using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using POSSystem.Models;

namespace POSSystem.Retail
{
    // RTL03 (Mahesh, 15 Dec 2026): one grocery bill. A held (parked) bill keeps its lines until the cashier pays or removes it.
    // Prices include GST; the lines keep a copy of the name, prices and tax so a paid bill never changes.
    public class RetailSale : TenantEntity
    {
        public const string Held = "held";
        public const string Paid = "paid";

        public int Id { get; set; }
        // 1, 2, 3... per business, given when the bill is paid (null while held).
        public int? Number { get; set; }
        [MaxLength(10)] public string Status { get; set; } = Held;
        [MaxLength(40)] public string? HoldName { get; set; }
        public decimal MrpTotal { get; set; }
        public decimal Gross { get; set; }
        [MaxLength(60)] public string? DiscountName { get; set; }
        // GAP01a (Mahesh, 15 Dec 2026): the shop discount the cashier picked, so a held bill opens with it again.
        public int? RetailDiscountId { get; set; }
        public decimal Discount { get; set; }
        public decimal RoundOff { get; set; }
        public decimal Total { get; set; }
        public decimal Saving { get; set; }
        // Cash and UPI only: the shop takes no card payments.
        public decimal Cash { get; set; }
        public decimal Upi { get; set; }
        // RTL08b: the part of the bill put on a customer's khata, and whose khata it is.
        public decimal Khata { get; set; }
        public int? RetailCustomerId { get; set; }
        public decimal Change { get; set; }
        public DateTime? PaidAt { get; set; }
        public List<RetailSaleLine> Lines { get; set; } = new();
    }

    public class RetailSaleLine : TenantEntity
    {
        public int Id { get; set; }
        public int RetailSaleId { get; set; }
        public int RetailProductId { get; set; }
        public int Position { get; set; }
        [MaxLength(200)] public string Name { get; set; } = string.Empty;
        [MaxLength(200)] public string? LocalName { get; set; }
        [MaxLength(8)] public string? Hsn { get; set; }
        public decimal GstRate { get; set; }
        [MaxLength(10)] public string Unit { get; set; } = RetailRules.Piece;
        public decimal Quantity { get; set; }
        public decimal Mrp { get; set; }
        public decimal Price { get; set; }
        // RTL11a: Total is price x quantity less the line's offer (OfferSaving), before the bill discount.
        public decimal Total { get; set; }
        [MaxLength(60)] public string? OfferName { get; set; }
        public decimal OfferSaving { get; set; }
        // After the bill discount: the value without GST and the GST in it.
        public decimal Taxable { get; set; }
        public decimal Tax { get; set; }
    }

    // RTL03: the discounts the owner allows. A cashier can pick one of these and nothing else.
    public class RetailDiscount : TenantEntity
    {
        public int Id { get; set; }
        [MaxLength(60)] public string Name { get; set; } = string.Empty;
        public decimal Percent { get; set; }
        // The most the discount can take off one bill (null for no limit).
        public decimal? MaxAmount { get; set; }
        public bool IsActive { get; set; } = true;
    }
}
