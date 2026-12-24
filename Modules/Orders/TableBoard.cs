using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using POSSystem.Billing;
using POSSystem.Data;
using POSSystem.Interfaces;
using POSSystem.Models;

namespace POSSystem.Orders
{
    // One table on the POS: Free, Occupied (an open order) or Billed (the bill is printed, not paid yet).
    // TBL1: Section = floor or section of the table (null = none). Amount = the running total of the open order's items
    // (before tax); once the bill is printed, the bill total. Null for a free or paid table.
    public record TableStatusDto(int Id, string TableNumber, string Status, int? OrderId, int? TokenNumber, int? OrderVersion, DateTime? Since,
        string? Section = null, decimal? Amount = null);

    public record MoveTableRequest(int TableId, int Version);

    public static class TableBoard
    {
        // Served still holds the table: the guests are eating until the bill is paid.
        public static readonly OrderStatus[] Open = { OrderStatus.Received, OrderStatus.Preparing, OrderStatus.Ready, OrderStatus.Served };

        // Only today's open orders hold a table. An order left open on an earlier business day is not the
        // table's running tab: new orders (POS or QR) must start fresh so they show on today's kitchen screen.
        public static DateOnly Today(Outlet? outlet) =>
            BusinessClock.BusinessDate(DateTime.UtcNow, outlet?.TimeZone, outlet?.BusinessDayStartHour ?? BusinessClock.DefaultDayStartHour);

        public static async Task<List<TableStatusDto>> Load(AppDbContext db)
        {
            var tables = await db.RestaurantTables.Where(t => t.IsActive && t.OutletId == db.CurrentOutletId)
                .OrderBy(t => t.SortOrder).ThenBy(t => t.Id).Select(t => new { t.Id, t.TableNumber, t.Section }).ToListAsync();
            var ids = tables.Select(t => t.Id).ToList();
            var outlet = await db.Outlets.AsNoTracking().FirstOrDefaultAsync(o => o.Id == db.CurrentOutletId);
            var today = Today(outlet);
            // A table is held by today's open orders, and by paid (completed) orders until staff tap Customer left.
            var held = await db.KitchenOrders
                .Where(o => o.TableId != null && ids.Contains(o.TableId.Value) && o.BusinessDate == today && o.TableFreedAt == null
                    && (Open.Contains(o.Status) || o.Status == OrderStatus.Completed))
                .Select(o => new { o.Id, TableId = o.TableId!.Value, o.TokenNumber, o.Version, o.CreatedAt, o.CompletedAt, o.Status }).ToListAsync();
            var open = held.Where(o => o.Status != OrderStatus.Completed).ToList();
            var orderIds = open.Select(o => o.Id).ToList();
            var unpaid = await db.Bills.Where(b => orderIds.Contains(b.KitchenOrderId) && b.Status == BillStatus.Unpaid && b.DueCustomerId == null)
                .Select(b => new { b.KitchenOrderId, b.Total }).ToListAsync();
            var billed = unpaid.Select(b => b.KitchenOrderId).ToList();
            // TBL1d: paid while the kitchen has not marked the food served yet: the guests paid, so the tile shows Paid.
            // DUE2: a bill on due (pay later) is settled for the table in the same way.
            var paidOpen = await db.Bills.Where(b => orderIds.Contains(b.KitchenOrderId)
                    && (b.Status == BillStatus.Paid || (b.Status == BillStatus.Unpaid && b.DueCustomerId != null)))
                .Select(b => new { b.KitchenOrderId, PaidAt = b.PaidAt ?? b.DueAt }).ToListAsync();
            // TBL1: the running amount of each open order comes from its lines (prices are fixed when the order is placed),
            // rounded per line to paise like the bill does.
            var lines = await db.OrderItems.Where(i => orderIds.Contains(i.KitchenOrderId))
                .Select(i => new { i.KitchenOrderId, i.Quantity, i.UnitPrice }).ToListAsync();
            decimal AmountOf(int orderId)
            {
                var printed = unpaid.FirstOrDefault(b => b.KitchenOrderId == orderId);
                if (printed != null) return printed.Total;
                return lines.Where(l => l.KitchenOrderId == orderId)
                    .Sum(l => Math.Round(l.Quantity * l.UnitPrice, 2, MidpointRounding.AwayFromZero));
            }
            return tables.Select(t =>
            {
                // A table normally has one open order; if an older screen made two, the newest one is the running tab.
                var order = open.Where(o => o.TableId == t.Id).OrderByDescending(o => o.Id).FirstOrDefault();
                var paidNow = order == null ? null : paidOpen.FirstOrDefault(p => p.KitchenOrderId == order.Id);
                if (order != null && paidNow != null)
                    return new TableStatusDto(t.Id, t.TableNumber, "Paid", order.Id, order.TokenNumber, order.Version, paidNow.PaidAt ?? order.CreatedAt, t.Section);
                if (order != null)
                    return new TableStatusDto(t.Id, t.TableNumber, billed.Contains(order.Id) ? "Billed" : "Occupied", order.Id, order.TokenNumber, order.Version, order.CreatedAt,
                        t.Section, AmountOf(order.Id));
                // Paid, guests still at the table: no running tab (a new order starts a new token), Since = paid time.
                var paid = held.Where(o => o.TableId == t.Id && o.Status == OrderStatus.Completed).OrderByDescending(o => o.Id).FirstOrDefault();
                return paid == null
                    ? new TableStatusDto(t.Id, t.TableNumber, "Free", null, null, null, null, t.Section)
                    : new TableStatusDto(t.Id, t.TableNumber, "Paid", null, paid.TokenNumber, null, paid.CompletedAt ?? paid.CreatedAt, t.Section);
            }).ToList();
        }

