using System;
using System.ComponentModel.DataAnnotations;
using POSSystem.Models;

namespace POSSystem.Retail
{
    // GCASH1 (owner, 24 Dec 2026): cash put into the drawer or taken out of it during a shift at the grocery counter, with the reason:
    // change from the bank, tea, an expense paid from the till. Never changed or removed; a mistake is put right with a move the other way.
    public class RetailCashMove : TenantEntity
    {
        public const string In = "in";
        public const string Out = "out";

        public int Id { get; set; }
        public int RetailShiftId { get; set; }
        [MaxLength(3)] public string Kind { get; set; } = Out;
        public decimal Amount { get; set; }
        [MaxLength(100)] public string Reason { get; set; } = string.Empty;
        public DateTime At { get; set; }
        [MaxLength(100)] public string ByName { get; set; } = string.Empty;
    }
}
