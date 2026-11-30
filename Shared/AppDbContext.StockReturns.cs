using System;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using POSSystem.Inventory;

namespace POSSystem.Data
{
    // ST5b: a credit note puts back exactly what its order's sale took from stock (stock links and recipes), once.
    // Only this business's moves (query filter). Sales from before ST5b have no order id on their moves and are not put back.
    public partial class AppDbContext
    {
        public async Task ReturnStockForOrderAsync(int orderId, string note)
        {
            var moves = await StockMoves.Where(m => m.KitchenOrderId == orderId).ToListAsync();
            if (moves.Count == 0 || moves.Any(m => m.Kind == StockMoveKind.Returned)) return;
            var now = DateTime.UtcNow;
            var text = note.Length > 100 ? note.Substring(0, 100) : note;
            foreach (var used in moves.Where(m => m.Kind == StockMoveKind.Used).GroupBy(m => m.StockItemId))
            {
                var amount = -used.Sum(m => m.Change);
                if (amount <= 0) continue;
                var item = await StockItems.FirstOrDefaultAsync(s => s.Id == used.Key && !s.IsDeleted);
                if (item == null) continue;
                item.Quantity += amount;
                item.UpdatedAt = now;
                StockMoves.Add(new StockMove
                {
                    TenantId = item.TenantId, OutletId = item.OutletId, StockItemId = item.Id, Kind = StockMoveKind.Returned,
                    Change = amount, QuantityAfter = item.Quantity, Note = text, At = now, By = CurrentUserId, KitchenOrderId = orderId
                });
            }
        }
    }
}
