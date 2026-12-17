using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace POSSystem.Models
{
    public enum OrderType
    {
        DineIn,
        Takeaway,
        // DLV1a: sent to the customer's address; never has a table.
        Delivery
    }

    public class KitchenOrder : TenantEntity
    {
        [Key]
        public int Id { get; set; }

        public OrderType OrderType { get; set; } = OrderType.DineIn;

        // Dine-in orders have a table; takeaway orders have a customer name instead.
        public int? TableId { get; set; }

        [ForeignKey("TableId")]
        public RestaurantTable? Table { get; set; }

        [MaxLength(100)]
        public string? CustomerName { get; set; }

        [MaxLength(20)]
        public string? CustomerPhone { get; set; }

        // DLV1a: where a delivery order goes; empty for dine-in and takeaway.
        [MaxLength(300)]
        public string? DeliveryAddress { get; set; }

        // GUEST1a: how many guests sit at a dine-in order (1 to 99); empty when not asked or not dine-in.
        public int? Guests { get; set; }

        // COMP1a: why dishes of this order are complimentary (3 to 100 characters).
        [MaxLength(100)]
        public string? ComplimentaryReason { get; set; }

        public List<OrderItem> Items { get; set; } = new List<OrderItem>();
        public OrderStatus Status { get; set; } = OrderStatus.Received;

        // Token restarts every business day per outlet (see BusinessClock and OrderCounter).
        public int TokenNumber { get; set; }
        public DateOnly BusinessDate { get; set; }

        public Guid ClientOrderId { get; set; } = Guid.NewGuid();

        // Goes up on every change; a screen sending an older version gets "changed on another screen".
        public int Version { get; set; } = 1;

        public DateTime? PreparingAt { get; set; }
        public DateTime? ReadyAt { get; set; }
        public DateTime? CalledAt { get; set; }
        public DateTime? CompletedAt { get; set; }

        // When staff tapped Customer left: from then on this order no longer holds its table.
        public DateTime? TableFreedAt { get; set; }
        public DateTime? CancelledAt { get; set; }

        [MaxLength(200)]
        public string? CancelReason { get; set; }

        // Name of the staff member who took the order (the waiter in captain mode); tips go to this person.
        [MaxLength(100)]
        public string? TakenBy { get; set; }
    }

    // Last token handed out per outlet per business day. Increased in one database statement, so two tills never get the same token.
    public class OrderCounter
    {
        public int TenantId { get; set; }
        public int OutletId { get; set; }
        public DateOnly BusinessDate { get; set; }
        public int LastToken { get; set; }
    }
}
