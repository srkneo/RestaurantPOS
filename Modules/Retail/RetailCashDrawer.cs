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
    public record RetailCashMoveRequest(string? Kind, decimal? Amount, string? Reason);

    public record RetailCashMoveDto(int Id, string Kind, decimal Amount, string Reason, DateTime At, string ByName);

    // GCASH1 (owner, 24 Dec 2026): cash in and out of the grocery drawer during a shift. It changes the cash the drawer should hold.
    public class RetailCashDrawer : ICounterCash
    {
        public const decimal MaxAmount = 1_000_000m;
        private static readonly string[] Sellers = { "admin", "manager", "cashier" };
        private readonly AppDbContext _db;

        public RetailCashDrawer(AppDbContext db)
        {
            _db = db;
        }

        public async Task<bool> NoteAsync(bool cashIn, decimal amount, string reason, string? person = null, DateTime? openedBefore = null)
        {
            var who = person ?? _db.CurrentUserId;
            var outlet = _db.CurrentOutletId;
            if (string.IsNullOrEmpty(who)) return false;
            var shift = await _db.RetailShifts.AsNoTracking().Where(s => s.OutletId == outlet && s.UserId == who && s.ClosedAt == null)
                .OrderByDescending(s => s.Id).FirstOrDefaultAsync();
            if (shift == null || (openedBefore != null && shift.OpenedAt > openedBefore)) return false;
            Add(_db, shift, cashIn ? RetailCashMove.In : RetailCashMove.Out, amount, reason, shift.UserName);
            return true;
        }

        private static void Add(AppDbContext db, RetailShift shift, string kind, decimal amount, string reason, string name) =>
            db.RetailCashMoves.Add(new RetailCashMove
            {
                RetailShiftId = shift.Id, Kind = kind, Amount = amount, Reason = reason.Length > 100 ? reason[..100] : reason,
                At = DateTime.UtcNow, ByName = name
            });

        public static async Task<List<RetailCashMoveDto>> OfShiftAsync(AppDbContext db, int shiftId) =>
            await db.RetailCashMoves.AsNoTracking().Where(m => m.RetailShiftId == shiftId).OrderBy(m => m.Id)
                .Select(m => new RetailCashMoveDto(m.Id, m.Kind, m.Amount, m.Reason, m.At, m.ByName)).ToListAsync();

        // The message to show, or null when the move can be kept.
        public static string? Check(RetailCashMoveRequest req)
        {
            if (req.Kind is not (RetailCashMove.In or RetailCashMove.Out)) return "Choose cash in or cash out.";
            if (req.Amount is not { } amount || amount <= 0 || amount > MaxAmount) return "Enter an amount above 0, up to 10,00,000.";
            if (decimal.Round(amount, 2) != amount) return "Use at most 2 decimals in the amount.";
            var reason = req.Reason?.Trim();
            if (string.IsNullOrEmpty(reason)) return "Give a reason, for example \"Change from the bank\".";
            return reason.Length > 100 ? "The reason can be at most 100 characters." : null;
        }

        public static IEndpointRouteBuilder MapRetailCashEndpoints(IEndpointRouteBuilder app)
        {
            app.MapPost("/api/retail/shifts/current/cash", MoveAsync)
                .RequireAuthorization(p => p.RequireRole(Sellers)).RequireCapability(Capabilities.Retail).WithTags("Retail")
                .WithName("AddRetailCashMove").WithSummary("Put cash into the drawer of the caller's shift or take it out, with a reason");
            return app;
        }

        // Also called by the Help box (HELP4), which shows a card first.
        public static async Task<IResult> MoveAsync(RetailCashMoveRequest req, AppDbContext db, ClaimsPrincipal user)
        {
            var problem = Check(req);
            if (problem != null) return Results.BadRequest(new { message = problem });
            var shift = await RetailShifts.OpenShiftAsync(db, user);
            if (shift == null) return Results.NotFound(new { message = "You have no open shift." });
            var expected = (await RetailShifts.ReportAsync(db, shift)).ExpectedCash;
            if (req.Kind == RetailCashMove.Out && req.Amount > expected)
                return Results.BadRequest(new { message = $"The drawer should hold only ₹{expected:0.00}." });
            Add(db, shift, req.Kind!, req.Amount!.Value, req.Reason!.Trim(), RetailShifts.NameOf(user));
            await db.SaveChangesAsync();
            return Results.Ok(await RetailShifts.ReportAsync(db, shift));
        }
    }
}
