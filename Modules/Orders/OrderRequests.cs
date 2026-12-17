using System;
using System.Collections.Generic;
using POSSystem.Models;

// Request bodies for the order API (kept in the global namespace, as before).

public class OrderRequest
{
    public OrderType? OrderType { get; set; }
    public int? Table { get; set; }
    public string? CustomerName { get; set; }
    public string? CustomerPhone { get; set; }
    // DLV1a: only read for a delivery order.
    public string? DeliveryAddress { get; set; }
    // GUEST1a: number of guests, dine-in only (1 to 99). See POSSystem.Orders.GuestRules.
    public int? Guests { get; set; }
    public List<OrderItemRequest> Items { get; set; } = new();
    public Guid? ClientOrderId { get; set; }
    // OPEN1a: manager PIN typed by a cashier who adds an open item.
    public string? ApproverPin { get; set; }

    // Set by the server from the signed-in user, never read from the request body.
    [System.Text.Json.Serialization.JsonIgnore]
    public string? TakenBy { get; set; }
}

public class OrderItemRequest
{
    public int MenuItemId { get; set; }
    public int Quantity { get; set; } = 1;
    public string? Note { get; set; }
    // Size and extras of the item (see Menu/MenuOptionsEndpoints.cs). Prices always come from the menu.
    public int? VariantId { get; set; }
    public List<int>? AddOnIds { get; set; }
    // ADD1: choices from the dish's add-on groups (Crust, Toppings ...). Rules and prices are checked by the server.
    public List<int>? ChoiceIds { get; set; }
    // Weighed items only: how much, in kg or litres (0.25 = 250 g). The price still comes from the menu.
    public decimal? Measure { get; set; }
    // OPEN1a: an open item has a typed name and price; MenuItemId is then ignored.
    public string? OpenName { get; set; }
    public decimal? OpenPrice { get; set; }
}

public class StatusUpdateRequest
{
    public OrderStatus Status { get; set; }
    public int? Version { get; set; }
}

public class CancelOrderRequest
{
    public string? Reason { get; set; }
    public int Version { get; set; }
}

public class UpdateOrderItemsRequest
{
    public List<OrderItemRequest> Items { get; set; } = new();
    public int Version { get; set; }
    // OPEN1a: manager PIN when a cashier's change has an open item.
    public string? ApproverPin { get; set; }
}
