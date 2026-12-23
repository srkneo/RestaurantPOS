using System;
using System.Collections.Generic;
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
    public record RetailStockTakeStartRequest(string? Category, string? Note);

    // Code is a scanned barcode, short code, PLU or weighing scale label; ProductId is a product picked by name. Quantity
    // is what this scan adds: 1 when left empty for pieces and packs.
    public record RetailStockTakeScanRequest(string? Code, int? ProductId, decimal? Quantity);

    public record RetailStockTakeSetRequest(decimal? Counted);

    public record RetailStockTakePostRequest(bool ZeroUncounted);

    public record RetailStockTakeRowDto(int Id, int Number, string? Category, string? Note, string Status, int Products, int Zeroed,
        decimal ShortValue, decimal ExtraValue, DateTime CreatedAt, DateTime? PostedAt);

    // Before and Difference are left out (null) for a cashier, who counts without seeing the stock on hand.
    public record RetailStockTakeLineDto(int ProductId, string Name, string? LocalName, string Unit, decimal Counted, int Scans,
        decimal? Before, decimal? Difference, decimal? Value);

    public record RetailStockTakeDto(int Id, int Number, string? Category, string? Note, string Status, DateTime CreatedAt, string? CreatedBy,
        DateTime? PostedAt, int Counted, int NotCounted, int More, int Less, decimal ShortValue, decimal ExtraValue, int Zeroed,
        List<RetailStockTakeLineDto> Lines);

    public record RetailStockTakeScanDto(int CountId, int ProductId, string Name, string Unit, decimal Added, decimal Counted);

    public record RetailStockTakeMissingDto(int ProductId, string Name, string? LocalName, string Unit, decimal? OnHand);

    // P7-02a (Mahesh, 15 Dec 2026): a full or category stock take for a grocery outlet. The owner or manager starts it;
    // anyone at the counter can scan with a handheld scanner or a phone, and cashiers count blind (they never see the stock
    // on hand). Scans add up; a typed count replaces a product's total; Undo takes one scan back. Posting saves one count
    // move per product (Note "Stock take n") and can set products of the take that nobody counted to 0. Until it is
    // posted, nothing changes stock. Cancel throws the counts away.
    public static class RetailStockTakes
    {
        public const int Shown = 50;
        public const int MissingShown = 200;
        private static readonly string[] Keepers = { "admin", "manager" };
        private static readonly string[] Counters = { "admin", "manager", "cashier" };

        private static IResult Problem(string message) => Results.BadRequest(new { message });

        private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

        private static bool Keeper(ClaimsPrincipal user) => user.IsInRole("admin") || user.IsInRole("manager");

        private static string? UserIdOf(ClaimsPrincipal user) =>
            user.FindFirstValue(ClaimTypes.NameIdentifier) ?? user.FindFirstValue(ClaimTypes.Name);

        public static string Closed(RetailStockTake take) => take.Status == RetailStockTake.Posted
            ? $"Stock take {take.Number} is already posted. Start a new one to count again."
            : $"Stock take {take.Number} was cancelled. Start a new one to count again.";

        // Active products in the take: every active product, or those of its category.
        private static IQueryable<RetailProduct> InTake(AppDbContext db, RetailStockTake take)
        {
            var products = db.RetailProducts.AsNoTracking().Where(p => p.IsActive);
            return take.Category is { } category ? products.Where(p => p.Category == category) : products;
        }

        private static Task<RetailStockTake?> FindAsync(AppDbContext db, int id, bool tracked)
        {
            var outlet = db.CurrentOutletId;
            var takes = db.RetailStockTakes.Include(t => t.Counts).Where(t => t.Id == id && t.OutletId == outlet);
            return (tracked ? takes : takes.AsNoTracking()).FirstOrDefaultAsync();
        }

        // Each counted product: its total, its scans and the stock before its first scan.
        private sealed record StockTakeTotal(int ProductId, decimal Quantity, int Scans, decimal Before);

        private static List<StockTakeTotal> CountsOf(RetailStockTake take) =>
            take.Counts.GroupBy(c => c.RetailProductId)
                .Select(g => new StockTakeTotal(g.Key, g.Sum(c => c.Quantity), g.Count(), g.OrderBy(c => c.Id).First().Before))
                .Where(c => c.Scans > 0).ToList();

        private static async Task<RetailStockTakeDto> DetailAsync(AppDbContext db, RetailStockTake take, bool keeper)
        {
            var counted = CountsOf(take);
            var ids = counted.Select(c => c.ProductId).ToList();
            var products = await db.RetailProducts.AsNoTracking().Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id);
            var lines = counted.Where(c => products.ContainsKey(c.ProductId)).Select(c =>
            {
                var p = products[c.ProductId];
                var diff = c.Quantity - c.Before;
                var value = p.CostPrice is { } cost ? decimal.Round(cost * diff, 2) : (decimal?)null;
                return new RetailStockTakeLineDto(p.Id, p.Name, p.LocalName, p.Unit, c.Quantity, c.Scans,
                    keeper ? c.Before : null, keeper ? diff : null, keeper ? value : null);
            }).OrderBy(l => l.Name).ThenBy(l => l.ProductId).ToList();
            var notCounted = take.Status == RetailStockTake.Open ? await InTake(db, take).CountAsync(p => !ids.Contains(p.Id)) : 0;
            var more = keeper ? lines.Count(l => l.Difference > 0) : 0;
            var less = keeper ? lines.Count(l => l.Difference < 0) : 0;
            var shortValue = take.Status == RetailStockTake.Posted ? take.ShortValue : -lines.Where(l => l.Value < 0).Sum(l => l.Value!.Value);
            var extraValue = take.Status == RetailStockTake.Posted ? take.ExtraValue : lines.Where(l => l.Value > 0).Sum(l => l.Value!.Value);
            return new RetailStockTakeDto(take.Id, take.Number, take.Category, take.Note, take.Status, take.CreatedAt, take.CreatedBy, take.PostedAt,
                lines.Count, notCounted, more, less, keeper ? shortValue : 0m, keeper ? extraValue : 0m, take.Zeroed, lines);
        }

        // The product and quantity for one scan, or a refusal.
        private static async Task<(RetailProduct? Product, decimal Quantity, IResult? Refusal)> ReadScanAsync(AppDbContext db, RetailStockTakeScanRequest req)
        {
            RetailProduct? product = null;
            decimal? fromLabel = null;
            if (req.ProductId is { } productId)
            {
                product = await db.RetailProducts.FirstOrDefaultAsync(p => p.Id == productId && p.IsActive);
            }
            else if (Clean(req.Code) is { } code)
            {
                product = await RetailProductEndpoints.FindByCodeAsync(db, code);
                if (product == null)
                {
                    // A weighing scale's label (weight labels only) counts the kg printed on it.
                    var settings = await RetailSettingsStore.GetAsync(db);
                    var raw = RetailRules.NormalizeCode(code);
                    if (settings.ScaleLabels && RetailScale.ValueOf(settings) == RetailScale.Weight
                        && RetailScale.Read(raw, RetailScale.PrefixOf(settings)) is { Plu: > 0, Value: > 0 } label && RetailRules.ValidEan13(raw))
                    {
                        product = await db.RetailProducts.FirstOrDefaultAsync(p => p.IsActive && p.Plu == label.Plu && p.Unit == "kg");
                        fromLabel = label.Value / 1000m;
                    }
                }
            }
            else
            {
                return (null, 0m, Problem("Scan a barcode, or type the product's code."));
            }
            if (product == null)
                return (null, 0m, Results.NotFound(new { message = "No product has this barcode or short code." }));
            var quantity = req.Quantity ?? fromLabel;
            if (quantity == null)
            {
                if (RetailRules.IsLoose(product.Unit))
                    return (product, 0m, Problem($"Type the {product.Unit} of {product.Name} you counted, for example 0.750."));
                quantity = 1m;
            }
            var problem = RetailStock.CheckQuantity(quantity.Value, product.Unit, allowZero: false);
            return problem != null ? (product, 0m, Problem(problem)) : (product, quantity.Value, null);
        }

        // Adds one count row, with the stock before the product's first row.
        private static async Task<RetailStockTakeCount> AddCountAsync(AppDbContext db, RetailStockTake take, RetailProduct product, decimal quantity)
        {
            var first = take.Counts.Where(c => c.RetailProductId == product.Id).OrderBy(c => c.Id).FirstOrDefault();
            var before = first?.Before ?? (await RetailStock.OnHandAsync(db, new[] { product.Id })).GetValueOrDefault(product.Id);
            var row = new RetailStockTakeCount { RetailStockTakeId = take.Id, RetailProductId = product.Id, Quantity = quantity, Before = before };
            db.RetailStockTakeCounts.Add(row);
            take.Counts.Add(row);
            return row;
        }

        private static decimal TotalOf(RetailStockTake take, int productId) =>
            take.Counts.Where(c => c.RetailProductId == productId).Sum(c => c.Quantity);

        public static IEndpointRouteBuilder MapRetailStockTakeEndpoints(this IEndpointRouteBuilder app)
        {
            var group = app.MapGroup("/api/retail/stock-takes").WithTags("Retail").RequireCapability(Capabilities.Retail)
                .RequireAuthorization(p => p.RequireRole(Counters));

            group.MapGet("", async (AppDbContext db) =>
            {
                var outlet = db.CurrentOutletId;
                var rows = await db.RetailStockTakes.AsNoTracking().Where(t => t.OutletId == outlet).OrderByDescending(t => t.Number).Take(Shown)
                    .Select(t => new RetailStockTakeRowDto(t.Id, t.Number, t.Category, t.Note, t.Status, t.Products, t.Zeroed, t.ShortValue,
                        t.ExtraValue, t.CreatedAt, t.PostedAt))
                    .ToListAsync();
                return Results.Ok(rows);
            }).RequireAuthorization(p => p.RequireRole(Keepers)).WithName("ListRetailStockTakes").WithSummary("Stock takes of this outlet, newest first");

            // The open take of this outlet, or 204 when none is open.
            group.MapGet("/current", async (AppDbContext db, ClaimsPrincipal user) =>
            {
                var outlet = db.CurrentOutletId;
                var take = await db.RetailStockTakes.AsNoTracking().Include(t => t.Counts)
                    .FirstOrDefaultAsync(t => t.OutletId == outlet && t.Status == RetailStockTake.Open);
                return take == null ? Results.NoContent() : Results.Ok(await DetailAsync(db, take, Keeper(user)));
            }).WithName("GetCurrentRetailStockTake").WithSummary("The stock take open at this outlet");

            group.MapGet("/{id:int}", async (int id, AppDbContext db, ClaimsPrincipal user) =>
                await FindAsync(db, id, tracked: false) is { } take ? Results.Ok(await DetailAsync(db, take, Keeper(user))) : Results.NotFound())
                .WithName("GetRetailStockTake").WithSummary("One stock take with its counted products");

            // Products of an open take that nobody has counted yet (first 200 by name), with their stock for the owner or manager.
            group.MapGet("/{id:int}/missing", async (int id, AppDbContext db, ClaimsPrincipal user) =>
            {
                var take = await FindAsync(db, id, tracked: false);
                if (take == null) return Results.NotFound();
                var ids = take.Counts.Select(c => c.RetailProductId).Distinct().ToList();
                var products = await InTake(db, take).Where(p => !ids.Contains(p.Id)).OrderBy(p => p.Name).ThenBy(p => p.Id).Take(MissingShown).ToListAsync();
                var keeper = Keeper(user);
                var onHand = keeper ? await RetailStock.OnHandAsync(db, products.Select(p => p.Id).ToList()) : new Dictionary<int, decimal>();
                return Results.Ok(products.Select(p => new RetailStockTakeMissingDto(p.Id, p.Name, p.LocalName, p.Unit,
                    keeper ? onHand.GetValueOrDefault(p.Id) : null)).ToList());
            }).WithName("ListRetailStockTakeMissing").WithSummary("Products of the stock take that nobody has counted yet");

            group.MapPost("", async (RetailStockTakeStartRequest req, AppDbContext db, ClaimsPrincipal user) =>
            {
                var outlet = db.CurrentOutletId;
                var open = await db.RetailStockTakes.AsNoTracking().FirstOrDefaultAsync(t => t.OutletId == outlet && t.Status == RetailStockTake.Open);
                if (open != null)
                    return Results.Conflict(new { message = $"Stock take {open.Number} is still open. Post it or cancel it before starting another." });
                var category = Clean(req.Category);
                if (category is { Length: > 60 }) return Problem("Use at most 60 characters for the category.");
                var note = Clean(req.Note);
                if (note is { Length: > 80 }) return Problem("Use at most 80 characters for the note.");
                if (category != null)
                {
                    var match = await db.RetailProducts.AsNoTracking().Where(p => p.IsActive && p.Category != null && p.Category.ToLower() == category.ToLower())
                        .Select(p => p.Category).FirstOrDefaultAsync();
                    if (match == null) return Problem($"No product on sale is in the category {category}.");
                    category = match;
                }
                var take = new RetailStockTake { Category = category, Note = note };
                db.RetailStockTakes.Add(take);
                for (var attempt = 0; ; attempt++)
                {
                    take.Number = (await db.RetailStockTakes.Where(t => t.OutletId == outlet).MaxAsync(t => (int?)t.Number) ?? 0) + 1;
                    try
                    {
                        await db.SaveChangesAsync();
                        break;
                    }
                    catch (DbUpdateException) when (attempt < 2)
                    {
                        // Another device started a take at the same moment: a second open take is refused by the index.
                        if (await db.RetailStockTakes.AsNoTracking().AnyAsync(t => t.OutletId == outlet && t.Status == RetailStockTake.Open && t.Id != take.Id))
                        {
                            db.Entry(take).State = EntityState.Detached;
                            return Results.Conflict(new { message = "Another stock take was started at the same moment. Open it from Stock take." });
                        }
                    }
                }
                return Results.Created($"/api/retail/stock-takes/{take.Id}", await DetailAsync(db, take, Keeper(user)));
            }).RequireAuthorization(p => p.RequireRole(Keepers)).WithName("StartRetailStockTake").WithSummary("Start a stock take of all products or one category");

            // One scan adds to the product's count.
            group.MapPost("/{id:int}/scan", async (int id, RetailStockTakeScanRequest req, AppDbContext db) =>
            {
                var take = await FindAsync(db, id, tracked: true);
                if (take == null) return Results.NotFound();
                if (take.Status != RetailStockTake.Open) return Problem(Closed(take));
                var (product, quantity, refusal) = await ReadScanAsync(db, req);
                if (refusal != null) return refusal;
                if (take.Category != null && product!.Category != take.Category)
                    return Problem($"{product.Name} is not in {take.Category}, so it is not part of this stock take.");
                var total = TotalOf(take, product!.Id) + quantity;
                if (total > RetailStock.MaxQuantity) return Problem("The count can't be more than 1,00,000.");
                var row = await AddCountAsync(db, take, product, quantity);
                await db.SaveChangesAsync();
                return Results.Ok(new RetailStockTakeScanDto(row.Id, product.Id, product.Name, product.Unit, quantity, total));
            }).WithName("ScanRetailStockTake").WithSummary("Add one scan or typed quantity to a product's count");

            // A typed total for one product replaces what was scanned (0 is allowed: none on the shelf).
            group.MapPut("/{id:int}/products/{productId:int}", async (int id, int productId, RetailStockTakeSetRequest req, AppDbContext db) =>
            {
                var take = await FindAsync(db, id, tracked: true);
                if (take == null) return Results.NotFound();
                if (take.Status != RetailStockTake.Open) return Problem(Closed(take));
                var product = await db.RetailProducts.FirstOrDefaultAsync(p => p.Id == productId && p.IsActive);
                if (product == null) return Results.NotFound();
                if (take.Category != null && product.Category != take.Category)
                    return Problem($"{product.Name} is not in {take.Category}, so it is not part of this stock take.");
                if (req.Counted is not { } counted) return Problem("Type the counted quantity.");
                var problem = RetailStock.CheckQuantity(counted, product.Unit, allowZero: true);
                if (problem != null) return Problem(problem);
                var had = take.Counts.Any(c => c.RetailProductId == productId);
                var change = counted - TotalOf(take, productId);
                // The first row of a product carries its stock before counting, so a count of 0 still saves a row.
                var row = change != 0 || !had ? await AddCountAsync(db, take, product, change) : null;
                if (row != null) await db.SaveChangesAsync();
                return Results.Ok(new RetailStockTakeScanDto(row?.Id ?? 0, product.Id, product.Name, product.Unit, change, counted));
            }).WithName("SetRetailStockTakeCount").WithSummary("Type the counted total of one product");

            // Undo: takes one scan back (the screen undoes the last scan of this device).
            group.MapDelete("/{id:int}/counts/{countId:int}", async (int id, int countId, AppDbContext db) =>
            {
                var take = await FindAsync(db, id, tracked: true);
                if (take == null) return Results.NotFound();
                if (take.Status != RetailStockTake.Open) return Problem(Closed(take));
                var row = take.Counts.FirstOrDefault(c => c.Id == countId);
                if (row == null) return Results.NotFound();
                var first = take.Counts.Where(c => c.RetailProductId == row.RetailProductId).OrderBy(c => c.Id).First();
                // The stock before counting moves to the product's next row when its first row is taken back.
                if (first.Id == row.Id && take.Counts.Where(c => c.RetailProductId == row.RetailProductId && c.Id != row.Id).OrderBy(c => c.Id).FirstOrDefault() is { } next)
                    next.Before = row.Before;
                db.RetailStockTakeCounts.Remove(row);
                take.Counts.Remove(row);
                await db.SaveChangesAsync();
                var product = await db.RetailProducts.AsNoTracking().FirstAsync(p => p.Id == row.RetailProductId);
                return Results.Ok(new RetailStockTakeScanDto(row.Id, product.Id, product.Name, product.Unit, -row.Quantity, TotalOf(take, product.Id)));
            }).WithName("UndoRetailStockTakeScan").WithSummary("Take one scan back");

            // Saves the differences as count moves. zeroUncounted sets the take's products that nobody counted to 0.
            group.MapPost("/{id:int}/post", async (int id, RetailStockTakePostRequest req, AppDbContext db, ClaimsPrincipal user) =>
            {
                var take = await FindAsync(db, id, tracked: true);
                if (take == null) return Results.NotFound();
                if (take.Status != RetailStockTake.Open) return Problem(Closed(take));
                var counted = CountsOf(take);
                if (counted.Count == 0) return Problem("Count at least one product before posting.");
                var ids = counted.Select(c => c.ProductId).ToList();
                var products = await db.RetailProducts.AsNoTracking().Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id);
                var note = $"Stock take {take.Number}";
                decimal shortValue = 0m, extraValue = 0m;
                foreach (var c in counted)
                {
                    var diff = c.Quantity - c.Before;
                    if (diff == 0) continue;
                    db.RetailStockMoves.Add(new RetailStockMove { RetailProductId = c.ProductId, Kind = RetailStockMove.Count, Quantity = diff, Note = note });
                    var value = products.GetValueOrDefault(c.ProductId)?.CostPrice is { } cost ? decimal.Round(cost * diff, 2) : 0m;
                    if (value < 0) shortValue -= value; else extraValue += value;
                }
                var zeroed = 0;
                if (req.ZeroUncounted)
                {
                    var missing = await InTake(db, take).Where(p => !ids.Contains(p.Id)).ToListAsync();
                    var onHand = await RetailStock.OnHandAsync(db, missing.Select(p => p.Id).ToList());
                    foreach (var p in missing)
                    {
                        var have = onHand.GetValueOrDefault(p.Id);
                        if (have == 0) continue;
                        db.RetailStockMoves.Add(new RetailStockMove { RetailProductId = p.Id, Kind = RetailStockMove.Count, Quantity = -have, Note = note + ", not counted" });
                        zeroed++;
                        var value = p.CostPrice is { } cost ? decimal.Round(cost * have, 2) : 0m;
                        if (have > 0) shortValue += value; else extraValue -= value;
                    }
                }
                take.Status = RetailStockTake.Posted;
                take.Products = counted.Count;
                take.Zeroed = zeroed;
                take.ShortValue = shortValue;
                take.ExtraValue = extraValue;
                take.PostedAt = DateTime.UtcNow;
                take.PostedBy = UserIdOf(user);
                await db.SaveChangesAsync();
                return Results.Ok(await DetailAsync(db, take, keeper: true));
            }).RequireAuthorization(p => p.RequireRole(Keepers)).WithName("PostRetailStockTake").WithSummary("Post the stock take: the counts become the stock");

            group.MapPost("/{id:int}/cancel", async (int id, AppDbContext db) =>
            {
                var take = await FindAsync(db, id, tracked: true);
                if (take == null) return Results.NotFound();
                if (take.Status != RetailStockTake.Open) return Problem(Closed(take));
                take.Status = RetailStockTake.Cancelled;
                await db.SaveChangesAsync();
                return Results.Ok(await DetailAsync(db, take, keeper: true));
            }).RequireAuthorization(p => p.RequireRole(Keepers)).WithName("CancelRetailStockTake").WithSummary("Cancel an open stock take; stock stays as it was");

            return app;
        }
    }
}
