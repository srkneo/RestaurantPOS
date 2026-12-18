using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;

namespace POSSystem.Inventory
{
    // ST5b: Returned = stock put back by a credit note; never chosen by hand. Keep new kinds at the end.
    public enum StockMoveKind { Purchase, Used, Waste, Count, Returned }

    // Something the outlet keeps in stock (milk, paneer, oil, cups...). Quantity is kept per outlet in its own unit.
    public class StockItem : TenantEntity
    {
        public int Id { get; set; }
        [MaxLength(60)] public string Name { get; set; } = string.Empty;
        [MaxLength(10)] public string Unit { get; set; } = "kg";
        public decimal Quantity { get; set; }
        public decimal LowLevel { get; set; }
        public decimal? CostPerUnit { get; set; }
        public bool IsDeleted { get; set; }
    }

    // Every change to an item's quantity, so the owner can see who bought, used or threw away what.
    public class StockMove : TenantEntity
    {
        public int Id { get; set; }
        public int StockItemId { get; set; }
        public StockMoveKind Kind { get; set; }
        public decimal Change { get; set; }
        public decimal QuantityAfter { get; set; }
        public decimal? Cost { get; set; }
        [MaxLength(100)] public string? Note { get; set; }
        [MaxLength(60)] public string? Supplier { get; set; }
        // ST5b: the order whose sale wrote this Used move (and its Returned move); empty for moves by hand and for sales before ST5b.
        public int? KitchenOrderId { get; set; }
        // EXP1a: a purchase with an expiry date is a batch. Remaining is what is left of it; every decrease of the item takes
        // from the batch that expires first (ExpiryRules.Take). Empty on every other move and on purchases with no date.
        public DateOnly? ExpiresOn { get; set; }
        [MaxLength(30)] public string? Batch { get; set; }
        public decimal? Remaining { get; set; }
        public DateTime At { get; set; } = DateTime.UtcNow;
        public string? By { get; set; }
    }

    public record StockItemRequest(string? Name, string? Unit, decimal? LowLevel, decimal? Quantity);
    // EXP1a: ExpiresOn (yyyy-MM-dd) and Batch only on a purchase; a batch code needs a date.
    public record StockMoveRequest(string? Kind, decimal? Quantity, decimal? Cost, string? Note, string? Supplier = null, string? ExpiresOn = null, string? Batch = null);
    public record StockItemDto(int Id, string Name, string Unit, decimal Quantity, decimal LowLevel, decimal? CostPerUnit, bool IsLow);
    public record StockMoveDto(int Id, string Kind, decimal Change, decimal QuantityAfter, decimal? Cost, string? Note, DateTime At, string? By, string? Supplier = null,
        DateOnly? ExpiresOn = null, string? Batch = null, decimal? Remaining = null);
    public record StockReportLine(int Id, string Name, string Unit, decimal Bought, decimal BoughtCost, decimal Used, decimal Wasted,
        decimal Quantity, decimal? CostPerUnit, decimal? Value);
    public record SupplierTotalDto(string Supplier, int Purchases, decimal Cost);
    public record StockReportDto(DateOnly From, DateOnly To, decimal PurchaseCost, decimal WasteValue, decimal StockValue,
        IReadOnlyList<StockReportLine> Items, IReadOnlyList<SupplierTotalDto> Suppliers);

    public class StockException : Exception
    {
        public string Field { get; }
        public StockException(string field, string message) : base(message) => Field = field;
    }

    public class StockService
    {
        public static readonly string[] Units = { "kg", "g", "l", "ml", "pcs", "pack", "box", "dozen" };
        public const decimal MaxQuantity = 1_000_000m;
        public const decimal MaxCost = 1_000_000m;

        // One change at a time per outlet, so two quick entries never lose each other's quantity.
        private static readonly ConcurrentDictionary<int, SemaphoreSlim> Locks = new();

        private readonly AppDbContext _db;
        public StockService(AppDbContext db) => _db = db;

