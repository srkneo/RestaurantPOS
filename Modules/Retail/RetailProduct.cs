using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using POSSystem.Models;

namespace POSSystem.Retail
{
    // RTL01 (Mahesh, 15 Dec 2026): a product a grocery or supermarket counter sells. Kept in the Retail module's own
    // tables (schema retail): retail never uses menu items, tables, tokens or kitchen stations (RetailGuardTests).
    public class RetailProduct : TenantEntity
    {
        public int Id { get; set; }
        [MaxLength(200)] public string Name { get; set; } = string.Empty;
        // The name in Gujarati or Hindi, as the owner types it; searched as typed and printed under the name.
        [MaxLength(200)] public string? LocalName { get; set; }
        // SBP1: how suppliers write this product on their bills, one name in each line, learnt when the owner picks it.
        [MaxLength(1000)] public string? BillNames { get; set; }
        // A short code the cashier can type instead of scanning (loose items, items without a barcode).
        [MaxLength(20)] public string? ShortCode { get; set; }
        // P6-04a (Mahesh, 15 Dec 2026): the PLU, a number from 1 to 99999 the weighing scale knows the item by. The cashier can
        // type it too. Unique in a business.
        public int? Plu { get; set; }
        // P6-05a (Mahesh, 15 Dec 2026): the shelf group and the maker, as the owner types them ("Soap", "Lifebuoy"). Owner price
        // rules can lower the price of a whole category or brand.
        [MaxLength(60)] public string? Category { get; set; }
        [MaxLength(100)] public string? Brand { get; set; }
        [MaxLength(8)] public string? Hsn { get; set; }
        // GST rate in percent, included in the selling price (shop prices in India include GST).
        public decimal GstRate { get; set; }
        public decimal Mrp { get; set; }
        // Never more than the MRP.
        public decimal SellingPrice { get; set; }
        // What the shop paid; owners and managers only.
        public decimal? CostPrice { get; set; }
        // piece, kg, litre or pack (kg and litre are sold by weight or volume, in 3 decimals).
        [MaxLength(10)] public string Unit { get; set; } = RetailRules.Piece;
        public bool IsActive { get; set; } = true;
        // RTL07a: at or under this stock the product shows as low; empty means no alert.
        public decimal? ReorderLevel { get; set; }
        public List<RetailBarcode> Barcodes { get; set; } = new();
    }

    // RTL01: one product can have several barcodes (the maker's EAN-13 and the shop's own codes). A code is unique in a business.
    public class RetailBarcode : TenantEntity
    {
        public int Id { get; set; }
        public int RetailProductId { get; set; }
        [MaxLength(32)] public string Code { get; set; } = string.Empty;
    }
}
