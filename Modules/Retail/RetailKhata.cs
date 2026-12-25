using System;
using System.ComponentModel.DataAnnotations;
using POSSystem.Models;

namespace POSSystem.Retail
{
    // RTL08b (Mahesh, 15 Dec 2026): khata, the shop's credit book for regular customers. Only customers the owner or
    // manager adds, with a credit limit, can buy on khata, so a shop with no customers has no khata (off by default).
    public class RetailCustomer : TenantEntity
    {
        public int Id { get; set; }
        [MaxLength(60)] public string Name { get; set; } = string.Empty;
        // 10 digits, unique per business when given.
        [MaxLength(10)] public string? Phone { get; set; }
        public decimal CreditLimit { get; set; }
        public bool IsActive { get; set; } = true;
        // KHR1: when a reminder was opened last in WhatsApp or SMS.
        public DateTime? RemindedAt { get; set; }
        [MaxLength(100)] public string? Note { get; set; }
    }

    // One line in a customer's khata. A bill puts money on it; a payment or a return takes money off it.
    public class RetailKhataEntry : TenantEntity
    {
        public const string Bill = "bill";
        public const string Payment = "payment";
        public const string Return = "return";

        public int Id { get; set; }
        public int RetailCustomerId { get; set; }
        [MaxLength(10)] public string Kind { get; set; } = Bill;
        // Above 0; the kind says which way it goes. Only a payment that was typed wrong is taken back with a minus (KHFIX1).
        public decimal Amount { get; set; }
        // How a payment came in: cash or upi. Empty for bills and returns.
        [MaxLength(4)] public string? Mode { get; set; }
        public int? RetailSaleId { get; set; }
        // Set when a bill is paid on khata, so the bill and its khata line are saved together.
        public RetailSale? Sale { get; set; }
        [MaxLength(100)] public string? Note { get; set; }
        // P6-01a (Mahesh, 15 Dec 2026): the shift a payment was taken in (cash goes into that drawer).
        public int? RetailShiftId { get; set; }
        // KHFIX1 (owner, 24 Dec 2026): this line takes back that payment. A khata line is never changed or removed.
        public int? CorrectsId { get; set; }
    }
}
