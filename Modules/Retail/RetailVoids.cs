using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;

namespace POSSystem.Retail
{
    // Kind: "line" (one item taken off) or "bill" (the whole bill cleared). Amount: what it came to on the counter.
    public record RetailVoidRequest(string? Kind, int? ProductId, decimal? Quantity, decimal? Amount, int? Lines, string? Reason, string? Pin);

    public record RetailVoidDto(int Id, string Kind, string? Name, decimal Quantity, decimal Amount, int Lines, string? Reason,
        string UserName, string? ApprovedBy, DateTime CreatedAt);

    public record RetailCashierRowDto(string? UserId, string Name, int Bills, decimal Sales, int Discounts, decimal DiscountAmount,
        int Returns, decimal ReturnAmount, int Voids, decimal VoidAmount);

    // P6-02a (Mahesh, 15 Dec 2026): items and bills taken off at the grocery counter before payment, and the owner's report
    // by cashier (bills, discounts, returns and removals). When the owner asks for it (RetailSetting.VoidPinRequired), a
    // cashier needs a manager PIN for each removal. A held bill removed is always written down (RetailSales DELETE).
    public static class RetailVoids
    {
        public const decimal MaxAmount = 1_000_000m;
        public const decimal MaxQuantity = 9999m;
        public const int MaxLines = 500;
        public const int MaxRows = 500;
        private static readonly string[] Sellers = { "admin", "manager", "cashier" };
        private static readonly string[] Keepers = { "admin", "manager" };

        private static IResult Problem(string message) => Results.BadRequest(new { message });

        private static bool TwoDecimals(decimal value) => decimal.Round(value, 2) == value;

        public static RetailVoidDto ToDto(RetailVoid v) =>
            new(v.Id, v.Kind, v.Name, v.Quantity, v.Amount, v.Lines, v.Reason, v.UserName, v.ApprovedBy, v.CreatedAt);

        // Checks the request; answers the problem to show, or null.
        public static string? Check(RetailVoidRequest req)
        {
            if (req.Kind != RetailVoid.Line && req.Kind != RetailVoid.Bill) return "Say what was removed: one item or the whole bill.";
            if (req.Amount is not { } amount || amount < 0 || amount > MaxAmount) return "Send the amount of what was removed (₹0 to ₹10,00,000).";
            if (!TwoDecimals(amount)) return "Use at most 2 decimals in the amount.";
            if (req.Reason is { Length: > 100 }) return "Keep the reason to 100 letters.";
            if (req.Kind == RetailVoid.Line)
            {
                if (req.ProductId == null) return "Say which item was taken off.";
                if (req.Quantity is not { } quantity || quantity <= 0 || quantity > MaxQuantity) return "Send the quantity taken off (more than 0, at most 9999).";
            }
            else if (req.Lines is not { } lines || lines < 1 || lines > MaxLines) return "Send how many items the bill had (1 to 500).";
            return null;
        }

        // Writes down a removal (saved with the caller's next save).
        public static async Task<RetailVoid> RecordAsync(AppDbContext db, ClaimsPrincipal user, string kind, string? name, decimal quantity,
            decimal amount, int lines, string? reason, string? approvedBy, int? productId = null, int? saleId = null)
        {
            var row = new RetailVoid
            {
                Kind = kind, Name = name is { Length: > 200 } ? name[..200] : name, Quantity = quantity, Amount = amount, Lines = lines,
                Reason = string.IsNullOrWhiteSpace(reason) ? null : reason.Trim(), RetailProductId = productId, RetailSaleId = saleId,
                UserId = RetailShifts.Who(user), UserName = RetailShifts.NameOf(user), ApprovedBy = approvedBy,
                RetailShiftId = (await RetailShifts.OpenShiftAsync(db, user))?.Id,
            };
            db.RetailVoids.Add(row);
            return row;
        }

        // The approver when this outlet asks for a PIN (the owner or manager themselves when no PIN is asked: null for a cashier).
        public static async Task<(string? ApprovedBy, IResult? Problem)> AllowAsync(AppDbContext db, UserManager<AppUser> users,
            IMemoryCache cache, ClaimsPrincipal user, string? pin)
        {
            if ((await RetailSettingsStore.GetAsync(db)).VoidPinRequired) return await RetailApprovals.ApproveAsync(db, users, cache, user, pin);
            return (RetailApprovals.IsKeeper(user) ? RetailShifts.NameOf(user) : null, null);
        }

