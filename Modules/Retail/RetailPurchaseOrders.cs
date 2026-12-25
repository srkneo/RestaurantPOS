using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Platform;

namespace POSSystem.Retail
{
    public record RetailPurchaseOrderLineRequest(int ProductId, decimal? Quantity, decimal? CostPrice);

    public record RetailPurchaseOrderRequest(string? Supplier, string? SupplierPhone, DateOnly? ExpectedOn, string? Note,
        List<RetailPurchaseOrderLineRequest>? Lines);

    public record RetailPurchaseOrderReceiveRequest(string? BillNo, DateTime? BillDate, string? Note, List<RetailPurchaseLineRequest>? Lines);

    public record RetailPurchaseOrderRowDto(int Id, int Number, string Supplier, string Status, DateOnly? ExpectedOn, int LineCount, decimal Total,
        DateTime CreatedAt, DateTime? SentAt);

    public record RetailPurchaseOrderLineDto(int ProductId, string Name, string Unit, decimal Quantity, decimal? CostPrice, decimal Received,
        decimal Left, decimal Mrp);

    public record RetailPurchaseOrderDeliveryDto(int Id, string BillNo, DateTime BillDate, decimal Total);

    public record RetailPurchaseOrderDto(int Id, int Number, string Supplier, string? SupplierPhone, DateOnly? ExpectedOn, string? Note, string Status,
        decimal Total, DateTime CreatedAt, string? CreatedBy, DateTime? SentAt, DateTime? ClosedAt, List<RetailPurchaseOrderLineDto> Lines,
        List<RetailPurchaseOrderDeliveryDto> Deliveries, string Text);

    public record RetailPurchaseOrderSuggestionDto(int ProductId, string Name, string Unit, decimal OnHand, decimal ReorderLevel, decimal OnOrder,
        decimal Quantity, decimal? CostPrice);

    // P7-01a (Mahesh, 15 Dec 2026): purchase orders for a grocery outlet, beside the supplier bills of RTL07b. The owner or
    // manager makes a draft (or fills one from the low-stock list), sends it (the screen shares the order text on WhatsApp
    // or SMS from the phone; the server sends nothing), and receives the goods against it. Each delivery is a supplier
    // bill built by RetailPurchases.BuildAsync, so stock, cost prices, MRP and the duplicate-bill check work as for a typed bill.
    public static class RetailPurchaseOrders
    {
        public const int MaxLines = 200;
        public const int Shown = 100;
        private static readonly string[] Keepers = { "admin", "manager" };
        private static readonly string[] Open = { RetailPurchaseOrder.Draft, RetailPurchaseOrder.Sent, RetailPurchaseOrder.Part };

        private static IResult Problem(string message) => Results.BadRequest(new { message });

        private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

        public static string Qty(decimal quantity, string unit) =>
            RetailRules.IsLoose(unit) ? quantity.ToString("0.###") : decimal.Truncate(quantity).ToString("0");

        // A 10-digit Indian mobile number, with or without +91, 0, spaces or dashes; null when it isn't one.
        public static string? Mobile(string? value)
        {
            var digits = new string((value ?? string.Empty).Where(char.IsDigit).ToArray());
            if (digits.Length == 12 && digits.StartsWith("91")) digits = digits[2..];
            else if (digits.Length == 11 && digits.StartsWith("0")) digits = digits[1..];
            return digits.Length == 10 && digits[0] >= '6' ? digits : null;
        }

