using System.ComponentModel.DataAnnotations;
using POSSystem.Models;

namespace POSSystem.Retail
{
    // RTL07a (docs/architecture.md: a stock ledger of movements, not one quantity): every change to a grocery product's
    // stock at an outlet is one row. Stock on hand is the sum of the rows. Sales go out, purchases come in, a count or
    // damage corrects it. Stock may go below 0 when a shop sells before entering its purchase.
    public class RetailStockMove : TenantEntity
    {
        public const string SaleKind = "sale";
        public const string PurchaseKind = "purchase";
        public const string Count = "count";
        public const string Damage = "damage";
        public const string Return = "return";

        public int Id { get; set; }
        public int RetailProductId { get; set; }
        [MaxLength(10)] public string Kind { get; set; } = Count;
        // Signed: in is above 0, out is below 0. Pieces and packs whole; kg and litre up to 3 decimals.
        public decimal Quantity { get; set; }
        public int? RetailSaleId { get; set; }
        // Set when a bill is paid, so the bill and its stock moves are saved together.
        public RetailSale? Sale { get; set; }
        public int? RetailPurchaseId { get; set; }
        // RTL07b: set when a supplier bill is entered, so the bill and its stock moves are saved together.
        public RetailPurchase? Purchase { get; set; }
        [MaxLength(80)] public string? Note { get; set; }
        // P7-03a (Mahesh, 15 Dec 2026): for damage moves, why the goods left (RetailWastage.Reasons) and what they cost then,
        // so the wastage report keeps the cost of the day even when the cost price changes later.
        [MaxLength(10)] public string? Reason { get; set; }
        public decimal? CostValue { get; set; }
    }
}
