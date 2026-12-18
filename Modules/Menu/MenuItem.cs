using System.ComponentModel.DataAnnotations;

namespace POSSystem.Models
{
    public class MenuItem : TenantEntity
    {
        // v1.7 menu sync: id of the cloud row this was copied from (empty = made on this PC).
        public int? CloudId { get; set; }

        [Key]
        public int Id { get; set; }

        [MaxLength(100)]
        public string Name { get; set; } = string.Empty;

        public decimal Price { get; set; }

        // Category name, kept in step with CategoryId for screens that only need the name.
        public string Category { get; set; } = string.Empty;
        public int? CategoryId { get; set; }

        // Kitchen station that cooks this item; empty = the main kitchen.
        public int? StationId { get; set; }

        [MaxLength(500)]
        public string? Description { get; set; }

        public bool IsVeg { get; set; } = true;

        // Off = sold out for now; the item stays on the owner's menu page.
        public bool IsAvailable { get; set; } = true;

        // FAV1: owner/manager favourite dishes appear first on the POS menu.
        public bool IsFavorite { get; set; }

        // SC1: optional short code typed on the POS (A-Z and 0-9, stored in capitals); unique per outlet among dishes that have one.
        [MaxLength(10)]
        public string? ShortCode { get; set; }

        // GST rate in percent (restaurants usually 5).
        public decimal TaxRate { get; set; } = 5m;

        // GST1a3a: outside GST (alcohol and other items under state VAT): billed on their own bill, never with GST dishes.
        public bool OutsideGst { get; set; }

        // G4a (phase 4 option A): what this row is: a menu dish (every restaurant item), a retail product or a service.
        // Only the column for now; screens and the /api/items aliases come with G4b.
        [MaxLength(10)]
        public string Kind { get; set; } = ItemKinds.Menu;

        // What the price is for: one piece (default), one kg or one litre. Weighed items are sold in any amount (250 g, 1.5 L).
        [MaxLength(10)]
        public string SellUnit { get; set; } = "piece";

        public int SortOrder { get; set; }

        // Deleted items leave the menu but old orders and bills keep them.
        public bool IsDeleted { get; set; }
        // OPEN1a: the one hidden "Open item" of an outlet (stored as deleted, so menus never show it).
        public bool IsOpenItem { get; set; }
        // BOGO1a: buy one get one; the owner or a manager ticks it on the menu form, the cashier applies it on the bill.
        public bool BuyOneGetOne { get; set; }
    }

    public class MenuCategory : TenantEntity
    {
        // v1.7 menu sync: id of the cloud row this was copied from (empty = made on this PC).
        public int? CloudId { get; set; }

        [Key]
        public int Id { get; set; }

        [MaxLength(100)]
        public string Name { get; set; } = string.Empty;

        public int SortOrder { get; set; }
        public bool IsActive { get; set; } = true;

        // Time-based menu: served only between these times of the outlet's day; both empty = all day.
        public TimeOnly? AvailableFrom { get; set; }
        public TimeOnly? AvailableTo { get; set; }
    }
}