        // TBL1d: today's open orders on the table whose bill is paid (the kitchen had not marked the food served).
        // DONE1 (Mahesh, 18 Dec 2026): paid, and the guest took the food or left: the order is done and a dine-in table is free
        // again, printed or not. Returns null when done, "not-found", or the reason it was refused.
        public static async Task<string?> Done(AppDbContext db, IOrderService orders, int orderId)
        {
            var order = await db.KitchenOrders.FirstOrDefaultAsync(o => o.Id == orderId);
            if (order == null) return "not-found";
            if (order.Status == OrderStatus.Cancelled) return "This order is cancelled.";
            if (!await db.Bills.AnyAsync(b => b.KitchenOrderId == orderId && (b.Status == BillStatus.Paid || (b.Status == BillStatus.Unpaid && b.DueCustomerId != null))))
                return "Take the payment first.";
            if (order.Status != OrderStatus.Completed)
            {
                try { await orders.UpdateOrderStatus(orderId, OrderStatus.Completed); }
                catch (InvalidOperationException ex) { return ex.Message; }
                catch (OrderConflictException) { return "The order changed. Try again."; }
            }
            var done = await db.KitchenOrders.FirstAsync(o => o.Id == orderId);
            if (done.TableId != null && done.TableFreedAt == null)
            {
                done.TableFreedAt = DateTime.UtcNow;
                await db.SaveChangesAsync();
            }
            return null;
        }

        public static async Task<List<int>> PaidOpenOrders(AppDbContext db, int tableId)
        {
            var outlet = await db.Outlets.AsNoTracking().FirstOrDefaultAsync(o => o.Id == db.CurrentOutletId);
            var today = Today(outlet);
            var ids = await db.KitchenOrders
                .Where(o => o.TableId == tableId && o.BusinessDate == today && o.TableFreedAt == null && Open.Contains(o.Status))
                .Select(o => o.Id).ToListAsync();
            return await db.Bills.Where(b => ids.Contains(b.KitchenOrderId) && (b.Status == BillStatus.Paid || (b.Status == BillStatus.Unpaid && b.DueCustomerId != null)))
                .Select(b => b.KitchenOrderId).ToListAsync();
        }

        // Customer left: the table is free again. Refused while an order on it is still open (not paid or not done).
        public static async Task<string?> Clear(AppDbContext db, int tableId)
        {
            var outlet = await db.Outlets.AsNoTracking().FirstOrDefaultAsync(o => o.Id == db.CurrentOutletId);
            var today = Today(outlet);
            var orders = await db.KitchenOrders
                .Where(o => o.TableId == tableId && o.BusinessDate == today && o.TableFreedAt == null && o.Status != OrderStatus.Cancelled)
                .ToListAsync();
            var open = orders.FirstOrDefault(o => o.Status != OrderStatus.Completed);
            if (open != null) return $"Token {open.TokenNumber} on this table is still open. Take payment (or mark the food delivered) first.";
            var now = DateTime.UtcNow;
            foreach (var o in orders) o.TableFreedAt = now;
            await db.SaveChangesAsync();
            return null;
        }
    }
}
