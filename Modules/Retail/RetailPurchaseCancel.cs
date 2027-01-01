using System;
using System.Linq;
using System.Security.Claims;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Platform;

namespace POSSystem.Retail
{
    public record RetailPurchaseCancelRequest(string? Reason);

    // SUPFIX1 (owner, 24 Dec 2026): a supplier bill typed wrong. Cancelling takes its stock out again, empties its batches and gives each
    // product the cost price of the bill before; the screen then opens the same bill again to type it right. The cancelled bill stays.
    public static class RetailPurchaseCancel
    {
        private static readonly string[] Keepers = { "admin", "manager" };

        private static IResult Problem(string message, int status = 400) => Results.Json(new { message }, statusCode: status);

        // Also called by the Help box (HELP4), which shows a card first.
        public static Func<int, RetailPurchaseCancelRequest, AppDbContext, ClaimsPrincipal, Task<IResult>> CancelAsync { get; } =
            async (int id, RetailPurchaseCancelRequest req, AppDbContext db, ClaimsPrincipal user) =>
            {
                var reason = req.Reason?.Trim();
                if (string.IsNullOrEmpty(reason)) return Problem("Write why the bill is cancelled.");
                if (reason.Length > 80) return Problem("Keep the reason to 80 letters.");
                var outlet = db.CurrentOutletId;
                var bill = await db.RetailPurchases.Include(p => p.Lines).FirstOrDefaultAsync(p => p.Id == id && p.OutletId == outlet);
                if (bill == null) return Problem("This bill was not found.", 404);
                if (bill.CancelledAt != null) return Problem("This bill is cancelled already.", 409);
                if (bill.RetailPurchaseOrderId != null)
                    return Problem("This bill came in on a purchase order, so it can't be cancelled here. Put the stock right with a stock count.");

                bill.CancelledAt = DateTime.UtcNow;
                bill.CancelledBy = RetailShifts.NameOf(user);
                bill.CancelReason = reason;
                var ids = bill.Lines.Select(l => l.RetailProductId).ToList();
                // What this bill brought in goes out again, in the unit the stock is kept in.
                var moves = await db.RetailStockMoves.AsNoTracking().Where(m => m.RetailPurchaseId == bill.Id).ToListAsync();
                foreach (var came in moves.GroupBy(m => m.RetailProductId))
                    db.RetailStockMoves.Add(new RetailStockMove
                    {
                        RetailProductId = came.Key, Kind = RetailStockMove.PurchaseKind, Quantity = -came.Sum(m => m.Quantity), RetailPurchaseId = bill.Id,
                        Note = $"Cancelled: {reason}"[..Math.Min(80, reason.Length + 11)],
                    });
                // Nothing of these batches is left; what was written off already stays written off.
                foreach (var batch in await db.RetailBatches.Where(b => b.RetailPurchaseId == bill.Id).ToListAsync()) batch.Quantity = batch.WrittenOff;
                var before = await db.RetailPurchases.AsNoTracking().Where(p => p.Id != bill.Id && p.CancelledAt == null)
                    .SelectMany(p => p.Lines.Where(l => ids.Contains(l.RetailProductId)).Select(l => new { l.RetailProductId, l.CostPrice, l.Id })).ToListAsync();
                var last = before.GroupBy(l => l.RetailProductId).ToDictionary(g => g.Key, g => g.OrderByDescending(l => l.Id).First().CostPrice);
                foreach (var product in await db.RetailProducts.Where(p => ids.Contains(p.Id)).ToListAsync())
                    if (last.TryGetValue(product.Id, out var cost) && product.CostPrice == bill.Lines.First(l => l.RetailProductId == product.Id).CostPrice)
                        product.CostPrice = cost;
                await db.SaveChangesAsync();
                return Results.Ok(await RetailPurchases.Detail(db, bill.Id));
            };

        public static void Map(IEndpointRouteBuilder app) =>
            app.MapPost("/api/retail/purchases/{id:int}/cancel", CancelAsync)
                .RequireAuthorization(p => p.RequireRole(Keepers)).RequireCapability(Capabilities.Retail).WithTags("Retail")
                .WithName("CancelRetailPurchase").WithSummary("Cancel a supplier bill that was typed wrong: its stock goes out again, the bill stays in the list");
    }
}
