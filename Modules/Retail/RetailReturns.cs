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
    public record RetailReturnLineRequest(int Position, decimal? Quantity);

    public record RetailReturnRequest(List<RetailReturnLineRequest>? Lines, string? Refund, string? Reason);

    public record RetailReturnLineDto(int Position, int ProductId, string Name, string Unit, decimal Quantity, decimal Amount);

    public record RetailReturnDto(int Id, int SaleNumber, decimal Amount, string Refund, string Reason, DateTime CreatedAt, string? CreatedBy,
        List<RetailReturnLineDto> Lines, string? CreditNoteNo = null);

    public record RetailReturnRowDto(int Id, int SaleNumber, decimal Amount, string Refund, string Reason, int LineCount, DateTime CreatedAt, string? CreatedBy,
        string? CreditNoteNo = null);

    public record RetailReturnableLineDto(int Position, int ProductId, string Name, string Unit, decimal Quantity, decimal Returned, decimal Left,
        decimal Price, decimal Net);

    public record RetailReturnBillDto(int SaleId, int Number, DateTime? PaidAt, decimal Total, decimal Cash, decimal Upi, decimal UpiLeft,
        List<RetailReturnableLineDto> Lines, List<RetailReturnDto> Returns, decimal Khata = 0m, decimal KhataLeft = 0m,
        string? BillNo = null, int? Year = null);

    // RTL08a: returns from a paid grocery bill, found by the bill number on the receipt. Each line can come back up to the
    // quantity sold. The money for a line is what the customer paid for it after the bill discount, in proportion.
    public static class RetailReturns
    {
        public const int Shown = 100;
        private static readonly string[] Keepers = { "admin", "manager" };

        private static IResult Problem(string message) => Results.BadRequest(new { message });

        private static string Qty(decimal quantity, string unit) =>
            RetailRules.IsLoose(unit) ? quantity.ToString("0.###") : decimal.Truncate(quantity).ToString("0");

        // What the customer paid for the whole line: its price less its share of the bill discount, GST included.
        private static decimal Net(RetailSaleLine line) => line.Taxable + line.Tax;

        private static RetailReturnDto ToDto(RetailReturn r) => new(r.Id, r.SaleNumber, r.Amount, r.Refund, r.Reason, r.CreatedAt, r.CreatedBy,
            r.Lines.OrderBy(l => l.Position).Select(l => new RetailReturnLineDto(l.Position, l.RetailProductId, l.Name, l.Unit, l.Quantity, l.Amount)).ToList(),
            r.CreditNoteNo);

        // GAP02a: bill numbers start again every financial year, so a number alone means this year's bill (or a bill paid
        // before years were kept). ?year=2025 finds bill 5 of April 2025 to March 2026.
        private static async Task<RetailSale?> FindBill(AppDbContext db, int number, int? year, bool tracked)
        {
            var outlet = db.CurrentOutletId;
            var thisYear = year ?? (await RetailBillNumbers.TodayAsync(db)).Year;
            var olderToo = year == null;
            var query = db.RetailSales.Include(s => s.Lines).Where(s => s.Number == number && s.Status == RetailSale.Paid && s.OutletId == outlet
                && (s.FinancialYear == thisYear || (olderToo && s.FinancialYear == null)));
            var found = await (tracked ? query : query.AsNoTracking()).ToListAsync();
            return found.OrderByDescending(s => s.FinancialYear.HasValue).FirstOrDefault();
        }

        private static async Task<List<RetailReturn>> ReturnsOf(AppDbContext db, int saleId) =>
            await db.RetailReturns.AsNoTracking().Include(r => r.Lines).Where(r => r.RetailSaleId == saleId).OrderBy(r => r.Id).ToListAsync();

        private static RetailReturnBillDto ReturnableBill(RetailSale sale, List<RetailReturn> returns)
        {
            var given = returns.SelectMany(r => r.Lines).GroupBy(l => l.Position).ToDictionary(g => g.Key, g => g.Sum(l => l.Quantity));
            var upiLeft = Math.Max(0m, sale.Upi - returns.Where(r => r.Refund == RetailReturn.Upi).Sum(r => r.Amount));
            var lines = sale.Lines.OrderBy(l => l.Position).Select(l =>
            {
                var returned = given.GetValueOrDefault(l.Position);
                return new RetailReturnableLineDto(l.Position, l.RetailProductId, l.Name, l.Unit, l.Quantity, returned, l.Quantity - returned, l.Price, Net(l));
            }).ToList();
            var khataLeft = Math.Max(0m, sale.Khata - returns.Where(r => r.Refund == RetailReturn.Khata).Sum(r => r.Amount));
            return new RetailReturnBillDto(sale.Id, sale.Number ?? 0, sale.PaidAt, sale.Total, sale.Cash, sale.Upi, upiLeft, lines, returns.Select(ToDto).ToList(),
                sale.Khata, khataLeft, sale.BillNo, sale.FinancialYear);
        }

        public static IEndpointRouteBuilder MapRetailReturnEndpoints(this IEndpointRouteBuilder app)
        {
            // GAP03a: a cashier gets a 403 that says why, which the Returns screen shows.
            var group = app.MapGroup("/api/retail/returns").WithTags("Retail").RequireCapability(Capabilities.Retail)
                .RequireAuthorization()
                .AddEndpointFilter(async (context, next) =>
                    Keepers.Any(context.HttpContext.User.IsInRole)
                        ? await next(context)
                        : Results.Json(new { message = "Only the owner or manager can take returns." }, statusCode: StatusCodes.Status403Forbidden));

            group.MapGet("", async (AppDbContext db) =>
            {
                var outlet = db.CurrentOutletId;
                var rows = await db.RetailReturns.AsNoTracking().Where(r => r.OutletId == outlet)
                    .OrderByDescending(r => r.CreatedAt).ThenByDescending(r => r.Id).Take(Shown)
                    .Select(r => new RetailReturnRowDto(r.Id, r.SaleNumber, r.Amount, r.Refund, r.Reason, r.Lines.Count, r.CreatedAt, r.CreatedBy, r.CreditNoteNo))
                    .ToListAsync();
                return Results.Ok(rows);
            }).WithName("ListRetailReturns").WithSummary("The latest goods returned at this grocery outlet");

            group.MapGet("/bill/{number:int}", async (int number, int? year, AppDbContext db) =>
            {
                var sale = await FindBill(db, number, year, tracked: false);
                if (sale == null) return Results.NotFound(new { message = "No paid grocery bill has this number at this shop." });
                return Results.Ok(ReturnableBill(sale, await ReturnsOf(db, sale.Id)));
            }).WithName("GetRetailBillForReturn").WithSummary("A paid grocery bill with what can still be returned");

            group.MapPost("/bill/{number:int}", async (int number, int? year, RetailReturnRequest req, AppDbContext db, System.Security.Claims.ClaimsPrincipal user) =>
            {
                var sale = await FindBill(db, number, year, tracked: true);
                if (sale == null) return Results.NotFound(new { message = "No paid grocery bill has this number at this shop." });
                var reason = req.Reason?.Trim();
                if (string.IsNullOrEmpty(reason)) return Problem("Say why the goods came back, for example damaged or wrong item.");
                if (reason.Length > 80) return Problem("Keep the reason to 80 letters.");
                var refund = req.Refund?.Trim().ToLowerInvariant();
                if (refund == RetailReturn.Khata && sale.Khata <= 0) return Problem("This bill was not on khata, so give the money back in cash.");
                if (refund != RetailReturn.Cash && refund != RetailReturn.Upi && refund != RetailReturn.Khata) return Problem("Choose how the money goes back: cash, UPI or khata.");
                if (refund == RetailReturn.Upi && sale.Upi <= 0) return Problem("This bill was not paid by UPI, so give the money back in cash.");
                var lines = req.Lines ?? new List<RetailReturnLineRequest>();
                if (lines.Count == 0) return Problem("Pick at least one product to return.");

                var earlier = await ReturnsOf(db, sale.Id);
                var gone = earlier.SelectMany(r => r.Lines).GroupBy(l => l.Position)
                    .ToDictionary(g => g.Key, g => (Qty: g.Sum(l => l.Quantity), Amount: g.Sum(l => l.Amount)));
                var back = new RetailReturn { RetailSaleId = sale.Id, SaleNumber = sale.Number ?? 0, Refund = refund, Reason = reason };
                var seen = new HashSet<int>();
                foreach (var item in lines)
                {
                    var n = $"Line {item.Position}: ";
                    var line = sale.Lines.FirstOrDefault(l => l.Position == item.Position);
                    if (line == null) return Problem(n + "this line is not on the bill.");
                    if (!seen.Add(item.Position)) return Problem(n + "this line is listed twice.");
                    if (item.Quantity is not { } quantity) return Problem(n + "type the quantity that came back.");
                    var problem = RetailStock.CheckQuantity(quantity, line.Unit, allowZero: false);
                    if (problem != null) return Problem(n + problem);
                    var before = gone.GetValueOrDefault(item.Position);
                    var left = line.Quantity - before.Qty;
                    if (quantity > left) return Problem(n + $"only {Qty(left, line.Unit)} of {line.Name} can still be returned.");
                    var net = Net(line);
                    // The last of a line gives back exactly what is left of it, so paise never go missing.
                    var amount = quantity == left ? net - before.Amount : RetailPricing.Money(net * quantity / line.Quantity);
                    back.Lines.Add(new RetailReturnLine
                    {
                        Position = line.Position, RetailProductId = line.RetailProductId, Name = line.Name, Unit = line.Unit,
                        Quantity = quantity, Amount = amount,
                    });
                }
                back.Amount = back.Lines.Sum(l => l.Amount);
                if (refund == RetailReturn.Upi)
                {
                    var upiLeft = sale.Upi - earlier.Where(r => r.Refund == RetailReturn.Upi).Sum(r => r.Amount);
                    if (back.Amount > upiLeft)
                        return Problem($"Only ₹{Math.Max(0m, upiLeft):0.00} of this bill was paid by UPI and not yet given back. Give the rest in cash.");
                }

                if (refund == RetailReturn.Khata)
                {
                    var khataLeft = sale.Khata - earlier.Where(r => r.Refund == RetailReturn.Khata).Sum(r => r.Amount);
                    if (back.Amount > khataLeft)
                        return Problem($"Only ₹{Math.Max(0m, khataLeft):0.00} of this bill is on khata and not yet taken off. Give the rest in cash.");
                    var customerId = sale.RetailCustomerId ?? 0;
                    var owes = (await RetailKhataBook.BalancesAsync(db, new[] { customerId })).GetValueOrDefault(customerId);
                    if (back.Amount > owes)
                        return Problem($"The customer owes only ₹{Math.Max(0m, owes):0.00} on khata now. Give the rest in cash.");
                }

                // P6-01a (Mahesh, 15 Dec 2026): the money leaves the drawer of whoever gives it back, when they have a shift open.
                back.RetailShiftId = (await RetailShifts.OpenShiftAsync(db, user))?.Id;
                // P7-05a (Mahesh, 15 Dec 2026): the return is a credit note with the next number of this financial year.
                await RetailCreditNotes.NumberAsync(db, back);
                db.RetailReturns.Add(back);
                // RTL08b: for a khata bill the money can come off the khata instead of going back in hand.
                if (refund == RetailReturn.Khata) RetailKhataBook.AddReturn(db, sale, back);
                var note = $"Bill {sale.Number}: {reason}";
                foreach (var l in back.Lines)
                {
                    db.RetailStockMoves.Add(new RetailStockMove
                    {
                        RetailProductId = l.RetailProductId, Kind = RetailStockMove.Return, Quantity = l.Quantity, Sale = sale,
                        Note = note.Length > 80 ? note[..80] : note,
                    });
                }
                await db.SaveChangesAsync();
                return Results.Created($"/api/retail/returns/bill/{number}", ToDto(back));
            }).WithName("ReturnRetailGoods").WithSummary("Take goods back from a paid grocery bill and give the money back");

            return app;
        }
    }
}
