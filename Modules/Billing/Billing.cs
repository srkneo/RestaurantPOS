using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;

namespace POSSystem.Models
{
    // Regular: GST invoice with CGST and SGST. Composition: bill of supply, no tax shown. None: not registered for GST.
    public enum TaxMode
    {
        None,
        Regular,
        Composition
    }

    public enum BillStatus
    {
        Unpaid,
        Paid,
        Void
    }

    public enum PaymentMethod
    {
        Cash,
        Upi,
        Card,
        // Small change the restaurant let go (guest a few rupees short, no coins): closes the bill, the invoice stays as it is.
        Waived,
        // Loyalty points the guest spent on this bill (v2.2); the reference says how many points.
        Points,
        // ADV1a: money taken earlier on an advance order, added by the server when the order's bill is made.
        // Staff can never choose it on a bill, a refund or a tip.
        Advance
    }

    // A bill (invoice) for one order. Never deleted: a void bill keeps its number and shows as void.
    // Names, prices, tax rates and store details are copied when the bill is made, so later menu or store changes do not alter it.
    public class Bill : TenantEntity
    {
        public int Id { get; set; }
        public int KitchenOrderId { get; set; }

        [MaxLength(16)] public string InvoiceNumber { get; set; } = string.Empty;
        public int FinancialYear { get; set; }      // year the financial year starts in (April)
        public int Sequence { get; set; }

        public DateOnly BusinessDate { get; set; }
        public DateTime IssuedAt { get; set; } = DateTime.UtcNow;

        public TaxMode TaxMode { get; set; }
        public bool PricesIncludeTax { get; set; }
        // GST1a3a: bill of dishes outside GST only (tax mode None, no GSTIN), and a GST bill of specified premises (18% note).
        public bool OutsideGst { get; set; }
        public bool SpecifiedPremises { get; set; }

        public decimal ItemsTotal { get; set; }
        public decimal Discount { get; set; }
        public decimal TaxableValue { get; set; }
        public decimal Cgst { get; set; }
        public decimal Sgst { get; set; }
        public decimal RoundOff { get; set; }
        public decimal Total { get; set; }

        public BillStatus Status { get; set; } = BillStatus.Unpaid;
        [MaxLength(200)] public string? VoidReason { get; set; }
        public DateTime? VoidedAt { get; set; }
        [MaxLength(256)] public string? VoidApprovedBy { get; set; }
        public DateTime? CreditedAt { get; set; }     // set when a credit note cancels this bill
        public DateTime? PaidAt { get; set; }

        [MaxLength(60)] public string OrderLabel { get; set; } = string.Empty;
        public int TokenNumber { get; set; }
        [MaxLength(100)] public string? CustomerName { get; set; }
        [MaxLength(20)] public string? CustomerPhone { get; set; }
        // GST1a1: the customer's GSTIN (B2B bill) and address; their name is CustomerName.
        [MaxLength(15)] public string? BuyerGstin { get; set; }
        [MaxLength(300)] public string? BuyerAddress { get; set; }
        // DLV1a: copied from a delivery order when the bill is made, printed under the customer.
        [MaxLength(300)] public string? DeliveryAddress { get; set; }
        // GUEST1a: number of guests of a dine-in order, copied when the bill is made (printed on the bill, used by the Guests report).
        public int? Guests { get; set; }
        // CHG1a: packing and delivery charges on this bill (before tax), copied when the bill is made so a reprint never changes.
        public decimal PackingCharge { get; set; }
        public decimal DeliveryCharge { get; set; }
        // COMP1a: menu value of the complimentary dishes on this bill (they are billed at 0) and why.
        public decimal ComplimentaryValue { get; set; }
        [MaxLength(100)] public string? ComplimentaryReason { get; set; }
        // BOGO1a: buy one get one was applied (kept when more items come on the unpaid bill) and the value it took off.
        public bool BuyOneGetOne { get; set; }
        public decimal BuyOneGetOneValue { get; set; }
        // CATD1a: the discount was given on one category only (copied when the bill is made, so a reprint never changes).
        public int? DiscountCategoryId { get; set; }
        [MaxLength(100)] public string? DiscountCategoryName { get; set; }
        public decimal? DiscountCategoryPercent { get; set; }
        [MaxLength(100)] public string? DiscountReason { get; set; }
        // CPN1a2: the coupon or customer group discount on this bill (copied when the bill is made, so a reprint never changes).
        // CouponUseCounted is true while the coupon's use is counted: the bill was paid and is not void.
        public int? CouponId { get; set; }
        [MaxLength(20)] public string? CouponCode { get; set; }
        public bool CouponUseCounted { get; set; }
        [MaxLength(40)] public string? CustomerGroupName { get; set; }
        public decimal? CustomerGroupPercent { get; set; }
        // DUE1a: the bill is on due (pay later) for this loyalty guest. It stays Unpaid until the guest pays on a later day.
        // DueAmount is what was left to pay when it went on due; DueBy is who put it on due, DueApprovedBy the manager above the limit.
        public int? DueCustomerId { get; set; }
        public DateTime? DueAt { get; set; }
        public decimal? DueAmount { get; set; }
        [MaxLength(256)] public string? DueBy { get; set; }
        [MaxLength(256)] public string? DueApprovedBy { get; set; }
        // BILL1a1: who made the bill and, for dine-in, who took the order; text copied when the bill is made, so a reprint
        // keeps the original names after a staff member is renamed. Empty means the line is not printed.
        [MaxLength(100)] public string? CashierName { get; set; }
        [MaxLength(100)] public string? WaiterName { get; set; }
        // BILL1a3: loyalty points this bill earned and the guest's points right after it, set when a loyalty guest's bill
        // becomes paid (LoyaltyRules.EarnAsync), so a reprint shows the same numbers. Null: no loyalty guest, the line is not printed.
        public int? PointsEarned { get; set; }
        public int? PointsBalance { get; set; }

