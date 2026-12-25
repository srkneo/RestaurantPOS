using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;

namespace POSSystem.Billing
{
    public enum ExpensePaidFrom { Till, Other }

    // Money the restaurant spends (milk, vegetables, gas, rent...). Paid from the till = a cash-out line in the open shift
    // (GCASH1: of the food till, or of the signed-in person's own shift at the grocery counter).
    public class Expense : TenantEntity
    {
        public int Id { get; set; }
        public DateOnly BusinessDate { get; set; }
        [MaxLength(40)] public string Category { get; set; } = string.Empty;
        public decimal Amount { get; set; }
        public ExpensePaidFrom PaidFrom { get; set; }
        [MaxLength(100)] public string? Note { get; set; }
        public DateTime At { get; set; } = DateTime.UtcNow;
        public string? By { get; set; }
        // EXPFIX1 (owner, 24 Dec 2026): this row takes back that expense (same amount with a minus). An expense is never changed or removed.
        public int? CorrectsId { get; set; }
    }

    public record ExpenseRequest(string? Category, decimal Amount, string? PaidFrom, string? Note);
    public record ExpenseDto(int Id, DateOnly BusinessDate, string Category, decimal Amount, string PaidFrom, string? Note, DateTime At,
        int? CorrectsId = null, bool Corrected = false);
    // Expense: what it should have been; empty = it did not happen at all.
    public record ExpenseCorrectionRequest(string? Reason, ExpenseRequest? Expense);
    public record ExpenseTotalDto(string Category, int Count, decimal Amount);
    public record ExpenseListDto(DateOnly BusinessDate, decimal Total, decimal FromTill, IReadOnlyList<ExpenseDto> Expenses);

    public class ExpenseService
    {
        public static readonly string[] Categories = { "Vegetables", "Groceries", "Milk", "Gas", "Salary", "Rent", "Electricity", "Repairs", "Other" };
        public const decimal MaxExpense = 1_000_000m;
        private readonly AppDbContext _db;
        private readonly BillService _bills;
        private readonly ICounterCash _counter;

        public ExpenseService(AppDbContext db, BillService bills, ICounterCash counter)
        {
            _db = db;
            _bills = bills;
            _counter = counter;
        }

        public async Task<Expense> Add(ExpenseRequest request)
        {
            var expense = await Prepare(request, drawer: true);
            await _db.SaveChangesAsync();
            return expense;
        }

        // EXPFIX1: takes a wrong expense of today back and, when given, adds the right one. The drawer changes only while the shift the
        // expense was paid from is still open; a closed shift was counted already and keeps its figures.
        public async Task<Expense?> Correct(int id, ExpenseCorrectionRequest request)
        {
            var reason = request.Reason?.Trim();
            if (string.IsNullOrEmpty(reason)) throw new ArgumentException("Write why the expense is corrected.");
            if (reason.Length > 60) throw new ArgumentException("The reason can be at most 60 characters.");
            var old = await _db.Expenses.FirstOrDefaultAsync(e => e.Id == id && e.OutletId == _db.CurrentOutletId)
                ?? throw new KeyNotFoundException("This expense was not found.");
            if (old.BusinessDate != await _bills.Today()) throw new ArgumentException("Only an expense of today can be corrected.");
            if (old.CorrectsId != null) throw new ArgumentException("This line is a correction already.");
            if (await _db.Expenses.AnyAsync(e => e.CorrectsId == id)) throw new InvalidOperationException("This expense was already corrected.");

            var drawer = false;
            if (old.PaidFrom == ExpensePaidFrom.Till)
            {
                var text = $"Correction of expense: {old.Category} - {reason}";
                var shift = await _db.CashShifts.Include(s => s.Movements).FirstOrDefaultAsync(s => s.OutletId == _db.CurrentOutletId && s.ClosedAt == null);
                if (shift != null && shift.OpenedAt <= old.At) { Move(shift, CashMovementKind.In, old.Amount, text); drawer = true; }
                else drawer = await _counter.NoteAsync(true, old.Amount, text, old.By, old.At);
            }
            _db.Expenses.Add(new Expense
            {
                BusinessDate = old.BusinessDate, Category = old.Category, Amount = -old.Amount, PaidFrom = old.PaidFrom, Note = $"Correction: {reason}",
                At = DateTime.UtcNow, By = _db.CurrentUserId, CorrectsId = old.Id
            });
            // Paid from elsewhere before, from the till now: that is new money out of the drawer.
            var right = request.Expense == null ? null : await Prepare(request.Expense, drawer || old.PaidFrom == ExpensePaidFrom.Other, old);
            await _db.SaveChangesAsync();
            return right;
        }

        private void Move(CashShift shift, CashMovementKind kind, decimal amount, string reason)
        {
            shift.Movements.Add(new CashMovement
            {
                TenantId = _db.CurrentTenantId,
                Kind = kind,
                Amount = amount,
                Reason = reason.Length > 100 ? reason[..100] : reason,
                At = DateTime.UtcNow,
                By = _db.CurrentUserId
            });
            shift.Version++;
        }

