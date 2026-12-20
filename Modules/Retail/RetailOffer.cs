using System.ComponentModel.DataAnnotations;
using POSSystem.Models;

namespace POSSystem.Retail
{
    // RTL11a (Mahesh, 15 Dec 2026): the shop's own offer on one product sold by the piece or pack. Two kinds:
    // "buy 2 get 1 free" (buyget) and "3 for ₹100" (multi). A product has at most one offer on at a time. Offers are
    // switched off, never removed, so old bills keep their offer name.
    public class RetailOffer : TenantEntity
    {
        public const string BuyGet = "buyget";
        public const string Multi = "multi";

        public int Id { get; set; }
        [MaxLength(60)] public string Name { get; set; } = string.Empty;
        [MaxLength(10)] public string Kind { get; set; } = BuyGet;
        public int RetailProductId { get; set; }
        // buyget: the pieces paid for to earn the free ones. multi: the pieces sold together at Price.
        public int Buy { get; set; }
        // buyget: the pieces given free each time (0 for multi).
        public int Free { get; set; }
        // multi: the price of Buy pieces together, GST included (null for buyget).
        public decimal? Price { get; set; }
        public bool IsActive { get; set; } = true;
    }
}