        [MaxLength(200)] public string RestaurantName { get; set; } = string.Empty;
        [MaxLength(200)] public string OutletName { get; set; } = string.Empty;
        [MaxLength(300)] public string? Address { get; set; }
        [MaxLength(20)] public string? Phone { get; set; }
        [MaxLength(15)] public string? Gstin { get; set; }
        [MaxLength(14)] public string? Fssai { get; set; }
        [MaxLength(300)] public string? Footer { get; set; }
        // BILL1b1: the outlet's bill header when the bill was made (a reprint keeps it after the owner changes it).
        [MaxLength(100)] public string? Header { get; set; }

        public int PrintCount { get; set; }
        public int Version { get; set; } = 1;

        public List<BillLine> Lines { get; set; } = new();
        public List<BillPayment> Payments { get; set; } = new();
    }

    // Money received for a bill. A bill can be paid in parts (split payment); it is Paid when the parts reach the total.
    public class BillPayment
    {
        public int Id { get; set; }
        public int TenantId { get; set; } = 1;
        public int BillId { get; set; }
        public PaymentMethod Method { get; set; }
        public decimal Amount { get; set; }        // counts towards the bill
        public decimal? Tendered { get; set; }     // cash handed over by the customer
        public decimal? Change { get; set; }       // cash given back
        [MaxLength(40)] public string? Reference { get; set; }  // UPI reference, optional
        public DateTime ReceivedAt { get; set; } = DateTime.UtcNow;
        public string? ReceivedBy { get; set; }
    }

    public class BillLine
    {
        public int Id { get; set; }
        public int TenantId { get; set; } = 1;
        public int BillId { get; set; }
        [MaxLength(100)] public string ItemName { get; set; } = string.Empty;
        public int Quantity { get; set; }
        public decimal UnitPrice { get; set; }
        public decimal TaxRate { get; set; }
        public decimal Amount { get; set; }        // quantity x unit price, as on the menu
        public decimal Discount { get; set; }      // this line's share of the bill discount
        public decimal TaxableValue { get; set; }
        public decimal Cgst { get; set; }
        public decimal Sgst { get; set; }
        // BILL1a1: the dish's extras and add-on choices (as on the order, e.g. "Extra cheese, Crust: Thin"), printed under the
        // dish. ItemName still holds the full bill name (dish + options) so reports and old bills are unchanged.
        [MaxLength(500)] public string? Options { get; set; }
        // CHG1a: "Packing" or "Delivery" for a charge line; null for a dish. Item reports leave charge lines out.
        [MaxLength(20)] public string? ChargeKind { get; set; }
        // COMP1a: a complimentary dish (amount 0, no tax); item reports still count its quantity.
        public bool Complimentary { get; set; }
        // BOGO1a: the part of Discount that is the buy one get one offer (the rest is this line's share of the bill discount).
        public decimal OfferDiscount { get; set; }
    }

    // Last invoice number per outlet per financial year. Raised inside the same database transaction as the bill,
    // so numbers have no gaps and two tills never get the same number.
    public class BillCounter
    {
        public int TenantId { get; set; }
        public int OutletId { get; set; }
        public int FinancialYear { get; set; }
        public int LastNumber { get; set; }
    }
}
