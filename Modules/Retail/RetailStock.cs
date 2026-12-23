using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Platform;

namespace POSSystem.Retail
{
    public record RetailStockRowDto(int ProductId, string Name, string? LocalName, string Unit, decimal OnHand, decimal? ReorderLevel,
        bool Low, decimal? CostPrice, decimal StockValue);

    // FIX03: By is the person's display name, or their email when they have none; CreatedBy stays the user id.
    // P7-03a: Reason and CostValue of a damage move (wastage).
    public record RetailStockMoveDto(int Id, string Kind, decimal Quantity, int? RetailSaleId, int? RetailPurchaseId, string? Note,
        DateTime CreatedAt, string? CreatedBy, string? By = null, string? Reason = null, decimal? CostValue = null);

    public record RetailStockCountRequest(decimal? Counted, string? Note);

    // P7-03a: Reason is one of RetailWastage.Reasons; with a reason the note is optional, except for other.
    public record RetailStockDamageRequest(decimal? Quantity, string? Note, string? Reason = null);

    public record RetailReorderRequest(decimal? Level);

    // RTL07a: stock on hand for the grocery products of the signed-in outlet, the moves behind it, stock counts with the
    // scanner, damaged or expired goods and the reorder level for low-stock alerts. Owners and managers only.
    public static class RetailStock
    {
        public const int MovesShown = 100;
        public const decimal MaxQuantity = 100000m;
        private static readonly string[] Keepers = { "admin", "manager" };

        private static IResult Problem(string message) => Results.BadRequest(new { message });

        private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

        private static string? Short(string? value) => Clean(value) is { } v && v.Length > 80 ? v[..80] : Clean(value);

        // Whole numbers for pieces and packs, up to 3 decimals for kg and litre; null when fine.
        public static string? CheckQuantity(decimal quantity, string unit, bool allowZero)
        {
            if (quantity < 0 || (!allowZero && quantity == 0) || quantity > MaxQuantity)
                return allowZero ? "The quantity must be 0 or more, up to 1,00,000." : "The quantity must be more than 0, up to 1,00,000.";
            if (RetailRules.IsLoose(unit) ? decimal.Round(quantity, 3) != quantity : decimal.Truncate(quantity) != quantity)
                return RetailRules.IsLoose(unit) ? "Use at most 3 decimals for kg and litre." : "Pieces and packs are counted in whole numbers.";
            return null;
        }

        // Called when a grocery bill is paid: each line takes its quantity out of the outlet's stock.
        public static void AddSaleMoves(AppDbContext db, RetailSale sale)
        {
            foreach (var line in sale.Lines)
                db.RetailStockMoves.Add(new RetailStockMove { RetailProductId = line.RetailProductId, Kind = RetailStockMove.SaleKind, Quantity = -line.Quantity, Sale = sale });
        }

        public static async Task<Dictionary<int, decimal>> OnHandAsync(AppDbContext db, IReadOnlyCollection<int>? productIds = null)
        {
            var outlet = db.CurrentOutletId;
            var moves = db.RetailStockMoves.AsNoTracking().Where(m => m.OutletId == outlet);
            if (productIds != null) moves = moves.Where(m => productIds.Contains(m.RetailProductId));
            return await moves.GroupBy(m => m.RetailProductId).Select(g => new { g.Key, Qty = g.Sum(m => m.Quantity) })
                .ToDictionaryAsync(x => x.Key, x => x.Qty);
        }

        public static RetailStockRowDto Row(RetailProduct p, decimal onHand) =>
            new(p.Id, p.Name, p.LocalName, p.Unit, onHand, p.ReorderLevel, p.ReorderLevel is { } level && onHand <= level,
                p.CostPrice, p.CostPrice is { } cost ? decimal.Round(cost * Math.Max(onHand, 0m), 2) : 0m);

        private static async Task<IResult> RowResult(AppDbContext db, RetailProduct p)
        {
            var onHand = (await OnHandAsync(db, new[] { p.Id })).GetValueOrDefault(p.Id);
            return Results.Ok(Row(p, onHand));
        }

