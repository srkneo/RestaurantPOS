using System;
using System.Collections.Generic;
using System.Globalization;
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
    public record RetailShiftOpenRequest(decimal? OpeningCash);

    // Counts: how many of each note or coin, by its value in rupees ("500": 2). Note: why the drawer is short or over.
    public record RetailShiftCloseRequest(Dictionary<string, int>? Counts, string? Note);

    public record RetailCashCountDto(int Value, int Count, decimal Amount);

    // The X report (shift still open) or the Z report (shift closed). Cash sales are the cash kept, change already taken off.
    public record RetailShiftReportDto(int Id, string Kind, string UserName, DateTime OpenedAt, DateTime? ClosedAt, string? ClosedBy,
        decimal OpeningCash, int Bills, decimal Sales, decimal CashSales, decimal UpiSales, decimal KhataSales, decimal Discounts, decimal Saving,
        int Returns, decimal CashRefunds, decimal UpiRefunds, decimal KhataCashIn, decimal KhataUpiIn, decimal ExpectedCash,
        decimal? CountedCash, decimal? Difference, List<RetailCashCountDto> Counts, string? Note)
    {
        // GCASH1: cash put into the drawer and taken out during the shift.
        public decimal CashIn => Moves.Where(m => m.Kind == RetailCashMove.In).Sum(m => m.Amount);
        public decimal CashOut => Moves.Where(m => m.Kind == RetailCashMove.Out).Sum(m => m.Amount);
        public List<RetailCashMoveDto> Moves { get; init; } = new();
    }

    public record RetailShiftCurrentDto(bool ShiftsRequired, RetailShiftReportDto? Shift);

    public record RetailShiftRowDto(int Id, string UserName, DateTime OpenedAt, DateTime? ClosedAt, string? ClosedBy, decimal OpeningCash,
        decimal? ExpectedCash, decimal? CountedCash, decimal? Difference, string? Note);

    // P6-01a (Mahesh, 15 Dec 2026): cashier shifts at the grocery counter, one open shift per cashier per outlet.
    // Expected cash = opening cash + cash kept from bills + cash taken for khata - cash given back on returns + cash put in - cash taken out.
    public static class RetailShifts
    {
        public const decimal MaxOpeningCash = 100_000m;
        public const int MaxPieces = 10_000;
        public const int ListDays = 7;
        // Indian notes and coins in use, by value in rupees (a ₹20 or ₹10 note and coin count the same).
        public static readonly int[] Denominations = { 500, 200, 100, 50, 20, 10, 5, 2, 1 };
        private static readonly string[] Sellers = { "admin", "manager", "cashier" };
        private static readonly string[] Keepers = { "admin", "manager" };

        private static IResult Problem(string message) => Results.BadRequest(new { message });

        // The person a shift belongs to: their user id, or their sign-in name when the id is not known.
        public static string Who(ClaimsPrincipal user) =>
            user.FindFirstValue(ClaimTypes.NameIdentifier) ?? user.FindFirstValue(ClaimTypes.Name) ?? string.Empty;

        public static string NameOf(ClaimsPrincipal user)
        {
            var name = user.FindFirstValue("display_name");
            if (string.IsNullOrWhiteSpace(name)) name = user.FindFirstValue(ClaimTypes.Name);
            if (string.IsNullOrWhiteSpace(name)) name = Who(user);
            return name.Length > 100 ? name[..100] : name;
        }

        // The caller's open shift at this outlet, or null.
        public static async Task<RetailShift?> OpenShiftAsync(AppDbContext db, ClaimsPrincipal user, bool tracked = false)
        {
            var who = Who(user);
            if (string.IsNullOrEmpty(who)) return null;
            var outlet = db.CurrentOutletId;
            var query = db.RetailShifts.Where(s => s.OutletId == outlet && s.UserId == who && s.ClosedAt == null);
            return await (tracked ? query : query.AsNoTracking()).OrderByDescending(s => s.Id).FirstOrDefaultAsync();
        }

        public static string CountsText(IEnumerable<RetailCashCountDto> counts) =>
            string.Join(' ', counts.Where(c => c.Count > 0).Select(c => $"{c.Value}x{c.Count}"));

        public static List<RetailCashCountDto> ReadCounts(string? text)
        {
            var list = new List<RetailCashCountDto>();
            foreach (var part in (text ?? string.Empty).Split(' ', StringSplitOptions.RemoveEmptyEntries))
            {
                var bits = part.Split('x');
                if (bits.Length == 2 && int.TryParse(bits[0], out var value) && int.TryParse(bits[1], out var count))
                    list.Add(new RetailCashCountDto(value, count, value * (decimal)count));
            }
            return list;
        }

        // The count typed by the cashier, or the message to show.
        public static (List<RetailCashCountDto>? Counts, string? Problem) CheckCounts(Dictionary<string, int>? counts)
        {
            if (counts == null) return (null, "Count the cash in the drawer, note by note.");
            var list = new List<RetailCashCountDto>();
            foreach (var (key, count) in counts)
            {
                if (!int.TryParse(key, NumberStyles.None, CultureInfo.InvariantCulture, out var value) || !Denominations.Contains(value))
                    return (null, $"₹{key} is not a note or coin the drawer takes.");
                if (count < 0 || count > MaxPieces) return (null, $"Enter between 0 and {MaxPieces} pieces of ₹{value}.");
                if (count > 0) list.Add(new RetailCashCountDto(value, count, value * (decimal)count));
            }
            return (list.OrderByDescending(c => c.Value).ToList(), null);
        }

        // The shift's figures from its bills, returns and khata payments.
        public static async Task<RetailShiftReportDto> ReportAsync(AppDbContext db, RetailShift shift)
        {
            var sales = await db.RetailSales.AsNoTracking().Where(s => s.RetailShiftId == shift.Id && s.Status == RetailSale.Paid)
                .Select(s => new { s.Total, s.Cash, s.Change, s.Upi, s.Khata, s.Discount, s.Saving }).ToListAsync();
            var returns = await db.RetailReturns.AsNoTracking().Where(r => r.RetailShiftId == shift.Id)
                .Select(r => new { r.Amount, r.Refund }).ToListAsync();
            var khata = await db.RetailKhataEntries.AsNoTracking().Where(k => k.RetailShiftId == shift.Id && k.Kind == RetailKhataEntry.Payment)
                .Select(k => new { k.Amount, k.Mode }).ToListAsync();
            var cashSales = sales.Sum(s => s.Cash - s.Change);
            var cashRefunds = returns.Where(r => r.Refund == RetailReturn.Cash).Sum(r => r.Amount);
            var khataCash = khata.Where(k => k.Mode == "cash").Sum(k => k.Amount);
            var moves = await RetailCashDrawer.OfShiftAsync(db, shift.Id);
            var moved = moves.Sum(m => m.Kind == RetailCashMove.In ? m.Amount : -m.Amount);
            var expected = shift.ExpectedCash ?? shift.OpeningCash + cashSales + khataCash - cashRefunds + moved;
            return new RetailShiftReportDto(shift.Id, shift.ClosedAt == null ? "X" : "Z", shift.UserName, shift.OpenedAt, shift.ClosedAt, shift.ClosedBy,
                shift.OpeningCash, sales.Count, sales.Sum(s => s.Total), cashSales, sales.Sum(s => s.Upi), sales.Sum(s => s.Khata),
                sales.Sum(s => s.Discount), sales.Sum(s => s.Saving), returns.Count, cashRefunds,
                returns.Where(r => r.Refund == RetailReturn.Upi).Sum(r => r.Amount), khataCash, khata.Where(k => k.Mode == "upi").Sum(k => k.Amount),
                expected, shift.CountedCash, shift.Difference, ReadCounts(shift.Counts), shift.CloseNote) { Moves = moves };
        }

        // Closes the shift with the count; the message to show when the count can't be taken.
        private static async Task<string?> CloseAsync(AppDbContext db, RetailShift shift, RetailShiftCloseRequest req, ClaimsPrincipal user)
        {
            var (counts, problem) = CheckCounts(req.Counts);
            if (problem != null) return problem;
            var note = req.Note?.Trim();
            if (note is { Length: > 200 }) return "Keep the note to 200 letters.";
            var report = await ReportAsync(db, shift);
            var counted = counts!.Sum(c => c.Amount);
            var difference = counted - report.ExpectedCash;
            if (difference != 0 && string.IsNullOrEmpty(note))
                return difference < 0
                    ? $"The drawer is ₹{-difference:0.00} short. Write a note for the manager."
                    : $"The drawer has ₹{difference:0.00} more than expected. Write a note for the manager.";
            shift.ExpectedCash = report.ExpectedCash;
            shift.CountedCash = counted;
            shift.Difference = difference;
            shift.Counts = CountsText(counts!);
            shift.CloseNote = string.IsNullOrEmpty(note) ? null : note;
            shift.ClosedAt = DateTime.UtcNow;
            shift.ClosedBy = NameOf(user);
            return null;
        }

        private static RetailShiftRowDto Row(RetailShift s) =>
            new(s.Id, s.UserName, s.OpenedAt, s.ClosedAt, s.ClosedBy, s.OpeningCash, s.ExpectedCash, s.CountedCash, s.Difference, s.CloseNote);

        public static IEndpointRouteBuilder MapRetailShiftEndpoints(this IEndpointRouteBuilder app)
        {
            RetailCashDrawer.MapRetailCashEndpoints(app);
            var group = app.MapGroup("/api/retail/shifts").WithTags("Retail").RequireCapability(Capabilities.Retail);

            group.MapGet("/current", async (AppDbContext db, ClaimsPrincipal user) =>
            {
                var settings = await RetailSettingsStore.GetAsync(db);
                var shift = await OpenShiftAsync(db, user);
                return Results.Ok(new RetailShiftCurrentDto(settings.ShiftsRequired, shift == null ? null : await ReportAsync(db, shift)));
            }).RequireAuthorization(p => p.RequireRole(Sellers)).WithName("GetMyRetailShift").WithSummary("The caller's open shift with its X report");

            group.MapPost("/open", async (RetailShiftOpenRequest req, AppDbContext db, ClaimsPrincipal user) =>
            {
                if (string.IsNullOrEmpty(Who(user))) return Problem("Sign in again to open a shift.");
                if (await OpenShiftAsync(db, user) != null) return Results.Conflict(new { message = "Your shift is already open." });
                if (req.OpeningCash is not { } cash) return Problem("Type the cash in the drawer at the start (0 if none).");
                if (cash < 0 || cash > MaxOpeningCash) return Problem("The opening cash must be between ₹0 and ₹1,00,000.");
                if (decimal.Round(cash, 2) != cash) return Problem("Use at most 2 decimals in the amount.");
                var shift = new RetailShift { UserId = Who(user), UserName = NameOf(user), OpenedAt = DateTime.UtcNow, OpeningCash = cash };
                db.RetailShifts.Add(shift);
                try
                {
                    await db.SaveChangesAsync();
                }
                catch (DbUpdateException)
                {
                    // The same cashier opened a shift on another screen at the same moment.
                    return Results.Conflict(new { message = "Your shift is already open." });
                }
                return Results.Ok(await ReportAsync(db, shift));
            }).RequireAuthorization(p => p.RequireRole(Sellers)).WithName("OpenRetailShift").WithSummary("Open the caller's shift with the cash in the drawer");

            group.MapPost("/current/close", async (RetailShiftCloseRequest req, AppDbContext db, ClaimsPrincipal user) =>
            {
                var shift = await OpenShiftAsync(db, user, tracked: true);
                if (shift == null) return Results.NotFound(new { message = "You have no open shift." });
                var problem = await CloseAsync(db, shift, req, user);
                if (problem != null) return Problem(problem);
                await db.SaveChangesAsync();
                return Results.Ok(await ReportAsync(db, shift));
            }).RequireAuthorization(p => p.RequireRole(Sellers)).WithName("CloseMyRetailShift").WithSummary("Count the drawer and close the caller's shift (Z report)");

            // The owner or manager: this outlet's shifts that opened in the last days (1 to 90, 7 by default), newest first.
            group.MapGet("", async (int? days, AppDbContext db) =>
            {
                var span = Math.Clamp(days ?? ListDays, 1, 90);
                var since = DateTime.UtcNow.AddDays(-span);
                var outlet = db.CurrentOutletId;
                var shifts = await db.RetailShifts.AsNoTracking().Where(s => s.OutletId == outlet && (s.OpenedAt >= since || s.ClosedAt == null))
                    .OrderByDescending(s => s.OpenedAt).ThenByDescending(s => s.Id).Take(200).ToListAsync();
                return Results.Ok(shifts.Select(Row).ToList());
            }).RequireAuthorization(p => p.RequireRole(Keepers)).WithName("ListRetailShifts").WithSummary("Shifts at this outlet with their cash differences");

            // A cashier sees only their own shifts; the owner or manager sees any shift of this outlet.
            group.MapGet("/{id:int}/report", async (int id, AppDbContext db, ClaimsPrincipal user) =>
            {
                var outlet = db.CurrentOutletId;
                var shift = await db.RetailShifts.AsNoTracking().FirstOrDefaultAsync(s => s.Id == id && s.OutletId == outlet);
                if (shift == null) return Results.NotFound(new { message = "This shift was not found." });
                if (!Keepers.Any(user.IsInRole) && shift.UserId != Who(user))
                    return Results.Json(new { message = "You can see only your own shifts." }, statusCode: StatusCodes.Status403Forbidden);
                return Results.Ok(await ReportAsync(db, shift));
            }).RequireAuthorization(p => p.RequireRole(Sellers)).WithName("GetRetailShiftReport").WithSummary("The X or Z report of one shift");

            // The owner or manager closes a cashier's shift the cashier left open, after counting the drawer.
            group.MapPost("/{id:int}/close", async (int id, RetailShiftCloseRequest req, AppDbContext db, ClaimsPrincipal user) =>
            {
                var outlet = db.CurrentOutletId;
                var shift = await db.RetailShifts.FirstOrDefaultAsync(s => s.Id == id && s.OutletId == outlet);
                if (shift == null) return Results.NotFound(new { message = "This shift was not found." });
                if (shift.ClosedAt != null) return Results.Conflict(new { message = "This shift is already closed." });
                var problem = await CloseAsync(db, shift, req, user);
                if (problem != null) return Problem(problem);
                await db.SaveChangesAsync();
                return Results.Ok(await ReportAsync(db, shift));
            }).RequireAuthorization(p => p.RequireRole(Keepers)).WithName("CloseRetailShift").WithSummary("Close a cashier's open shift after counting the drawer");

            return app;
        }
    }
}
