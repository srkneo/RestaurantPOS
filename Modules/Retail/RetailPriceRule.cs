using System;
using System.ComponentModel.DataAnnotations;
using POSSystem.Models;

namespace POSSystem.Retail
{
    // P6-05a (Mahesh, 15 Dec 2026): an owner's price rule. It lowers the selling price of one product (a fixed price or a
    // percent off the MRP), or of every product in a category or of a brand (a percent off the MRP), for all days or between
    // two dates. Rules only lower prices and never go above the MRP: today's price is the lowest of the selling price and
    // every rule that is on today. Rules are switched off, never removed, so the owner can see what ran.
    public class RetailPriceRule : TenantEntity
    {
        public const string ForProduct = "product";
        public const string ForCategory = "category";
        public const string ForBrand = "brand";
        public const string Fixed = "fixed";
        public const string Percent = "percent";

        public int Id { get; set; }
        [MaxLength(60)] public string Name { get; set; } = string.Empty;
        // product, category or brand.
        [MaxLength(10)] public string Scope { get; set; } = ForProduct;
        public int? RetailProductId { get; set; }
        [MaxLength(60)] public string? Category { get; set; }
        [MaxLength(100)] public string? Brand { get; set; }
        // fixed (one product only) or percent (off the MRP).
        [MaxLength(10)] public string Kind { get; set; } = Percent;
        // fixed: the price, GST included.
        public decimal? Price { get; set; }
        // percent: how much comes off the MRP, more than 0 and at most 90.
        public decimal? PercentOff { get; set; }
        // The first and last business day the rule runs (both included); empty means no limit.
        public DateOnly? StartsOn { get; set; }
        public DateOnly? EndsOn { get; set; }
        public bool IsActive { get; set; } = true;
    }
}
