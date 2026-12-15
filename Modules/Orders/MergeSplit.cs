using System.Collections.Generic;

namespace POSSystem.Orders
{
    // Merge: another table's open order joins this one (one bill). Split: some items leave for a new order with its own bill.
    public record MergeOrderRequest(int FromOrderId, int Version, int FromVersion);

    public record SplitLine(int OrderItemId, int Quantity);

    public record SplitOrderRequest(List<SplitLine>? Lines, int Version);

    // MOVE1a: move one KOT round (Round) or some items (Lines) of a dine-in order to another table.
    public record MoveItemsRequest(int TargetTableId, int Version, int? Round, List<SplitLine>? Lines);
}
