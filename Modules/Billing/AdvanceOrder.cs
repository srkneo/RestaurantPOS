using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using POSSystem.Models;

namespace POSSystem.Billing
{
    // ADV1a: an advance order booked for a later time, kept apart from kitchen orders until it is released
    // (see AdvanceOrders.cs), and the advance money taken on it.
    public enum AdvanceStatus { Booked, Released, Cancelled }

    public class AdvanceOrder : TenantEntity
    {
        public int Id { get; set; }
        public OrderType OrderType { get; set; } = OrderType.Takeaway;
        [MaxLength(100)] public string CustomerName { get; set; } = string.Empty;
        [MaxLength(20)] public string CustomerPhone { get; set; } = string.Empty;
        [MaxLength(300)] public string? DeliveryAddress { get; set; }
        public DateTime ScheduledFor { get; set; }              // UTC
        public string ItemsJson { get; set; } = "[]";           // the order lines as asked (menu ids, sizes, extras)
        [MaxLength(500)] public string ItemsText { get; set; } = string.Empty;  // "2 x Chocolate cake (1 kg)" for lists
        public decimal OrderValue { get; set; }                 // menu value when booked (before tax and charges)
        [MaxLength(200)] public string? Note { get; set; }
        public AdvanceStatus Status { get; set; } = AdvanceStatus.Booked;
        public int? KitchenOrderId { get; set; }
        public DateTime? ReleasedAt { get; set; }
        [MaxLength(200)] public string? ReleaseProblem { get; set; }   // why the last release try failed (sold out ...)
        [MaxLength(200)] public string? CancelReason { get; set; }
        public DateTime? CancelledAt { get; set; }
        [MaxLength(256)] public string? BookedBy { get; set; }
        public Guid ClientOrderId { get; set; } = Guid.NewGuid();     // the order made at release uses it, so a retry never makes two
        public int Version { get; set; } = 1;
        public List<AdvancePayment> Payments { get; set; } = new();
    }

    public class AdvancePayment
    {
        public int Id { get; set; }
        public int TenantId { get; set; } = 1;
        public int AdvanceOrderId { get; set; }
        public PaymentMethod Method { get; set; }
        public decimal Amount { get; set; }
        [MaxLength(40)] public string? Reference { get; set; }
        public DateTime ReceivedAt { get; set; } = DateTime.UtcNow;
        [MaxLength(256)] public string? ReceivedBy { get; set; }
        public int? BillId { get; set; }      // the bill it was added to
        public decimal? Used { get; set; }    // how much of it the bill took (the rest is to be returned)
    }
}
