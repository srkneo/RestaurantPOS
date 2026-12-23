using System;
using System.ComponentModel.DataAnnotations;
using System.Linq;

namespace POSSystem.Retail
{
    // RTL05b (docs/architecture.md, Shared product catalog): one master product list owned by the platform and read by
    // every shop, so owners do not type every product by hand. No tenant id and no selling prices: only the last MRP seen,
    // with its date. Tables in the catalog schema.
    public class RetailCatalogItem
    {
        public int Id { get; set; }
        // The maker's EAN-13 barcode, unique in the whole catalog.
        [MaxLength(13)] public string Barcode { get; set; } = string.Empty;
        [MaxLength(200)] public string Name { get; set; } = string.Empty;
        [MaxLength(200)] public string? LocalName { get; set; }
        [MaxLength(100)] public string? Brand { get; set; }
        // As printed on the pack, for example "500 g" or "1 L".
        [MaxLength(40)] public string? PackSize { get; set; }
        [MaxLength(10)] public string Unit { get; set; } = RetailRules.Piece;
        [MaxLength(60)] public string? Category { get; set; }
        [MaxLength(8)] public string? Hsn { get; set; }
        public decimal GstRate { get; set; }
        public decimal? LastMrp { get; set; }
        public DateOnly? MrpSeenOn { get; set; }
        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
        // P6-06c (Mahesh, 15 Dec 2026): where the row came from. "off" rows are from Open Food Facts (ODbL) and a later
        // import may refresh them; "shop" rows were approved from a shop's product and "platform" rows typed by the platform
        // owner; an import never changes those.
        [MaxLength(10)] public string Source { get; set; } = RetailCatalogRules.FromPlatform;
    }

    // RTL05b: a product a shop added whose maker's barcode the catalog does not have yet. It waits on the review list until
    // the platform owner approves it (then every shop finds it) or rejects it. Never holds a selling or cost price.
    public class RetailCatalogSuggestion
    {
        public int Id { get; set; }
        public int FromTenantId { get; set; }
        [MaxLength(13)] public string Barcode { get; set; } = string.Empty;
        [MaxLength(200)] public string Name { get; set; } = string.Empty;
        [MaxLength(200)] public string? LocalName { get; set; }
        [MaxLength(10)] public string Unit { get; set; } = RetailRules.Piece;
        [MaxLength(8)] public string? Hsn { get; set; }
        public decimal GstRate { get; set; }
        public decimal? Mrp { get; set; }
        // waiting, approved or rejected (RetailCatalogRules).
        [MaxLength(10)] public string Status { get; set; } = RetailCatalogRules.Waiting;
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
        public DateTime? DecidedAt { get; set; }
    }

    // RTL05b: review states and checks for the shared catalog.
    public static class RetailCatalogRules
    {
        public const string Waiting = "waiting";
        public const string Approved = "approved";
        public const string Rejected = "rejected";
        // P6-06c: RetailCatalogItem.Source.
        public const string FromOpenFoodFacts = "off";
        public const string FromShop = "shop";
        public const string FromPlatform = "platform";
        public static readonly string[] Statuses = { Waiting, Approved, Rejected };
        public const int SearchLimit = 20;
        public const decimal MaxMrp = 1000000m;

        public static string? Check(string name, string? localName, string? brand, string? packSize, string unit, string? category,
            string? hsn, decimal gstRate, decimal? mrp)
        {
            if (name.Length == 0 || name.Length > 200) return "Name must be 1 to 200 characters.";
            if (localName is { Length: > 200 }) return "Local name must be at most 200 characters.";
            if (brand is { Length: > 100 }) return "Brand must be at most 100 characters.";
            if (packSize is { Length: > 40 }) return "Pack size must be at most 40 characters.";
            if (category is { Length: > 60 }) return "Category must be at most 60 characters.";
            if (!RetailRules.Units.Contains(unit)) return "Unit must be piece, kg, litre or pack.";
            if (hsn != null && (!hsn.All(char.IsAsciiDigit) || (hsn.Length != 4 && hsn.Length != 6 && hsn.Length != 8)))
                return "HSN must be 4, 6 or 8 digits.";
            if (!RetailRules.GstRates.Contains(gstRate)) return "GST rate must be one of the GST slabs.";
            if (mrp is { } m && (m <= 0 || m > MaxMrp)) return "MRP must be more than 0 and at most 10,00,000.";
            return null;
        }
    }
}