        // The order as plain text for WhatsApp or SMS: one line per product, in the order they were added.
        public static string Text(RetailPurchaseOrder order, IReadOnlyDictionary<int, RetailProduct> products)
        {
            var text = new StringBuilder();
            text.Append("Purchase order PO-").Append(order.Number).Append('\n');
            text.Append("To: ").Append(order.Supplier).Append('\n');
            if (order.ExpectedOn is { } on) text.Append("Please deliver by ").Append(on.ToString("d MMM yyyy")).Append('\n');
            var n = 1;
            foreach (var line in order.Lines.OrderBy(l => l.Id))
            {
                var product = products.GetValueOrDefault(line.RetailProductId);
                var unit = product?.Unit ?? RetailRules.Piece;
                text.Append(n++).Append(". ").Append(product?.Name ?? "").Append(": ").Append(Qty(line.Quantity, unit)).Append(' ').Append(unit).Append('\n');
            }
            if (!string.IsNullOrEmpty(order.Note)) text.Append("Note: ").Append(order.Note).Append('\n');
            return text.ToString().TrimEnd('\n');
        }

        private static async Task<RetailPurchaseOrder?> FindAsync(AppDbContext db, int id, bool tracked)
        {
            var outlet = db.CurrentOutletId;
            var query = db.RetailPurchaseOrders.Include(o => o.Lines).Where(o => o.Id == id && o.OutletId == outlet);
            return await (tracked ? query : query.AsNoTracking()).FirstOrDefaultAsync();
        }

        private static async Task<RetailPurchaseOrderDto> DetailAsync(AppDbContext db, RetailPurchaseOrder order)
        {
            var ids = order.Lines.Select(l => l.RetailProductId).ToList();
            var products = await db.RetailProducts.AsNoTracking().Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id);
            var lines = order.Lines.OrderBy(l => l.Id).Select(l =>
            {
                var product = products.GetValueOrDefault(l.RetailProductId);
                return new RetailPurchaseOrderLineDto(l.RetailProductId, product?.Name ?? "", product?.Unit ?? RetailRules.Piece, l.Quantity, l.CostPrice,
                    l.Received, Math.Max(0m, l.Quantity - l.Received), product?.Mrp ?? 0m);
            }).ToList();
            var deliveries = await db.RetailPurchases.AsNoTracking().Where(p => p.RetailPurchaseOrderId == order.Id).OrderBy(p => p.Id)
                .Select(p => new RetailPurchaseOrderDeliveryDto(p.Id, p.BillNo, p.BillDate, p.Total)).ToListAsync();
            return new RetailPurchaseOrderDto(order.Id, order.Number, order.Supplier, order.SupplierPhone, order.ExpectedOn, order.Note, order.Status,
                order.Total, order.CreatedAt, order.CreatedBy, order.SentAt, order.ClosedAt, lines, deliveries, Text(order, products));
        }

        private static string? CheckCost(decimal? cost)
        {
            if (cost is not { } c) return null;
            if (c <= 0 || c > RetailPurchases.MaxPrice) return "the cost price must be more than 0, up to 10,00,000.";
            if (decimal.Round(c, 2) != c) return "use at most 2 decimals in the cost price.";
            return null;
        }

