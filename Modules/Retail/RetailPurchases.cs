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
    // P7-04a: BatchNo and ExpiryDate (yyyy-MM-dd) from the pack, both optional; an expiry date makes a batch.
    public record RetailPurchaseLineRequest(int ProductId, decimal? Quantity, decimal? CostPrice, decimal? Mrp, string? BatchNo = null,
        DateOnly? ExpiryDate = null);

    public record RetailPurchaseRequest(string? Supplier, string? BillNo, DateTime? BillDate, string? Note, List<RetailPurchaseLineRequest>? Lines);

    public record RetailPurchaseRowDto(int Id, string Supplier, string BillNo, DateTime BillDate, int LineCount, decimal Total,
        DateTime CreatedAt, string? CreatedBy, bool Cancelled = false);

    public record RetailPurchaseLineDto(int ProductId, string Name, string Unit, decimal Quantity, decimal CostPrice, decimal? Mrp, decimal LineTotal,
        string? BatchNo = null, DateOnly? ExpiryDate = null);

    public record RetailPurchaseDto(int Id, string Supplier, string BillNo, DateTime BillDate, string? Note, decimal Total,
        DateTime CreatedAt, string? CreatedBy, List<RetailPurchaseLineDto> Lines, int? OrderId = null)
    {
        // SUPFIX1: why and by whom the bill was cancelled; empty for a bill that counts.
        public string? CancelReason { get; init; }
        public string? CancelledBy { get; init; }
    }

    // RTL07b: purchase entry for a grocery outlet. Owners and managers type a supplier's bill; each line adds stock,
    // sets the product's cost price and, when given, its MRP (the selling price never stays above the MRP).
    public static class RetailPurchases
    {
        public const int MaxLines = 200;
        public const int Shown = 100;
        public const decimal MaxPrice = 1000000m;
        private static readonly string[] Keepers = { "admin", "manager" };

        private static IResult Problem(string message) => Results.BadRequest(new { message });

        private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

        public static string SupplierKey(string supplier) => supplier.Trim().ToLowerInvariant();

        private static string? CheckPrice(decimal? price, string what, bool required)
        {
            if (price is not { } p) return required ? $"type the {what}." : null;
            if (p <= 0 || p > MaxPrice) return $"the {what} must be more than 0, up to 10,00,000.";
            if (decimal.Round(p, 2) != p) return $"use at most 2 decimals in the {what}.";
            return null;
        }

        public static async Task<RetailPurchaseDto?> Detail(AppDbContext db, int id)
        {
            var outlet = db.CurrentOutletId;
            var purchase = await db.RetailPurchases.AsNoTracking().Include(p => p.Lines)
                .FirstOrDefaultAsync(p => p.Id == id && p.OutletId == outlet);
            if (purchase == null) return null;
            var ids = purchase.Lines.Select(l => l.RetailProductId).ToList();
            var products = await db.RetailProducts.AsNoTracking().Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id);
            var lines = purchase.Lines.OrderBy(l => l.Id).Select(l =>
            {
                var product = products.GetValueOrDefault(l.RetailProductId);
                return new RetailPurchaseLineDto(l.RetailProductId, product?.Name ?? "", product?.Unit ?? RetailRules.Piece, l.Quantity, l.CostPrice, l.Mrp, l.LineTotal,
                    l.BatchNo, l.ExpiryDate);
            }).ToList();
            return new RetailPurchaseDto(purchase.Id, purchase.Supplier, purchase.BillNo, purchase.BillDate, purchase.Note, purchase.Total,
                purchase.CreatedAt, purchase.CreatedBy, lines, purchase.RetailPurchaseOrderId) { CancelReason = purchase.CancelReason, CancelledBy = purchase.CancelledBy };
        }

        private const string Duplicate = "This supplier's bill is already entered. Open it from the purchase list.";

        // P7-01a: checks a supplier bill and builds it with its stock moves, cost prices and MRPs, without saving. A typed
        // bill and a delivery against a purchase order (RetailPurchaseOrders) use the same checks. Nothing changes when
        // the answer is a refusal.
        public static async Task<(RetailPurchase? Purchase, IResult? Refusal)> BuildAsync(AppDbContext db, RetailPurchaseRequest req)
        {
            var supplier = Clean(req.Supplier);
            if (supplier == null) return (null, Problem("Type the supplier's name."));
            if (supplier.Length > 100) return (null, Problem("Keep the supplier's name to 100 letters."));
            var billNo = Clean(req.BillNo);
            if (billNo == null) return (null, Problem("Type the supplier's bill number."));
            if (billNo.Length > 40) return (null, Problem("Keep the bill number to 40 letters."));
            var note = Clean(req.Note);
            if (note is { Length: > 200 }) return (null, Problem("Keep the note to 200 letters."));
            var billDate = DateTime.SpecifyKind((req.BillDate ?? DateTime.UtcNow).Date, DateTimeKind.Utc);
            // One day of room, because the shop's day in India starts before the UTC day.
            if (billDate > DateTime.UtcNow.Date.AddDays(1)) return (null, Problem("The bill date can't be in the future."));
            var lines = req.Lines ?? new List<RetailPurchaseLineRequest>();
            if (lines.Count == 0) return (null, Problem("Add at least one product."));
            if (lines.Count > MaxLines) return (null, Problem("A purchase can have at most 200 lines. Split the bill in two."));

            var ids = lines.Select(l => l.ProductId).Distinct().ToList();
            var products = await db.RetailProducts.Where(p => ids.Contains(p.Id) && p.IsActive).ToDictionaryAsync(p => p.Id);
            var seen = new HashSet<int>();
            for (var i = 0; i < lines.Count; i++)
            {
                var line = lines[i];
                var n = $"Line {i + 1}: ";
                if (!products.TryGetValue(line.ProductId, out var product)) return (null, Problem(n + "this product is not in your list."));
                if (!seen.Add(line.ProductId)) return (null, Problem(n + "this product is already on the bill. Change the quantity on its first line."));
                if (line.Quantity is not { } quantity) return (null, Problem(n + "type the quantity."));
                var qty = RetailStock.CheckQuantity(quantity, product.Unit, allowZero: false);
                if (qty != null) return (null, Problem(n + qty));
                var price = CheckPrice(line.CostPrice, "cost price", required: true) ?? CheckPrice(line.Mrp, "MRP", required: false);
                if (price != null) return (null, Problem(n + price));
                if (line.CostPrice > (line.Mrp ?? product.Mrp)) return (null, Problem(n + "the cost price is more than the MRP. Check the bill."));
                var batch = RetailBatches.CheckBatch(line.BatchNo, line.ExpiryDate, DateOnly.FromDateTime(billDate));
                if (batch != null) return (null, Problem(n + batch));
            }

            var key = SupplierKey(supplier);
            // GAP03a: the bill number matches in any capitals (st/1001 is ST/1001), and a bill entered at another outlet says so,
            // because this outlet's purchase list doesn't show it.
            var upper = billNo.ToUpperInvariant();
            var enteredAt = await db.RetailPurchases.Where(p => p.SupplierKey == key && p.BillNo.ToUpper() == upper && p.CancelledAt == null)
                .Select(p => (int?)p.OutletId).FirstOrDefaultAsync();
            if (enteredAt is { } at)
                return (null, Results.Conflict(new { message = at == db.CurrentOutletId ? Duplicate : "This supplier's bill is already entered at another shop of this business." }));

            var purchase = new RetailPurchase { Supplier = supplier, SupplierKey = key, BillNo = billNo, BillDate = billDate, Note = note };
            foreach (var line in lines)
            {
                var product = products[line.ProductId];
                var quantity = line.Quantity!.Value;
                var cost = line.CostPrice!.Value;
                var total = decimal.Round(quantity * cost, 2);
                var batchNo = Clean(line.BatchNo);
                purchase.Lines.Add(new RetailPurchaseLine
                {
                    RetailProductId = product.Id, Quantity = quantity, CostPrice = cost, Mrp = line.Mrp, LineTotal = total, BatchNo = batchNo, ExpiryDate = line.ExpiryDate,
                });
                // P7-04a: a line with an expiry date is a batch of this product.
                if (line.ExpiryDate is { } expiry)
                    db.RetailBatches.Add(new RetailBatch { RetailProductId = product.Id, BatchNo = batchNo, ExpiryDate = expiry, Quantity = quantity, Purchase = purchase });
                db.RetailStockMoves.Add(new RetailStockMove { RetailProductId = product.Id, Kind = RetailStockMove.PurchaseKind, Quantity = quantity, Purchase = purchase });
                product.CostPrice = cost;
                if (line.Mrp is { } mrp)
                {
                    product.Mrp = mrp;
                    if (product.SellingPrice > mrp) product.SellingPrice = mrp;
                }
            }
            purchase.Total = purchase.Lines.Sum(l => l.LineTotal);
            return (purchase, null);
        }

        // Saves a built bill (already added to the context) and answers 201 with it, or 409 when the same bill was saved at once.
        public static async Task<IResult> SaveAsync(AppDbContext db, RetailPurchase purchase)
        {
            try
            {
                await db.SaveChangesAsync();
            }
            catch (DbUpdateException)
            {
                // Two people saved the same bill at once; the unique index keeps one.
                if (await db.RetailPurchases.AsNoTracking().AnyAsync(p => p.SupplierKey == purchase.SupplierKey && p.BillNo == purchase.BillNo && p.CancelledAt == null))
                    return Results.Conflict(new { message = Duplicate });
                throw;
            }
            return Results.Created($"/api/retail/purchases/{purchase.Id}", await Detail(db, purchase.Id));
        }

        public static IEndpointRouteBuilder MapRetailPurchaseEndpoints(this IEndpointRouteBuilder app)
        {
            RetailPurchaseCancel.Map(app);
            var group = app.MapGroup("/api/retail/purchases").WithTags("Retail").RequireCapability(Capabilities.Retail)
                .RequireAuthorization(p => p.RequireRole(Keepers));

            // Purchases of this outlet, newest bill first; q matches the supplier or the bill number.
            group.MapGet("", async (string? q, AppDbContext db) =>
            {
                var outlet = db.CurrentOutletId;
                var query = db.RetailPurchases.AsNoTracking().Where(p => p.OutletId == outlet);
                var text = Clean(q);
                if (text != null)
                {
                    var lower = text.ToLowerInvariant();
                    query = query.Where(p => p.SupplierKey.Contains(lower) || p.BillNo.ToLower().Contains(lower));
                }
                var rows = await query.OrderByDescending(p => p.BillDate).ThenByDescending(p => p.Id).Take(Shown)
                    .Select(p => new RetailPurchaseRowDto(p.Id, p.Supplier, p.BillNo, p.BillDate, p.Lines.Count, p.Total, p.CreatedAt, p.CreatedBy, p.CancelledAt != null))
                    .ToListAsync();
                return Results.Ok(rows);
            }).WithName("ListRetailPurchases").WithSummary("Supplier bills entered at this outlet, newest first");

            group.MapGet("/{id:int}", async (int id, AppDbContext db) =>
                await Detail(db, id) is { } dto ? Results.Ok(dto) : Results.NotFound())
                .WithName("GetRetailPurchase").WithSummary("One supplier bill with its lines");

            group.MapPost("", async (RetailPurchaseRequest req, AppDbContext db) =>
            {
                var (purchase, refusal) = await BuildAsync(db, req);
                if (refusal != null) return refusal;
                db.RetailPurchases.Add(purchase!);
                return await SaveAsync(db, purchase!);
            }).WithName("AddRetailPurchase").WithSummary("Enter a supplier bill: stock comes in and cost prices update");

            return app;
        }
    }
}
