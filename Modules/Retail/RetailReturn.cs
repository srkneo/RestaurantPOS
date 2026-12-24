using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using POSSystem.Models;

namespace POSSystem.Retail
{
    // RTL08a (Mahesh, 15 Dec 2026): goods a customer brings back from a paid grocery bill. The owner or manager picks the
    // lines and quantities; the stock comes back in and the money goes back in cash, or by UPI when the bill had UPI.
    public class RetailReturn : TenantEntity
    {
        public const string Cash = "cash";
        public const string Upi = "upi";
        // RTL08b: taken off the customer's khata instead of paid back.
        public const string Khata = "khata";

        public int Id { get; set; }
        public int RetailSaleId { get; set; }
        // The bill number printed on the receipt, kept here so the list of returns needs no join.
        public int SaleNumber { get; set; }
        public decimal Amount { get; set; }
        [MaxLength(5)] public string Refund { get; set; } = Cash;
        [MaxLength(80)] public string Reason { get; set; } = string.Empty;
        // P6-01a (Mahesh, 15 Dec 2026): the shift of the person who gave the money back (cash leaves that drawer).
        public int? RetailShiftId { get; set; }
        // P7-05a (Mahesh, 15 Dec 2026): every return is a credit note, numbered per outlet and financial year
        // (CN/26-27/1). Returns made before P7-05a have none.
        public int? CreditNumber { get; set; }
        [MaxLength(24)] public string? CreditNoteNo { get; set; }
        public int? FinancialYear { get; set; }
        public List<RetailReturnLine> Lines { get; set; } = new();
    }

    public class RetailReturnLine : TenantEntity
    {
        public int Id { get; set; }
        public int RetailReturnId { get; set; }
        // The line's place on the bill (RetailSaleLine.Position), as the receipt shows it.
        public int Position { get; set; }
        public int RetailProductId { get; set; }
        [MaxLength(200)] public string Name { get; set; } = string.Empty;
        [MaxLength(10)] public string Unit { get; set; } = RetailRules.Piece;
        public decimal Quantity { get; set; }
        public decimal Amount { get; set; }
    }
}
