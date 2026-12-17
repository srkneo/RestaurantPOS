using POSSystem.Models;
using System;
using System.Collections.Generic;
using System.Threading.Tasks;

namespace POSSystem.Interfaces
{
    public interface IOrderService
    {
        Task<List<KitchenOrder>> GetOrders(DateOnly? businessDate = null);
        Task<KitchenOrder?> GetOrder(int id);
        Task<KitchenOrder> CreateOrder(OrderRequest orderRequest);
        // ADV1a: checks and prices lines like a new order, without saving; sold out and serving hours are not checked
        // (an advance order is for later; they are checked when it is released).
        Task<List<OrderItem>> PriceItems(List<OrderItemRequest>? items);
        Task CompleteOrder(int id);
        Task UpdateOrderStatus(int id, OrderStatus status);
        Task UpdateOrderStatus(int id, OrderStatus status, int? version);
        Task<KitchenOrder> CancelOrder(int id, string? reason, int version);
        Task<KitchenOrder> UpdateOrderItems(int id, List<OrderItemRequest> items, int version);
        Task<KitchenOrder> AddItems(int id, List<OrderItemRequest> items, int version);
        Task<KitchenOrder> MoveTable(int id, int tableId, int version);
        Task<KitchenOrder> MergeInto(int id, int fromOrderId, int version, int fromVersion);
        Task<KitchenOrder> Split(int id, List<POSSystem.Orders.SplitLine>? lines, int version);
        Task<(KitchenOrder Source, KitchenOrder Target)> MoveItems(int id, POSSystem.Orders.MoveItemsRequest request);
    }

    // The order was changed on another screen since this screen loaded it.
    public class OrderConflictException : Exception
    {
        public OrderConflictException(string message) : base(message) { }
    }

    // The order exists but is not in a state that allows this change (e.g. cooking started).
    public class OrderStateException : InvalidOperationException
    {
        public OrderStateException(string message) : base(message) { }
    }
}