        // Checks the expense and adds it with its cash-out line; the caller saves. old: the expense it stands for, whose drawer is used.
        private async Task<Expense> Prepare(ExpenseRequest request, bool drawer, Expense? old = null)
        {
            var category = Categories.FirstOrDefault(c => string.Equals(c, request.Category?.Trim(), StringComparison.OrdinalIgnoreCase))
                ?? throw new ArgumentException("Choose a category from the list.");
            if (!Enum.TryParse<ExpensePaidFrom>(request.PaidFrom, true, out var paidFrom) || int.TryParse(request.PaidFrom, out _))
                throw new ArgumentException("Choose paid from the till or from elsewhere.");
            var amount = BillCalculator.Paise(request.Amount);
            if (amount <= 0 || amount > MaxExpense) throw new ArgumentException("Enter an amount above 0, up to 10,00,000.");
            var note = request.Note?.Trim();
            if (note is { Length: > 100 }) throw new ArgumentException("The note can be at most 100 characters.");

            var reason = string.IsNullOrEmpty(note) ? $"Expense: {category}" : $"Expense: {category} - {note}";
            CashShift? shift = null;
            if (paidFrom == ExpensePaidFrom.Till && drawer)
            {
                shift = await _db.CashShifts.Include(s => s.Movements)
                    .FirstOrDefaultAsync(s => s.OutletId == _db.CurrentOutletId && s.ClosedAt == null);
                if (shift == null && !await _counter.NoteAsync(false, amount, reason, old?.PaidFrom == ExpensePaidFrom.Till ? old.By : null))
                    throw new ArgumentException("Open a till shift first, or choose paid from elsewhere.");
            }

            var expense = new Expense
            {
                BusinessDate = await _bills.Today(),
                Category = category,
                Amount = amount,
                PaidFrom = paidFrom,
                Note = string.IsNullOrEmpty(note) ? null : note,
                At = DateTime.UtcNow,
                By = _db.CurrentUserId
            };
            _db.Expenses.Add(expense);
            if (shift != null) Move(shift, CashMovementKind.Out, amount, reason);
            return expense;
        }

        public async Task<ExpenseListDto> List(DateOnly? date)
        {
            var day = date ?? await _bills.Today();
            var list = await _db.Expenses.Where(e => e.OutletId == _db.CurrentOutletId && e.BusinessDate == day).OrderBy(e => e.At).ToListAsync();
            return new ExpenseListDto(day, list.Sum(e => e.Amount), list.Where(e => e.PaidFrom == ExpensePaidFrom.Till).Sum(e => e.Amount),
                list.Select(e => ToDto(e) with { Corrected = list.Any(c => c.CorrectsId == e.Id) }).ToList());
        }

        // Expenses per category for a range of days (for the reports).
        public static async Task<List<ExpenseTotalDto>> Totals(AppDbContext db, DateOnly from, DateOnly to) =>
            (await db.Expenses.Where(e => e.OutletId == db.CurrentOutletId && e.BusinessDate >= from && e.BusinessDate <= to).ToListAsync())
                .GroupBy(e => e.Category).Select(g => new ExpenseTotalDto(g.Key, g.Count() - 2 * g.Count(e => e.CorrectsId != null), g.Sum(e => e.Amount)))
                .Where(e => e.Count > 0 || e.Amount != 0)
                .OrderByDescending(e => e.Amount).ToList();

        public static ExpenseDto ToDto(Expense e) => new(e.Id, e.BusinessDate, e.Category, e.Amount, e.PaidFrom.ToString(), e.Note, e.At, e.CorrectsId);
    }

    public static class ExpenseEndpoints
    {
        private static readonly string[] Till = { "cashier", "manager", "admin" };

        public static WebApplication MapExpenseEndpoints(this WebApplication app)
        {
            app.MapPost("/api/expenses", async (ExpenseRequest request, ExpenseService expenses) =>
            {
                try
                {
                    var expense = await expenses.Add(request);
                    return Results.Created($"/api/expenses/{expense.Id}", ExpenseService.ToDto(expense));
                }
                catch (ArgumentException ex)
                {
                    return Results.BadRequest(new { message = ex.Message });
                }
            })
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithTags("Expenses")
                .RequireCapability(Capabilities.Expenses)
                .WithName("AddExpense").WithSummary("Record money spent (from the till = cash out of the open shift)");

            app.MapPost("/api/expenses/{id:int}/correct", async (int id, ExpenseCorrectionRequest request, ExpenseService expenses) =>
            {
                try
                {
                    return Results.Ok(await expenses.Correct(id, request) is { } right ? ExpenseService.ToDto(right) : null);
                }
                catch (ArgumentException ex)
                {
                    return Results.BadRequest(new { message = ex.Message });
                }
                catch (KeyNotFoundException ex)
                {
                    return Results.NotFound(new { message = ex.Message });
                }
                catch (InvalidOperationException ex)
                {
                    return Results.Conflict(new { message = ex.Message });
                }
            })
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithTags("Expenses")
                .RequireCapability(Capabilities.Expenses)
                .WithName("CorrectExpense").WithSummary("Take back a wrong expense of today and enter the right one; both lines stay");

            app.MapGet("/api/expenses", async (string? date, ExpenseService expenses) =>
            {
                DateOnly? day = null;
                if (!string.IsNullOrWhiteSpace(date))
                {
                    if (!DateOnly.TryParseExact(date, "yyyy-MM-dd", out var parsed)) return Results.BadRequest(new { message = "Use date=YYYY-MM-DD." });
                    day = parsed;
                }
                return Results.Ok(await expenses.List(day));
            })
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithTags("Expenses")
                .RequireCapability(Capabilities.Expenses)
                .WithName("GetExpenses").WithSummary("Expenses of one business day (today by default)");

            return app;
        }
    }
}