        // Checks the header and lines and puts them on the order (new or draft). Nothing changes when the answer is a refusal.
        private static async Task<IResult?> FillAsync(AppDbContext db, RetailPurchaseOrder order, RetailPurchaseOrderRequest req)
        {
            var supplier = Clean(req.Supplier);
            if (supplier == null) return Problem("Type the supplier's name.");
            if (supplier.Length > 100) return Problem("Keep the supplier's name to 100 letters.");
            string? phone = null;
            if (Clean(req.SupplierPhone) != null)
            {
                phone = Mobile(req.SupplierPhone);
                if (phone == null) return Problem("Type the supplier's 10-digit mobile number, or leave it empty.");
            }
            // One day of room, because the shop's day in India starts before the UTC day.
            if (req.ExpectedOn is { } on && on < DateOnly.FromDateTime(DateTime.UtcNow).AddDays(-1))
                return Problem("The delivery date can't be in the past.");
            var note = Clean(req.Note);
            if (note is { Length: > 200 }) return Problem("Keep the note to 200 letters.");
            var lines = req.Lines ?? new List<RetailPurchaseOrderLineRequest>();
            if (lines.Count == 0) return Problem("Add at least one product.");
            if (lines.Count > MaxLines) return Problem("An order can have at most 200 lines. Split it in two.");

            var ids = lines.Select(l => l.ProductId).Distinct().ToList();
            var products = await db.RetailProducts.Where(p => ids.Contains(p.Id) && p.IsActive).ToDictionaryAsync(p => p.Id);
            var seen = new HashSet<int>();
            for (var i = 0; i < lines.Count; i++)
            {
                var line = lines[i];
                var n = $"Line {i + 1}: ";
                if (!products.TryGetValue(line.ProductId, out var product)) return Problem(n + "this product is not in your list.");
                if (!seen.Add(line.ProductId)) return Problem(n + "this product is already on the order. Change the quantity on its first line.");
                if (line.Quantity is not { } quantity) return Problem(n + "type the quantity.");
                var qty = RetailStock.CheckQuantity(quantity, product.Unit, allowZero: false);
                if (qty != null) return Problem(n + qty);
                var cost = CheckCost(line.CostPrice);
                if (cost != null) return Problem(n + cost);
            }

            order.Supplier = supplier;
            order.SupplierKey = RetailPurchases.SupplierKey(supplier);
            order.SupplierPhone = phone;
            order.ExpectedOn = req.ExpectedOn;
            order.Note = note;
            order.Lines.Clear();
            foreach (var line in lines)
                order.Lines.Add(new RetailPurchaseOrderLine { RetailProductId = line.ProductId, Quantity = line.Quantity!.Value, CostPrice = line.CostPrice });
            order.Total = order.Lines.Where(l => l.CostPrice != null).Sum(l => decimal.Round(l.Quantity * l.CostPrice!.Value, 2));
            return null;
        }

        // What is still to come on open orders, per product.
        private static async Task<Dictionary<int, decimal>> OnOrderAsync(AppDbContext db)
        {
            var outlet = db.CurrentOutletId;
            var lines = await db.RetailPurchaseOrders.AsNoTracking().Where(o => o.OutletId == outlet && Open.Contains(o.Status))
                .SelectMany(o => o.Lines).Select(l => new { l.RetailProductId, l.Quantity, l.Received }).ToListAsync();
            return lines.GroupBy(l => l.RetailProductId).ToDictionary(g => g.Key, g => g.Sum(l => Math.Max(0m, l.Quantity - l.Received)));
        }

