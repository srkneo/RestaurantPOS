using System;
using System.ComponentModel.DataAnnotations;

namespace POSSystem.Models
{
    // PAYFIX1 (owner, 24 Dec 2026): money of a paid bill moved from Cash to UPI or back, one row each time. Never changed or removed.
    // The books and the reports can still tell how the money was first saved.
    public class PaymentChange : TenantEntity
    {
        public const string RestaurantBill = "bill";
        public const string GroceryBill = "retail-sale";

        public int Id { get; set; }
        // Which kind of bill, and its id.
        [MaxLength(20)] public string Kind { get; set; } = RestaurantBill;
        public int DocumentId { get; set; }
        [MaxLength(40)] public string BillNo { get; set; } = string.Empty;
        public decimal Amount { get; set; }
        // True: Cash became UPI. False: UPI became Cash.
        public bool ToUpi { get; set; }
        public DateTime At { get; set; } = DateTime.UtcNow;
        [MaxLength(100)] public string ApprovedBy { get; set; } = string.Empty;
    }
}
