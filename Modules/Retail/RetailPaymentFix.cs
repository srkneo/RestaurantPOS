using System;
using System.Linq;
using System.Security.Claims;
using System.Text.Json;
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
    public record RetailPaymentFixRequest(string? To);

    // PAYFIX1 (owner, 24 Dec 2026): a grocery bill of today was paid by UPI and saved as cash, or the other way round. The owner, a manager
    // or a cashier with the manager PIN moves the money to the right side. Only while the shift of the bill is open: a closed shift was counted.
    public static class RetailPaymentFix
    {
        private static readonly string[] Sellers = { "admin", "manager", "cashier" };

        private static IResult Problem(string message, int status = 400) => Results.Json(new { message }, statusCode: status);

        public static IEndpointRouteBuilder MapRetailPaymentFixEndpoints(this IEndpointRouteBuilder app)
        {
            app.MapPost("/api/retail/sales/{id:int}/payment", (int id, RetailPaymentFixRequest req, AppDbContext db, HttpRequest request, UserManager<AppUser> users, IMemoryCache cache, ClaimsPrincipal user) =>
                ChangeAsync(id, req.To, request.Headers[RetailApprovals.PinHeader].ToString(), db, users, cache, user))
                .RequireAuthorization(p => p.RequireRole(Sellers)).RequireCapability(Capabilities.Retail).WithTags("Retail")
                .WithName("ChangeRetailPayment").WithSummary("Cash instead of UPI or UPI instead of cash on a bill of today (owner, manager or manager PIN)");
            return app;
        }

        // Also called by the Help box (HELP4), which shows a card first.
        public static async Task<IResult> ChangeAsync(int id, string? to, string? pin, AppDbContext db, UserManager<AppUser> users, IMemoryCache cache, ClaimsPrincipal user)
        {
            var outlet = db.CurrentOutletId;
            var sale = await db.RetailSales.Include(s => s.Lines).FirstOrDefaultAsync(s => s.Id == id && s.OutletId == outlet && s.Status == RetailSale.Paid);
            if (sale == null) return Problem("This bill was not found.", 404);
            if (to is not ("cash" or "upi")) return Problem("Choose Cash or UPI.");
            var cash = sale.Cash - sale.Change;
            var amount = to == "upi" ? cash : sale.Upi;
            if (amount <= 0) return Problem(to == "upi" ? "No cash was taken for this bill." : "No UPI was taken for this bill.");
            var shop = await db.Outlets.AsNoTracking().FirstAsync(o => o.Id == outlet);
            var today = BusinessClock.BusinessDate(DateTime.UtcNow, shop.TimeZone, shop.BusinessDayStartHour);
            if (sale.PaidAt is not { } paidAt || BusinessClock.BusinessDate(paidAt, shop.TimeZone, shop.BusinessDayStartHour) != today)
                return Problem("Only a bill of today can be changed.");
            if (await db.RetailReturns.AnyAsync(r => r.RetailSaleId == id)) return Problem("Something of this bill came back already, so it can't be changed.");
            if (sale.RetailShiftId is { } shift && await db.RetailShifts.AnyAsync(s => s.Id == shift && s.ClosedAt != null))
                return Problem("The shift of this bill is closed and its drawer was counted.");
            var (approvedBy, refused) = await RetailApprovals.ApproveAsync(db, users, cache, user, pin);
            if (refused != null) return refused;

            sale.Cash = to == "upi" ? 0m : cash + sale.Upi;
            sale.Upi = to == "upi" ? sale.Upi + cash : 0m;
            sale.Change = 0m;
            var from = to == "upi" ? "Cash to UPI" : "UPI to Cash";
            db.AuditLogs.Add(new AuditLog
            {
                Action = "Approve", EntityType = "Bill", EntityId = sale.BillNo ?? $"{sale.Number}",
                Details = JsonSerializer.Serialize(new { approval = FormattableString.Invariant($"Payment of {amount:0.00} changed from {from}, allowed by {approvedBy}") })
            });
            db.PaymentChanges.Add(new PaymentChange
            {
                Kind = PaymentChange.GroceryBill, DocumentId = sale.Id, BillNo = sale.BillNo ?? $"{sale.Number}", Amount = amount,
                ToUpi = to == "upi", ApprovedBy = approvedBy == null ? "" : approvedBy[..Math.Min(100, approvedBy.Length)],
            });
            await db.SaveChangesAsync();
            return Results.Ok(RetailPricing.ToDto(sale));
        }
    }
}