        public static IEndpointRouteBuilder MapRetailStockEndpoints(this IEndpointRouteBuilder app)
        {
            var group = app.MapGroup("/api/retail/stock").WithTags("Retail").RequireCapability(Capabilities.Retail)
                .RequireAuthorization(p => p.RequireRole(Keepers));

            // Active products with their stock; low=true keeps only those at or under their reorder level.
            group.MapGet("", async (string? q, bool? low, AppDbContext db) =>
            {
                var query = db.RetailProducts.AsNoTracking().Where(p => p.IsActive);
                var text = q?.Trim() ?? string.Empty;
                if (text.Length > 0)
                {
                    var lower = text.ToLowerInvariant();
                    var code = RetailRules.NormalizeCode(text);
                    query = query.Where(p => p.Name.ToLower().Contains(lower) || (p.LocalName != null && p.LocalName.Contains(text))
                        || p.ShortCode == code || p.Barcodes.Any(b => b.Code == code));
                }
                var products = await query.OrderBy(p => p.Name).ThenBy(p => p.Id).ToListAsync();
                var onHand = await OnHandAsync(db);
                var rows = products.Select(p => Row(p, onHand.GetValueOrDefault(p.Id)));
                if (low == true) rows = rows.Where(r => r.Low);
                return Results.Ok(rows.ToList());
            }).WithName("ListRetailStock").WithSummary("Stock on hand of the grocery products at this outlet");

            group.MapGet("/{productId:int}/moves", async (int productId, AppDbContext db) =>
            {
                if (!await db.RetailProducts.AnyAsync(p => p.Id == productId)) return Results.NotFound();
                var outlet = db.CurrentOutletId;
                var moves = await db.RetailStockMoves.AsNoTracking().Where(m => m.RetailProductId == productId && m.OutletId == outlet)
                    .OrderByDescending(m => m.Id).Take(MovesShown)
                    .Select(m => new RetailStockMoveDto(m.Id, m.Kind, m.Quantity, m.RetailSaleId, m.RetailPurchaseId, m.Note, m.CreatedAt, m.CreatedBy, null, m.Reason, m.CostValue))
                    .ToListAsync();
                // FIX03 (Mahesh, 15 Dec 2026): name the person behind each move. The ids come from this outlet's own moves.
                var ids = moves.Where(m => !string.IsNullOrEmpty(m.CreatedBy)).Select(m => m.CreatedBy!).Distinct().ToList();
                var people = await db.Users.IgnoreQueryFilters().AsNoTracking().Where(u => ids.Contains(u.Id))
                    .Select(u => new { u.Id, u.DisplayName, u.Email }).ToListAsync();
                var names = people.ToDictionary(p => p.Id, p => string.IsNullOrWhiteSpace(p.DisplayName) ? p.Email : p.DisplayName!.Trim());
                moves = moves.Select(m => m with { By = m.CreatedBy == null ? null : names.GetValueOrDefault(m.CreatedBy) }).ToList();
                return Results.Ok(moves);
            }).WithName("ListRetailStockMoves").WithSummary("The latest stock moves of one grocery product, newest first");

            // A stock count: the counted quantity becomes the stock; the difference is saved as one move.
            group.MapPost("/{productId:int}/count", async (int productId, RetailStockCountRequest req, AppDbContext db) =>
            {
                var product = await db.RetailProducts.FirstOrDefaultAsync(p => p.Id == productId);
                if (product == null) return Results.NotFound();
                if (req.Counted is not { } counted) return Problem("Type the counted quantity.");
                var problem = CheckQuantity(counted, product.Unit, allowZero: true);
                if (problem != null) return Problem(problem);
                var onHand = (await OnHandAsync(db, new[] { productId })).GetValueOrDefault(productId);
                if (counted != onHand)
                {
                    db.RetailStockMoves.Add(new RetailStockMove { RetailProductId = productId, Kind = RetailStockMove.Count, Quantity = counted - onHand, Note = Short(req.Note) });
                    await db.SaveChangesAsync();
                }
                return await RowResult(db, product);
            }).WithName("CountRetailStock").WithSummary("Save a stock count for one grocery product");

            // Damaged, expired or lost goods leave the stock with a reason.
            group.MapPost("/{productId:int}/damage", async (int productId, RetailStockDamageRequest req, AppDbContext db) =>
            {
                var product = await db.RetailProducts.FirstOrDefaultAsync(p => p.Id == productId);
                if (product == null) return Results.NotFound();
                if (req.Quantity is not { } quantity) return Problem("Type the quantity that is damaged.");
                var problem = CheckQuantity(quantity, product.Unit, allowZero: false);
                if (problem != null) return Problem(problem);
                var note = Clean(req.Note);
                // P7-03a: a reason from the list; a note alone still works (old screens) and is reported as other.
                var reason = Clean(req.Reason)?.ToLowerInvariant();
                if (reason != null && !RetailWastage.Reasons.Contains(reason)) return Problem(RetailWastage.PickReason);
                if (reason == null && note == null) return Problem("Say why, for example expired or broken pack.");
                if (reason == RetailWastage.Other && note == null) return Problem("Say what happened when the reason is Other.");
                db.RetailStockMoves.Add(new RetailStockMove
                {
                    RetailProductId = productId, Kind = RetailStockMove.Damage, Quantity = -quantity, Note = Short(note), Reason = reason ?? RetailWastage.Other,
                    CostValue = product.CostPrice is { } cost ? decimal.Round(cost * quantity, 2) : null,
                });
                await db.SaveChangesAsync();
                return await RowResult(db, product);
            }).WithName("DamageRetailStock").WithSummary("Take damaged or expired grocery stock out");

            group.MapPut("/{productId:int}/reorder", async (int productId, RetailReorderRequest req, AppDbContext db) =>
            {
                var product = await db.RetailProducts.FirstOrDefaultAsync(p => p.Id == productId);
                if (product == null) return Results.NotFound();
                if (req.Level is { } level)
                {
                    var problem = CheckQuantity(level, product.Unit, allowZero: true);
                    if (problem != null) return Problem(problem);
                }
                product.ReorderLevel = req.Level;
                await db.SaveChangesAsync();
                return await RowResult(db, product);
            }).WithName("SetRetailReorderLevel").WithSummary("Set the stock level at which a grocery product shows as low");

            return app;
        }
    }
}
