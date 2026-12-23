using System;
using System.Collections.Generic;
using System.Globalization;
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
    public record RetailBatchDto(int Id, int ProductId, string Name, string Unit, string? BatchNo, DateOnly ExpiryDate, int DaysLeft, string Status,
        decimal Received, decimal WrittenOff, decimal Left, decimal Value, string? Supplier, DateTime CreatedAt);

    public record RetailExpiryDto(DateOnly Today, int Days, int Expired, decimal ExpiredValue, int Soon, decimal SoonValue, List<RetailBatchDto> Batches);

    public record RetailProductBatchesDto(int ProductId, string Name, string Unit, decimal OnHand, decimal NotInBatch, List<RetailBatchDto> Batches);

    public record RetailBatchRequest(int ProductId, string? BatchNo, DateOnly? ExpiryDate, decimal? Quantity);

    public record RetailBatchWriteOffRequest(decimal? Quantity, string? Reason, string? Note);

    // P7-04a (Mahesh, 15 Dec 2026): batches and expiry dates of grocery products at an outlet. Batches come from supplier
    // bill lines with an expiry date, or are typed in for stock already in the shop. Sales don't pick a batch: the shop
    // sells the oldest expiry first, so what is left of a product's stock is the newest batches, and stock beyond all
    // batches is "not in a batch" (bought before batches were typed). The expiry list shows batches that are past their
    // date or close to it, and a batch is written off as wastage (RetailStock damage move with a reason). Owners and
    // managers only.
    public static class RetailBatches
    {
        public const string Expired = "expired";
        public const string Soon = "soon";
        public const string Fine = "ok";
        public const int DefaultDays = 30;
        public const int MaxDays = 365;
        public const int MaxYears = 10;
        private static readonly string[] Keepers = { "admin", "manager" };

        private static IResult Problem(string message) => Results.BadRequest(new { message });

        private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

        public static string Day(DateOnly day) => day.ToString("d MMM yyyy", CultureInfo.InvariantCulture);

        // Checks a batch number and expiry date typed with a supplier bill line or a new batch; null when fine.
        public static string? CheckBatch(string? batchNo, DateOnly? expiry, DateOnly from)
        {
            var no = Clean(batchNo);
            if (no is { Length: > 40 }) return "keep the batch number to 40 letters.";
            if (no != null && expiry == null) return $"type the expiry date of batch {no}.";
            if (expiry is not { } e) return null;
            if (e < from) return $"the expiry date {Day(e)} is before {Day(from)}. Check the pack.";
            if (e > from.AddYears(MaxYears)) return $"the expiry date {Day(e)} is more than {MaxYears} years away. Check the pack.";
            return null;
        }

        public static string StatusOf(DateOnly expiry, DateOnly today, int days) =>
            expiry < today ? Expired : expiry.DayNumber - today.DayNumber <= days ? Soon : Fine;

        // What is left of each batch: the stock on hand fills the batches from the newest expiry back, because the oldest
        // expiry is sold first. Returns batch id => left, and what is not in any batch.
        public static (Dictionary<int, decimal> Left, decimal NotInBatch) Allocate(IEnumerable<RetailBatch> batches, decimal onHand)
        {
            var left = new Dictionary<int, decimal>();
            var rest = Math.Max(onHand, 0m);
            foreach (var b in batches.OrderByDescending(b => b.ExpiryDate).ThenByDescending(b => b.Id))
            {
                var room = Math.Max(b.Quantity - b.WrittenOff, 0m);
                var take = Math.Min(room, rest);
                left[b.Id] = take;
                rest -= take;
            }
            return (left, rest);
        }

        private sealed class Loaded
        {
            public List<RetailBatch> Batches = new();
            public Dictionary<int, RetailProduct> Products = new();
            public Dictionary<int, decimal> OnHand = new();
            public Dictionary<int, string> Suppliers = new();
        }

        private static async Task<Loaded> LoadAsync(AppDbContext db, int? productId = null)
        {
            var outlet = db.CurrentOutletId;
            var query = db.RetailBatches.AsNoTracking().Where(b => b.OutletId == outlet);
            if (productId is { } only) query = query.Where(b => b.RetailProductId == only);
            var batches = await query.ToListAsync();
            var ids = batches.Select(b => b.RetailProductId).Distinct().ToList();
            if (productId is { } p && !ids.Contains(p)) ids.Add(p);
            var products = await db.RetailProducts.AsNoTracking().Where(x => ids.Contains(x.Id)).ToDictionaryAsync(x => x.Id);
            var onHand = await RetailStock.OnHandAsync(db, ids);
            var bills = batches.Where(b => b.RetailPurchaseId != null).Select(b => b.RetailPurchaseId!.Value).Distinct().ToList();
            var suppliers = await db.RetailPurchases.AsNoTracking().Where(x => bills.Contains(x.Id)).ToDictionaryAsync(x => x.Id, x => x.Supplier);
            return new Loaded { Batches = batches, Products = products, OnHand = onHand, Suppliers = suppliers };
        }

        private static List<RetailBatchDto> Rows(Loaded data, DateOnly today, int days, out Dictionary<int, decimal> notInBatch)
        {
            var rows = new List<RetailBatchDto>();
            notInBatch = new Dictionary<int, decimal>();
            foreach (var group in data.Batches.GroupBy(b => b.RetailProductId))
            {
                if (!data.Products.TryGetValue(group.Key, out var product)) continue;
                var (left, rest) = Allocate(group, data.OnHand.GetValueOrDefault(group.Key));
                notInBatch[group.Key] = rest;
                foreach (var b in group)
                {
                    var l = left.GetValueOrDefault(b.Id);
                    var value = product.CostPrice is { } cost ? decimal.Round(cost * l, 2) : 0m;
                    rows.Add(new RetailBatchDto(b.Id, product.Id, product.Name, product.Unit, b.BatchNo, b.ExpiryDate, b.ExpiryDate.DayNumber - today.DayNumber,
                        StatusOf(b.ExpiryDate, today, days), b.Quantity, b.WrittenOff, l, value,
                        b.RetailPurchaseId is { } bill ? data.Suppliers.GetValueOrDefault(bill) : null, b.CreatedAt));
                }
            }
            return rows.OrderBy(r => r.ExpiryDate).ThenBy(r => r.Name).ThenBy(r => r.Id).ToList();
        }

        private static async Task<DateOnly> TodayAsync(AppDbContext db)
        {
            var (range, _) = await RetailReports.RangeAsync(db, null, null);
            return range!.From;
        }

        public static IEndpointRouteBuilder MapRetailBatchEndpoints(this IEndpointRouteBuilder app)
        {
            var group = app.MapGroup("/api/retail/batches").WithTags("Retail").RequireCapability(Capabilities.Retail)
                .RequireAuthorization(p => p.RequireRole(Keepers));

            // Batches with stock left that are past their expiry or expire within days (30 unless given); all=true lists
            // every batch with stock left. q matches the product name or the batch number.
            group.MapGet("", async (int? days, bool? all, string? q, AppDbContext db) =>
            {
                var within = days ?? DefaultDays;
                if (within < 0 || within > MaxDays) return Problem($"Pick 0 to {MaxDays} days.");
                var today = await TodayAsync(db);
                var rows = Rows(await LoadAsync(db), today, within, out _).Where(r => r.Left > 0).ToList();
                if (all != true) rows = rows.Where(r => r.Status != Fine).ToList();
                var text = Clean(q)?.ToLowerInvariant();
                if (text != null) rows = rows.Where(r => r.Name.ToLowerInvariant().Contains(text) || (r.BatchNo?.ToLowerInvariant().Contains(text) ?? false)).ToList();
                var expired = rows.Where(r => r.Status == Expired).ToList();
                var soon = rows.Where(r => r.Status == Soon).ToList();
                return Results.Ok(new RetailExpiryDto(today, within, expired.Count, expired.Sum(r => r.Value), soon.Count, soon.Sum(r => r.Value), rows));
            }).WithName("ListRetailBatches").WithSummary("Grocery batches past their expiry or close to it, with the stock left and its value at cost");

            // Every batch of one product with what is left, and the stock that is not in a batch.
            group.MapGet("/product/{productId:int}", async (int productId, AppDbContext db) =>
            {
                var data = await LoadAsync(db, productId);
                if (!data.Products.TryGetValue(productId, out var product)) return Results.NotFound();
                var today = await TodayAsync(db);
                var rows = Rows(data, today, DefaultDays, out var rest);
                var onHand = data.OnHand.GetValueOrDefault(productId);
                return Results.Ok(new RetailProductBatchesDto(productId, product.Name, product.Unit, onHand,
                    rest.TryGetValue(productId, out var r) ? r : Math.Max(onHand, 0m), rows));
            }).WithName("GetRetailProductBatches").WithSummary("The batches of one grocery product and the stock not in a batch");

            // A batch for stock already in the shop (bought before batches were typed). Stock doesn't change.
            group.MapPost("", async (RetailBatchRequest req, AppDbContext db) =>
            {
                var product = await db.RetailProducts.AsNoTracking().FirstOrDefaultAsync(p => p.Id == req.ProductId && p.IsActive);
                if (product == null) return Results.NotFound(new { message = "This product is not in your list." });
                if (req.ExpiryDate == null) return Problem("Type the expiry date.");
                var today = await TodayAsync(db);
                var check = CheckBatch(req.BatchNo, req.ExpiryDate, today.AddYears(-1));
                if (check != null) return Problem(char.ToUpperInvariant(check[0]) + check[1..]);
                if (req.Quantity is not { } quantity) return Problem("Type the quantity in this batch.");
                var qty = RetailStock.CheckQuantity(quantity, product.Unit, allowZero: false);
                if (qty != null) return Problem(qty);
                var data = await LoadAsync(db, product.Id);
                Rows(data, today, DefaultDays, out var rest);
                var free = rest.TryGetValue(product.Id, out var r) ? r : Math.Max(data.OnHand.GetValueOrDefault(product.Id), 0m);
                if (quantity > free)
                    return Problem($"Only {free.ToString("0.###", CultureInfo.InvariantCulture)} of {product.Name} are not in a batch yet. Enter new stock with its supplier bill.");
                var batch = new RetailBatch { RetailProductId = product.Id, BatchNo = Clean(req.BatchNo), ExpiryDate = req.ExpiryDate.Value, Quantity = quantity };
                db.RetailBatches.Add(batch);
                await db.SaveChangesAsync();
                var saved = Rows(await LoadAsync(db, product.Id), today, DefaultDays, out _).First(x => x.Id == batch.Id);
                return Results.Created($"/api/retail/batches/{batch.Id}", saved);
            }).WithName("AddRetailBatch").WithSummary("Add a batch with its expiry date for grocery stock already in the shop");

            // Takes what is left of a batch (or part of it) out of stock as wastage: expired once past its date.
            group.MapPost("/{id:int}/write-off", async (int id, RetailBatchWriteOffRequest req, AppDbContext db) =>
            {
                var outlet = db.CurrentOutletId;
                var batch = await db.RetailBatches.FirstOrDefaultAsync(b => b.Id == id && b.OutletId == outlet);
                if (batch == null) return Results.NotFound();
                var product = await db.RetailProducts.FirstAsync(p => p.Id == batch.RetailProductId);
                var today = await TodayAsync(db);
                var data = await LoadAsync(db, product.Id);
                var row = Rows(data, today, DefaultDays, out _).First(x => x.Id == id);
                if (row.Left <= 0) return Problem("Nothing is left of this batch. The newer stock was sold or counted after it.");
                var quantity = req.Quantity ?? row.Left;
                var qty = RetailStock.CheckQuantity(quantity, product.Unit, allowZero: false);
                if (qty != null) return Problem(qty);
                if (quantity > row.Left) return Problem($"Only {row.Left.ToString("0.###", CultureInfo.InvariantCulture)} {product.Unit} are left in this batch.");
                var reason = Clean(req.Reason)?.ToLowerInvariant() ?? (row.Status == Expired ? RetailWastage.Expired : RetailWastage.Damaged);
                if (!RetailWastage.Reasons.Contains(reason)) return Problem(RetailWastage.PickReason);
                var note = Clean(req.Note) ?? (batch.BatchNo == null ? $"Expiry {Day(batch.ExpiryDate)}" : $"Batch {batch.BatchNo}, expiry {Day(batch.ExpiryDate)}");
                batch.WrittenOff += quantity;
                db.RetailStockMoves.Add(new RetailStockMove
                {
                    RetailProductId = product.Id, Kind = RetailStockMove.Damage, Quantity = -quantity, Reason = reason, Note = note.Length > 80 ? note[..80] : note,
                    CostValue = product.CostPrice is { } cost ? decimal.Round(cost * quantity, 2) : null,
                });
                await db.SaveChangesAsync();
                return Results.Ok(Rows(await LoadAsync(db, product.Id), today, DefaultDays, out _).First(x => x.Id == id));
            }).WithName("WriteOffRetailBatch").WithSummary("Take a grocery batch out of stock as wastage");

            // A batch typed by mistake: only one typed in the shop with nothing written off.
            group.MapDelete("/{id:int}", async (int id, AppDbContext db) =>
            {
                var outlet = db.CurrentOutletId;
                var batch = await db.RetailBatches.FirstOrDefaultAsync(b => b.Id == id && b.OutletId == outlet);
                if (batch == null) return Results.NotFound();
                if (batch.RetailPurchaseId != null) return Problem("This batch came on a supplier bill, so it stays. Write it off if it is not in the shop.");
                if (batch.WrittenOff > 0) return Problem("Part of this batch was written off, so it stays.");
                db.RetailBatches.Remove(batch);
                await db.SaveChangesAsync();
                return Results.NoContent();
            }).WithName("DeleteRetailBatch").WithSummary("Remove a batch typed by mistake");

            return app;
        }
    }
}
