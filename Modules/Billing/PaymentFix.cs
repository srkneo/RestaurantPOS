using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Security.Claims;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;

namespace POSSystem.Billing
{
    public record PaymentMethodRequest(string? Method, int Version, string? ApproverPin);

    // PAYFIX1 (owner, 24 Dec 2026): money taken as Cash was UPI, or the other way round. A manager (or the manager PIN) changes how it was
    // paid, on the same business day; the amount never changes. What it was before stays in the activity log.
    public static class PaymentFix
    {
        private static readonly string[] Till = { "cashier", "manager", "admin" };
        private static readonly PaymentMethod[] Methods = { PaymentMethod.Cash, PaymentMethod.Upi };

        private static IResult Problem(string message, int status = 400) => Results.Json(new { message }, statusCode: status);

        private static string Name(PaymentMethod method) => method == PaymentMethod.Upi ? "UPI" : method.ToString();

        public static WebApplication MapPaymentFixEndpoints(this WebApplication app)
        {
            app.MapPost("/api/bills/{id:int}/payments/{paymentId:int}/method", async (int id, int paymentId, PaymentMethodRequest request,
                ClaimsPrincipal caller, AppDbContext db, BillService bills, ApprovalService approvals, IDataProtectionProvider protection) =>
            {
                var bill = await db.Bills.Include(b => b.Lines).Include(b => b.Payments).FirstOrDefaultAsync(b => b.Id == id && b.OutletId == db.CurrentOutletId);
                var payment = bill?.Payments.FirstOrDefault(p => p.Id == paymentId);
                if (bill == null || payment == null) return Problem("This payment was not found.", 404);
                if (bill.Version != request.Version) return Problem("This bill was changed on another screen.", 409);
                if (bill.Status == BillStatus.Void) return Problem("This bill is void.");
                if (bill.CreditedAt != null) return Problem("This bill has a credit note.");
                var method = Methods.FirstOrDefault(m => string.Equals(m.ToString(), request.Method?.Trim(), StringComparison.OrdinalIgnoreCase), PaymentMethod.Waived);
                if (method == PaymentMethod.Waived) return Problem("Choose Cash or UPI.");
                if (!Methods.Contains(payment.Method)) return Problem("Only a Cash or UPI payment can be changed.");
                if (payment.Method == method) return Problem($"This payment is {Name(method)} already.");
                var outlet = await db.Outlets.AsNoTracking().FirstAsync(o => o.Id == bill.OutletId);
                if (BusinessClock.BusinessDate(payment.ReceivedAt, outlet.TimeZone, outlet.BusinessDayStartHour) != await bills.Today())
                    return Problem("Only a payment of today can be changed. The day of this payment is closed.");
                string approvedBy;
                try
                {
                    approvedBy = await approvals.Approver(caller, request.ApproverPin);
                }
                catch (ApprovalException ex)
                {
                    return ApprovalEndpoints.ApprovalProblem(ex);
                }
                approvals.Record("Bill", bill.InvoiceNumber,
                    $"Payment of {payment.Amount.ToString("0.00", CultureInfo.InvariantCulture)} changed from {Name(payment.Method)} to {Name(method)}, allowed by {approvedBy}");
                db.PaymentChanges.Add(new PaymentChange
                {
                    Kind = PaymentChange.RestaurantBill, DocumentId = bill.Id, BillNo = bill.InvoiceNumber, Amount = payment.Amount,
                    ToUpi = method == PaymentMethod.Upi, ApprovedBy = approvedBy[..Math.Min(100, approvedBy.Length)],
                });
                payment.Method = method;
                payment.Tendered = null;
                payment.Change = null;
                payment.Reference = null;
                bill.Version++;
                try
                {
                    await db.SaveChangesAsync();
                }
                catch (DbUpdateConcurrencyException)
                {
                    return Problem("This bill was changed on another screen.", 409);
                }
                return Results.Ok(PublicBillEndpoints.WithShareToken(protection, bill));
            })
                .RequireAuthorization(p => p.RequireRole(Till)).WithTags("Billing")
                .WithName("ChangeBillPaymentMethod").WithSummary("Cash instead of UPI or UPI instead of Cash on a payment of today (manager or manager PIN)");
            return app;
        }
    }
}