        public static IEndpointRouteBuilder MapRetailPurchaseOrderEndpoints(this IEndpointRouteBuilder app)
        {
            var group = app.MapGroup("/api/retail/purchase-orders").WithTags("Retail").RequireCapability(Capabilities.Retail)
                .RequireAuthorization(p => p.RequireRole(Keepers));

            // Orders of this outlet, newest first. status=open (the default: draft, sent and part received), all, or one status.
            group.MapGet("", async (string? status, AppDbContext db) =>
            {
                var outlet = db.CurrentOutletId;
                var query = db.RetailPurchaseOrders.AsNoTracking().Where(o => o.OutletId == outlet);
                var wanted = Clean(status)?.ToLowerInvariant() ?? "open";
                if (wanted == "open") query = query.Where(o => Open.Contains(o.Status));
                else if (wanted != "all") query = query.Where(o => o.Status == wanted);
                var rows = await query.OrderByDescending(o => o.Number).Take(Shown)
                    .Select(o => new RetailPurchaseOrderRowDto(o.Id, o.Number, o.Supplier, o.Status, o.ExpectedOn, o.Lines.Count, o.Total, o.CreatedAt, o.SentAt))
                    .ToListAsync();
                return Results.Ok(rows);
            }).WithName("ListRetailPurchaseOrders").WithSummary("Purchase orders of this outlet, newest first");

            // Products at or under their reorder level, with what is already on open orders taken off. The quantity fills the
            // shelf back to twice the reorder level. supplier= keeps the products last bought from that supplier.
            group.MapGet("/suggest", async (string? supplier, AppDbContext db) =>
            {
                var products = await db.RetailProducts.AsNoTracking().Where(p => p.IsActive && p.ReorderLevel != null)
                    .OrderBy(p => p.Name).ThenBy(p => p.Id).ToListAsync();
                var onHand = await RetailStock.OnHandAsync(db);
                var onOrder = await OnOrderAsync(db);
                var low = products.Where(p => onHand.GetValueOrDefault(p.Id) <= p.ReorderLevel!.Value).ToList();
                var key = Clean(supplier) is { } s ? RetailPurchases.SupplierKey(s) : null;
                if (key != null)
                {
                    var outlet = db.CurrentOutletId;
                    var ids = low.Select(p => p.Id).ToList();
                    var bought = await db.RetailPurchases.AsNoTracking().Where(p => p.OutletId == outlet && p.CancelledAt == null)
                        .SelectMany(p => p.Lines.Select(l => new { l.RetailProductId, p.Id, p.SupplierKey }))
                        .Where(x => ids.Contains(x.RetailProductId)).ToListAsync();
                    var last = bought.GroupBy(x => x.RetailProductId).ToDictionary(g => g.Key, g => g.OrderByDescending(x => x.Id).First().SupplierKey);
                    low = low.Where(p => last.GetValueOrDefault(p.Id) == key).ToList();
                }
                var rows = new List<RetailPurchaseOrderSuggestionDto>();
                foreach (var p in low)
                {
                    var have = onHand.GetValueOrDefault(p.Id);
                    var coming = onOrder.GetValueOrDefault(p.Id);
                    var need = p.ReorderLevel!.Value * 2 - have - coming;
                    need = RetailRules.IsLoose(p.Unit) ? decimal.Round(need, 3) : decimal.Ceiling(need);
                    if (need <= 0) continue;
                    if (need > RetailStock.MaxQuantity) need = RetailStock.MaxQuantity;
                    rows.Add(new RetailPurchaseOrderSuggestionDto(p.Id, p.Name, p.Unit, have, p.ReorderLevel.Value, coming, need, p.CostPrice));
                }
                return Results.Ok(rows);
            }).WithName("SuggestRetailPurchaseOrder").WithSummary("Low-stock products to order, less what is already on order");

            group.MapGet("/{id:int}", async (int id, AppDbContext db) =>
                await FindAsync(db, id, tracked: false) is { } order ? Results.Ok(await DetailAsync(db, order)) : Results.NotFound())
                .WithName("GetRetailPurchaseOrder").WithSummary("One purchase order with its lines, deliveries and order text");

            group.MapPost("", async (RetailPurchaseOrderRequest req, AppDbContext db) =>
            {
                var order = new RetailPurchaseOrder();
                var refusal = await FillAsync(db, order, req);
                if (refusal != null) return refusal;
                var outlet = db.CurrentOutletId;
                db.RetailPurchaseOrders.Add(order);
                // Numbers count per outlet; two orders saved at once take the next number on a retry.
                for (var attempt = 0; ; attempt++)
                {
                    order.Number = (await db.RetailPurchaseOrders.Where(o => o.OutletId == outlet).MaxAsync(o => (int?)o.Number) ?? 0) + 1;
                    try
                    {
                        await db.SaveChangesAsync();
                        break;
                    }
                    catch (DbUpdateException) when (attempt < 2)
                    {
                    }
                }
                return Results.Created($"/api/retail/purchase-orders/{order.Id}", await DetailAsync(db, order));
            }).WithName("AddRetailPurchaseOrder").WithSummary("Make a draft purchase order");

            group.MapPut("/{id:int}", async (int id, RetailPurchaseOrderRequest req, AppDbContext db) =>
            {
                var order = await FindAsync(db, id, tracked: true);
                if (order == null) return Results.NotFound();
                if (order.Status != RetailPurchaseOrder.Draft)
                    return Problem("Only a draft order can be changed. Close this one and make a new order for anything more.");
                db.RetailPurchaseOrderLines.RemoveRange(order.Lines);
                var refusal = await FillAsync(db, order, req);
                if (refusal != null) return refusal;
                await db.SaveChangesAsync();
                return Results.Ok(await DetailAsync(db, order));
            }).WithName("UpdateRetailPurchaseOrder").WithSummary("Change a draft purchase order");

            // Marks the order sent and answers with its text; sending again gives the same text. The server sends no message.
            group.MapPost("/{id:int}/send", async (int id, AppDbContext db) =>
            {
                var order = await FindAsync(db, id, tracked: true);
                if (order == null) return Results.NotFound();
                if (order.Status is RetailPurchaseOrder.Received or RetailPurchaseOrder.Closed or RetailPurchaseOrder.Cancelled)
                    return Problem("This order is closed, so it can't be sent again.");
                if (order.Status == RetailPurchaseOrder.Draft)
                {
                    order.Status = RetailPurchaseOrder.Sent;
                    order.SentAt = DateTime.UtcNow;
                    await db.SaveChangesAsync();
                }
                return Results.Ok(await DetailAsync(db, order));
            }).WithName("SendRetailPurchaseOrder").WithSummary("Mark a purchase order sent and get its text to share");

            // Goods came: a supplier bill for the products on this order. Stock, cost and MRP come in as for any supplier bill.
            group.MapPost("/{id:int}/receive", async (int id, RetailPurchaseOrderReceiveRequest req, AppDbContext db) =>
            {
                var order = await FindAsync(db, id, tracked: true);
                if (order == null) return Results.NotFound();
                if (!Open.Contains(order.Status)) return Problem("This order is closed. Enter more goods as a new supplier bill.");
                var lines = req.Lines ?? new List<RetailPurchaseLineRequest>();
                for (var i = 0; i < lines.Count; i++)
                {
                    if (order.Lines.All(l => l.RetailProductId != lines[i].ProductId))
                        return Problem($"Line {i + 1}: this product is not on the order. Enter it as a separate supplier bill.");
                }
                var (purchase, refusal) = await RetailPurchases.BuildAsync(db,
                    new RetailPurchaseRequest(order.Supplier, req.BillNo, req.BillDate, req.Note, lines));
                if (refusal != null) return refusal;
                purchase!.RetailPurchaseOrderId = order.Id;
                foreach (var line in purchase.Lines)
                    order.Lines.First(l => l.RetailProductId == line.RetailProductId).Received += line.Quantity;
                order.Status = order.Lines.All(l => l.Received >= l.Quantity) ? RetailPurchaseOrder.Received : RetailPurchaseOrder.Part;
                order.SentAt ??= DateTime.UtcNow;
                if (order.Status == RetailPurchaseOrder.Received) order.ClosedAt = DateTime.UtcNow;
                db.RetailPurchases.Add(purchase);
                return await RetailPurchases.SaveAsync(db, purchase);
            }).WithName("ReceiveRetailPurchaseOrder").WithSummary("Receive goods against a purchase order as a supplier bill");

            // Nothing more is coming: a part-received order is closed, one with nothing received is cancelled.
            group.MapPost("/{id:int}/close", async (int id, AppDbContext db) =>
            {
                var order = await FindAsync(db, id, tracked: true);
                if (order == null) return Results.NotFound();
                if (!Open.Contains(order.Status)) return Problem("This order is already closed.");
                order.Status = order.Lines.Any(l => l.Received > 0) ? RetailPurchaseOrder.Closed : RetailPurchaseOrder.Cancelled;
                order.ClosedAt = DateTime.UtcNow;
                await db.SaveChangesAsync();
                return Results.Ok(await DetailAsync(db, order));
            }).WithName("CloseRetailPurchaseOrder").WithSummary("Close a purchase order when nothing more is coming");

            return app;
        }
    }
}