        public static async Task<List<RetailCashierRowDto>> CashiersAsync(AppDbContext db, RetailReportRange r)
        {
            var outlet = db.CurrentOutletId;
            var sales = await db.RetailSales.AsNoTracking()
                .Where(s => s.OutletId == outlet && s.Status == RetailSale.Paid && s.PaidAt >= r.Start && s.PaidAt < r.End)
                .Select(s => new { s.PaidBy, s.PaidByName, s.Total, s.Discount }).ToListAsync();
            var returns = await db.RetailReturns.AsNoTracking()
                .Where(x => x.OutletId == outlet && x.CreatedAt >= r.Start && x.CreatedAt < r.End)
                .Select(x => new { x.CreatedBy, x.Amount }).ToListAsync();
            var voids = await db.RetailVoids.AsNoTracking()
                .Where(v => v.OutletId == outlet && v.CreatedAt >= r.Start && v.CreatedAt < r.End)
                .Select(v => new { v.UserId, v.UserName, v.Amount }).ToListAsync();

            var names = new Dictionary<string, string>();
            foreach (var s in sales.Where(s => s.PaidBy != null && !string.IsNullOrEmpty(s.PaidByName))) names[s.PaidBy!] = s.PaidByName!;
            foreach (var v in voids.Where(v => !string.IsNullOrEmpty(v.UserName))) names.TryAdd(v.UserId, v.UserName);
            var unknown = returns.Select(x => x.CreatedBy).Where(id => id != null && !names.ContainsKey(id)).Distinct().ToList();
            if (unknown.Count > 0)
            {
                var people = await db.Users.AsNoTracking().Where(u => u.TenantId == db.CurrentTenantId && unknown.Contains(u.Id))
                    .Select(u => new { u.Id, u.DisplayName, u.Email }).ToListAsync();
                foreach (var p in people) names[p.Id] = !string.IsNullOrWhiteSpace(p.DisplayName) ? p.DisplayName! : p.Email ?? p.Id;
            }

            var ids = sales.Select(s => s.PaidBy).Concat(returns.Select(x => x.CreatedBy)).Concat(voids.Select(v => (string?)v.UserId)).Distinct();
            var rows = new List<RetailCashierRowDto>();
            foreach (var id in ids)
            {
                var mine = sales.Where(s => s.PaidBy == id).ToList();
                var back = returns.Where(x => x.CreatedBy == id).ToList();
                var off = voids.Where(v => v.UserId == id).ToList();
                var name = id != null && names.TryGetValue(id, out var known) ? known : "Not known";
                rows.Add(new RetailCashierRowDto(id, name, mine.Count, mine.Sum(s => s.Total), mine.Count(s => s.Discount > 0), mine.Sum(s => s.Discount),
                    back.Count, back.Sum(x => x.Amount), off.Count, off.Sum(v => v.Amount)));
            }
            return rows.OrderByDescending(x => x.Sales).ThenBy(x => x.Name, StringComparer.OrdinalIgnoreCase).ToList();
        }

        public static IEndpointRouteBuilder MapRetailVoidEndpoints(this IEndpointRouteBuilder app)
        {
            var group = app.MapGroup("/api/retail/voids").WithTags("Retail").RequireCapability(Capabilities.Retail);

            group.MapPost("", async (RetailVoidRequest req, AppDbContext db, UserManager<AppUser> users, IMemoryCache cache, ClaimsPrincipal user) =>
            {
                var problem = Check(req);
                if (problem != null) return Problem(problem);
                string? name = null;
                if (req.Kind == RetailVoid.Line)
                {
                    name = await db.RetailProducts.AsNoTracking().Where(p => p.Id == req.ProductId).Select(p => p.Name).FirstOrDefaultAsync();
                    if (name == null) return Results.NotFound(new { message = "This item was not found." });
                }
                var (approvedBy, refused) = await AllowAsync(db, users, cache, user, req.Pin);
                if (refused != null) return refused;
                var row = await RecordAsync(db, user, req.Kind!, name, req.Kind == RetailVoid.Line ? req.Quantity!.Value : 0m, req.Amount!.Value,
                    req.Kind == RetailVoid.Line ? 1 : req.Lines!.Value, req.Reason, approvedBy, req.ProductId);
                await db.SaveChangesAsync();
                return Results.Created($"/api/retail/voids/{row.Id}", ToDto(row));
            }).RequireAuthorization(p => p.RequireRole(Sellers)).WithName("AddRetailVoid")
              .WithSummary("Write down an item taken off a grocery bill or a bill cleared (a cashier may need a manager PIN)");

            group.MapGet("", async (string? from, string? to, AppDbContext db) =>
            {
                var (range, problem) = await RetailReports.RangeAsync(db, from, to);
                if (range == null) return Problem(problem!);
                var outlet = db.CurrentOutletId;
                var rows = await db.RetailVoids.AsNoTracking()
                    .Where(v => v.OutletId == outlet && v.CreatedAt >= range.Start && v.CreatedAt < range.End)
                    .OrderByDescending(v => v.CreatedAt).ThenByDescending(v => v.Id).Take(MaxRows).ToListAsync();
                return Results.Ok(rows.Select(ToDto).ToList());
            }).RequireAuthorization(p => p.RequireRole(Keepers)).WithName("ListRetailVoids").WithSummary("Items and bills taken off at the counter, newest first");

            app.MapGet("/api/retail/reports/cashiers", async (string? from, string? to, AppDbContext db) =>
            {
                var (range, problem) = await RetailReports.RangeAsync(db, from, to);
                if (range == null) return Problem(problem!);
                return Results.Ok(await CashiersAsync(db, range));
            }).WithTags("Retail").RequireCapability(Capabilities.Retail).RequireAuthorization(p => p.RequireRole(Keepers))
              .WithName("GetRetailCashierReport").WithSummary("Bills, discounts, returns and removals by cashier for a range of business days");

            return app;
        }
    }
}