        private IQueryable<StockItem> Items => _db.StockItems.Where(s => s.OutletId == _db.CurrentOutletId && !s.IsDeleted);

        public static StockItemDto ToDto(StockItem s) =>
            new(s.Id, s.Name, s.Unit, s.Quantity, s.LowLevel, s.CostPerUnit, s.LowLevel > 0 && s.Quantity <= s.LowLevel);

        public static StockMoveDto ToDto(StockMove m) => new(m.Id, m.Kind.ToString(), m.Change, m.QuantityAfter, m.Cost, m.Note, m.At, m.By, m.Supplier,
            m.ExpiresOn, m.Batch, m.Remaining);

        public const int MaxReportDays = 92;

        private async Task<TimeZoneInfo> Zone()
        {
            var tz = await _db.Outlets.Where(o => o.Id == _db.CurrentOutletId).Select(o => o.TimeZone).FirstOrDefaultAsync();
            return BusinessClock.FindZone(tz);
        }

        public async Task<DateOnly> LocalToday() => DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, await Zone()));

        // Days are calendar days of the outlet's time zone. Value uses each item's last purchase price.
        public async Task<StockReportDto> Report(DateOnly from, DateOnly to)
        {
            var zone = await Zone();
            DateTime Utc(DateOnly d) => TimeZoneInfo.ConvertTimeToUtc(DateTime.SpecifyKind(d.ToDateTime(TimeOnly.MinValue), DateTimeKind.Unspecified), zone);
            var start = Utc(from);
            var end = Utc(to.AddDays(1));
            var items = await _db.StockItems.Where(s => s.OutletId == _db.CurrentOutletId).ToListAsync();
            var moves = await _db.StockMoves.Where(m => m.OutletId == _db.CurrentOutletId && m.At >= start && m.At < end).ToListAsync();

            var lines = items.Where(i => !i.IsDeleted || moves.Any(m => m.StockItemId == i.Id)).OrderBy(i => i.Name).Select(i =>
            {
                var mine = moves.Where(m => m.StockItemId == i.Id).ToList();
                var bought = mine.Where(m => m.Kind == StockMoveKind.Purchase).Sum(m => m.Change);
                var boughtCost = mine.Where(m => m.Kind == StockMoveKind.Purchase).Sum(m => m.Cost ?? 0m);
                // ST5b: stock put back by a credit note lowers Used (net used).
                var used = -mine.Where(m => m.Kind == StockMoveKind.Used || m.Kind == StockMoveKind.Returned).Sum(m => m.Change);
                var wasted = -mine.Where(m => m.Kind == StockMoveKind.Waste).Sum(m => m.Change);
                decimal? value = i.CostPerUnit is { } c && !i.IsDeleted
                    ? Math.Round(Math.Max(i.Quantity, 0m) * c, 2, MidpointRounding.AwayFromZero) : null;
                return new StockReportLine(i.Id, i.Name, i.Unit, bought, boughtCost, used, wasted, i.Quantity, i.CostPerUnit, value);
            }).ToList();

            var wasteValue = Math.Round(lines.Sum(l => l.Wasted * (l.CostPerUnit ?? 0m)), 2, MidpointRounding.AwayFromZero);
            var suppliers = moves.Where(m => m.Kind == StockMoveKind.Purchase)
                .GroupBy(m => string.IsNullOrWhiteSpace(m.Supplier) ? "" : m.Supplier!)
                .Select(g => new SupplierTotalDto(g.Key, g.Count(), g.Sum(m => m.Cost ?? 0m)))
                .OrderByDescending(s => s.Cost).ThenBy(s => s.Supplier).ToList();
            return new StockReportDto(from, to, lines.Sum(l => l.BoughtCost), wasteValue, lines.Sum(l => l.Value ?? 0m), lines, suppliers);
        }

        private static decimal Qty(decimal value) => Math.Round(value, 3, MidpointRounding.AwayFromZero);

        public async Task<List<StockItemDto>> List() =>
            (await Items.OrderBy(s => s.Name).ToListAsync()).Select(ToDto).ToList();

        private async Task<(string Name, string Unit, decimal LowLevel)> Check(StockItemRequest r, int? id)
        {
            var name = r.Name?.Trim() ?? "";
            if (name.Length == 0 || name.Length > 60) throw new StockException("name", "Enter a name of up to 60 characters.");
            var unit = Units.FirstOrDefault(u => string.Equals(u, r.Unit?.Trim(), StringComparison.OrdinalIgnoreCase))
                ?? throw new StockException("unit", "Choose a unit from the list.");
            var low = Qty(r.LowLevel ?? 0);
            if (low < 0 || low > MaxQuantity) throw new StockException("lowLevel", "Enter a low level from 0 up to 10,00,000.");
            var lower = name.ToLower();
            if (await Items.AnyAsync(s => s.Id != id && s.Name.ToLower() == lower))
                throw new StockException("name", "An item with this name is already in stock.");
            return (name, unit, low);
        }

        public async Task<StockItemDto> Add(StockItemRequest r)
        {
            var (name, unit, low) = await Check(r, null);
            var opening = Qty(r.Quantity ?? 0);
            if (opening < 0 || opening > MaxQuantity) throw new StockException("quantity", "Enter a quantity from 0 up to 10,00,000.");
            var item = new StockItem { Name = name, Unit = unit, LowLevel = low, Quantity = opening };
            _db.StockItems.Add(item);
            await _db.SaveChangesAsync();
            if (opening > 0)
            {
                _db.StockMoves.Add(new StockMove { StockItemId = item.Id, Kind = StockMoveKind.Count, Change = opening, QuantityAfter = opening, Note = "Opening stock", By = _db.CurrentUserId });
                await _db.SaveChangesAsync();
            }
            return ToDto(item);
        }

        public async Task<StockItemDto?> Update(int id, StockItemRequest r)
        {
            var item = await Items.FirstOrDefaultAsync(s => s.Id == id);
            if (item == null) return null;
            var (name, unit, low) = await Check(r, id);
            item.Name = name;
            item.Unit = unit;
            item.LowLevel = low;
            item.UpdatedAt = DateTime.UtcNow;
            await _db.SaveChangesAsync();
            return ToDto(item);
        }

        // Removed items leave the list; their history stays.
        public async Task<bool> Remove(int id)
        {
            var item = await Items.FirstOrDefaultAsync(s => s.Id == id);
            if (item == null) return false;
            item.IsDeleted = true;
            await _db.SaveChangesAsync();
            return true;
        }

        public async Task<StockItemDto?> Move(int id, StockMoveRequest r)
        {
            if (!Enum.TryParse<StockMoveKind>(r.Kind, true, out var kind) || int.TryParse(r.Kind, out _) || kind == StockMoveKind.Returned)
                throw new StockException("kind", "Choose purchase, used, waste or count.");
            var qty = Qty(r.Quantity ?? -1);
            if (kind == StockMoveKind.Count ? qty < 0 : qty <= 0) throw new StockException("quantity", kind == StockMoveKind.Count ? "Enter the quantity you counted." : "Enter a quantity above 0.");
            if (qty > MaxQuantity) throw new StockException("quantity", "Enter a quantity up to 10,00,000.");
            decimal? cost = r.Cost is { } c ? Math.Round(c, 2, MidpointRounding.AwayFromZero) : null;
            if (cost is < 0 or > MaxCost) throw new StockException("cost", "Enter a cost from 0 up to 10,00,000.");
            if (cost != null && kind != StockMoveKind.Purchase) cost = null;
            var note = r.Note?.Trim();
            if (note is { Length: > 100 }) throw new StockException("note", "The note can be at most 100 characters.");
            var supplier = kind == StockMoveKind.Purchase ? r.Supplier?.Trim() : null;
            if (supplier is { Length: > 60 }) throw new StockException("supplier", "The supplier name can be at most 60 characters.");
            (DateOnly? expires, string? batchCode) = kind == StockMoveKind.Purchase ? await CheckExpiry(r) : (null, null);

            var gate = Locks.GetOrAdd(_db.CurrentOutletId, _ => new SemaphoreSlim(1, 1));
            await gate.WaitAsync();
            try
            {
                var item = await Items.FirstOrDefaultAsync(s => s.Id == id);
                if (item == null) return null;
                var change = kind switch
                {
                    StockMoveKind.Purchase => qty,
                    StockMoveKind.Count => qty - item.Quantity,
                    _ => -qty
                };
                var after = item.Quantity + change;
                if (after < 0) throw new StockException("quantity", $"Only {item.Quantity:0.###} {item.Unit} in stock.");
                item.Quantity = after;
                // EXP1a: a use, waste or lower count takes from the batch that expires first.
                if (change < 0) ExpiryRules.Take(await OpenBatches(item.Id), -change);
                if (kind == StockMoveKind.Purchase && cost is > 0) item.CostPerUnit = Math.Round(cost.Value / qty, 2, MidpointRounding.AwayFromZero);
                item.UpdatedAt = DateTime.UtcNow;
                _db.StockMoves.Add(new StockMove
                {
                    StockItemId = item.Id, Kind = kind, Change = change, QuantityAfter = after, Cost = cost,
                    Note = string.IsNullOrEmpty(note) ? null : note, At = DateTime.UtcNow, By = _db.CurrentUserId,
                    Supplier = string.IsNullOrEmpty(supplier) ? null : supplier,
                    ExpiresOn = expires, Batch = expires == null || string.IsNullOrEmpty(batchCode) ? null : batchCode,
                    Remaining = expires == null ? null : qty
                });
                await _db.SaveChangesAsync();
                return ToDto(item);
            }
            finally
            {
                gate.Release();
            }
        }

        // EXP1a: the expiry date must be a real date from today (outlet time zone) up to 10 years ahead; a batch code needs a date.
        private async Task<(DateOnly? Expires, string? Batch)> CheckExpiry(StockMoveRequest r)
        {
            var batch = r.Batch?.Trim();
            if (batch is { Length: > ExpiryRules.MaxBatchLength }) throw new StockException("batch", "The batch can be at most 30 characters.");
            if (string.IsNullOrWhiteSpace(r.ExpiresOn))
            {
                if (!string.IsNullOrEmpty(batch)) throw new StockException("expiresOn", "Enter the expiry date of this batch.");
                return (null, null);
            }
            if (!DateOnly.TryParseExact(r.ExpiresOn.Trim(), "yyyy-MM-dd", out var expires))
                throw new StockException("expiresOn", "Enter the expiry date like 2026-12-31.");
            var today = await LocalToday();
            if (expires < today) throw new StockException("expiresOn", "This date is already past. Record expired stock as waste.");
            if (expires > today.AddYears(ExpiryRules.MaxYearsAhead)) throw new StockException("expiresOn", "Enter an expiry date within 10 years.");
            return (expires, string.IsNullOrEmpty(batch) ? null : batch);
        }

        private Task<List<StockMove>> OpenBatches(int stockItemId) =>
            _db.StockMoves.Where(m => m.StockItemId == stockItemId && m.OutletId == _db.CurrentOutletId && m.ExpiresOn != null && m.Remaining > 0).ToListAsync();

        // EXP1a: dated stock with something left that expired (before today) or expires within the next days (today counts).
        public async Task<ExpiryListDto> Expiry(int days)
        {
            days = Math.Clamp(days, 0, ExpiryRules.MaxListDays);
            var today = await LocalToday();
            var last = today.AddDays(days);
            var rows = await (from m in _db.StockMoves
                              join s in Items on m.StockItemId equals s.Id
                              where m.OutletId == _db.CurrentOutletId && m.ExpiresOn != null && m.Remaining > 0 && m.ExpiresOn <= last
                              select new { Move = m, s.Name, s.Unit }).ToListAsync();
            var lines = rows.OrderBy(x => x.Move.ExpiresOn).ThenBy(x => x.Name).ThenBy(x => x.Move.Id)
                .Select(x => new ExpiryLineDto(x.Move.Id, x.Move.StockItemId, x.Name, x.Unit, x.Move.Batch, x.Move.ExpiresOn!.Value,
                    x.Move.ExpiresOn!.Value.DayNumber - today.DayNumber, x.Move.Remaining!.Value))
                .ToList();
            return new ExpiryListDto(today, days, lines.Where(l => l.DaysLeft < 0).ToList(), lines.Where(l => l.DaysLeft >= 0).ToList());
        }

        // EXP1a: throws away what is left of one batch: one Waste move ("Expired ..."), the batch is then empty.
        // Takes at most what the item has, so stock never goes below zero by hand.
        public async Task<StockItemDto?> WasteBatch(int batchId)
        {
            var gate = Locks.GetOrAdd(_db.CurrentOutletId, _ => new SemaphoreSlim(1, 1));
            await gate.WaitAsync();
            try
            {
                var batch = await _db.StockMoves.FirstOrDefaultAsync(m => m.Id == batchId && m.OutletId == _db.CurrentOutletId && m.ExpiresOn != null);
                if (batch == null) return null;
                var item = await Items.FirstOrDefaultAsync(s => s.Id == batch.StockItemId);
                if (item == null) return null;
                if (batch.Remaining is not > 0) throw new StockException("batch", "Nothing is left of this batch.");
                var amount = Math.Min(batch.Remaining.Value, Math.Max(item.Quantity, 0m));
                batch.Remaining = 0;
                if (amount > 0)
                {
                    var after = item.Quantity - amount;
                    item.Quantity = after;
                    item.UpdatedAt = DateTime.UtcNow;
                    var label = batch.Batch == null ? $"{batch.ExpiresOn:yyyy-MM-dd}" : $"{batch.Batch} {batch.ExpiresOn:yyyy-MM-dd}";
                    _db.StockMoves.Add(new StockMove
                    {
                        StockItemId = item.Id, Kind = StockMoveKind.Waste, Change = -amount, QuantityAfter = after,
                        Note = $"Expired {label}", At = DateTime.UtcNow, By = _db.CurrentUserId
                    });
                }
                await _db.SaveChangesAsync();
                return ToDto(item);
            }
            finally
            {
                gate.Release();
            }
        }

        public async Task<List<StockMoveDto>?> Moves(int id, int take)
        {
            if (!await Items.AnyAsync(s => s.Id == id)) return null;
            return (await _db.StockMoves.Where(m => m.StockItemId == id && m.OutletId == _db.CurrentOutletId)
                .OrderByDescending(m => m.At).ThenByDescending(m => m.Id).Take(Math.Clamp(take, 1, 200)).ToListAsync())
                .Select(ToDto).ToList();
        }
    }

    public static class StockEndpoints
    {
        private static readonly string[] Managers = { "manager", "admin" };
        private static readonly string[] Staff = { "cashier", "kitchen", "manager", "admin" };

        private static IResult Invalid(StockException e) =>
            Results.ValidationProblem(new Dictionary<string, string[]> { [e.Field] = new[] { e.Message } });

        public static WebApplication MapStockEndpoints(this WebApplication app)
        {
            // C7c: a business without stock gets the C6 403 with "Stock is not in your plan..." on every stock endpoint.
            var group = app.MapGroup("/api/stock").WithTags("Stock").RequireCapability(Capabilities.Stock);

            group.MapGet("/", async (StockService stock) => Results.Ok(await stock.List()))
                .RequireAuthorization(p => p.RequireRole(Staff))
                .WithName("GetStock").WithSummary("Stock items of this outlet, with the ones at or under their low level marked");

            group.MapPost("/", async (StockItemRequest request, StockService stock) =>
            {
                try
                {
                    var item = await stock.Add(request);
                    return Results.Created($"/api/stock/{item.Id}", item);
                }
                catch (StockException e) { return Invalid(e); }
            })
                .RequireAuthorization(p => p.RequireRole(Managers))
                .WithName("AddStockItem").WithSummary("Add a stock item, optionally with its opening quantity");

            group.MapPut("/{id:int}", async (int id, StockItemRequest request, StockService stock) =>
            {
                try
                {
                    var item = await stock.Update(id, request);
                    return item == null ? Results.NotFound() : Results.Ok(item);
                }
                catch (StockException e) { return Invalid(e); }
            })
                .RequireAuthorization(p => p.RequireRole(Managers))
                .WithName("UpdateStockItem").WithSummary("Rename a stock item or change its unit or low level");

            group.MapDelete("/{id:int}", async (int id, StockService stock) =>
                await stock.Remove(id) ? Results.NoContent() : Results.NotFound())
                .RequireAuthorization(p => p.RequireRole(Managers))
                .WithName("RemoveStockItem").WithSummary("Take an item off the stock list (its history stays)");

            group.MapPost("/{id:int}/moves", async (int id, StockMoveRequest request, StockService stock) =>
            {
                try
                {
                    var item = await stock.Move(id, request);
                    return item == null ? Results.NotFound() : Results.Ok(item);
                }
                catch (StockException e) { return Invalid(e); }
            })
                .RequireAuthorization(p => p.RequireRole(Staff))
                .WithName("AddStockMove").WithSummary("Record a purchase, use, waste or a stock count");

            group.MapGet("/report", async (string? from, string? to, StockService stock) =>
            {
                var today = await stock.LocalToday();
                DateOnly start = today, end = today;
                if (!string.IsNullOrWhiteSpace(from) && !DateOnly.TryParseExact(from, "yyyy-MM-dd", out start)) return Results.BadRequest(new { message = "Use from=YYYY-MM-DD." });
                if (!string.IsNullOrWhiteSpace(to) && !DateOnly.TryParseExact(to, "yyyy-MM-dd", out end)) return Results.BadRequest(new { message = "Use to=YYYY-MM-DD." });
                if (string.IsNullOrWhiteSpace(to)) end = string.IsNullOrWhiteSpace(from) ? today : start;
                if (string.IsNullOrWhiteSpace(from)) start = end;
                if (end < start) return Results.BadRequest(new { message = "The end date is before the start date." });
                if (end.DayNumber - start.DayNumber + 1 > StockService.MaxReportDays) return Results.BadRequest(new { message = $"Choose at most {StockService.MaxReportDays} days." });
                return Results.Ok(await stock.Report(start, end));
            })
                .RequireAuthorization(p => p.RequireRole(Managers))
                .WithName("GetStockReport").WithSummary("Bought, used and wasted per item for a range of days, stock value now and supplier totals");

            group.MapGet("/{id:int}/moves", async (int id, int? take, StockService stock) =>
            {
                var list = await stock.Moves(id, take ?? 50);
                return list == null ? Results.NotFound() : Results.Ok(list);
            })
                .RequireAuthorization(p => p.RequireRole(Staff))
                .WithName("GetStockMoves").WithSummary("Latest changes of one stock item");

            // EXP1a: expired and soon-expiring batches (?days=7 by default, 0-90), outlet calendar days.
            group.MapGet("/expiry", async (int? days, StockService stock) => Results.Ok(await stock.Expiry(days ?? ExpiryRules.SoonDays)))
                .RequireAuthorization(p => p.RequireRole(Staff))
                .WithName("GetStockExpiry").WithSummary("Batches that expired or expire within the next days, with what is left of each");

            group.MapPost("/batches/{id:int}/waste", async (int id, StockService stock) =>
            {
                try
                {
                    var item = await stock.WasteBatch(id);
                    return item == null ? Results.NotFound() : Results.Ok(item);
                }
                catch (StockException e) { return Invalid(e); }
            })
                .RequireAuthorization(p => p.RequireRole(Staff))
                .WithName("WasteStockBatch").WithSummary("Record what is left of one batch as waste (expired stock)");

            return app;
        }
    }
}
