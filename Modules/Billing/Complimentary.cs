using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Billing
{
    // COMP1a (Mahesh, 13 Dec 2026): some dishes, or the whole order, on the house. They stay on the order (kitchen,
    // stock and item counts still see them), and on the bill they are 0 with no tax. Owner and manager mark them;
    // a cashier needs a manager PIN; waiters never. Only before the bill is paid.
    public record ComplimentaryRequest(List<int>? ItemIds = null, bool WholeOrder = false, string? Reason = null, string? ApproverPin = null, bool Free = true);

    public static class Complimentary
    {
        public const int ReasonMin = 3;
        public const int ReasonMax = 100;
        public const string ReasonMessage = "Give a reason of 3 to 100 characters.";
        public const string NoLinesMessage = "Choose the items of this order to make complimentary.";
        public const string PaidMessage = "This bill is already paid. Void it first if it must change.";
        private static readonly string[] Till = { "cashier", "manager", "admin" };

        // The menu value of the complimentary lines of an order.
        public static decimal ValueOf(IEnumerable<OrderItem> items) =>
            items.Where(i => i.Complimentary).Sum(i => BillCalculator.Paise(i.Quantity * i.UnitPrice));

        // The price a line is billed at.
        public static decimal PriceOf(OrderItem item) => item.Complimentary ? 0m : item.UnitPrice;

        // COMP2: every dish of the order is on the house.
        public static bool AllFree(KitchenOrder order) => order.Items.Count > 0 && order.Items.All(i => i.Complimentary);

        // After a bill is made or worked out again: its complimentary value and reason; a bill where every dish is
        // complimentary and nothing is left to pay is Paid at once, with no payment.
        public static void Apply(Bill bill, KitchenOrder order)
        {
            bill.ComplimentaryValue = ValueOf(order.Items);
            bill.ComplimentaryReason = bill.ComplimentaryValue > 0m ? order.ComplimentaryReason : null;
            if (bill.Status == BillStatus.Unpaid && bill.Total == 0m && bill.Payments.Count == 0
                && order.Items.Count > 0 && order.Items.All(i => i.Complimentary))
            {
                bill.Status = BillStatus.Paid;
                bill.PaidAt = DateTime.UtcNow;
            }
        }

        public static WebApplication MapComplimentaryEndpoints(this WebApplication app)
        {
            app.MapPost("/api/orders/{id:int}/complimentary", async (int id, ComplimentaryRequest request, ClaimsPrincipal caller,
                AppDbContext db, ApprovalService approvals) =>
            {
                var reason = request.Reason?.Trim();
                if (request.Free && (string.IsNullOrEmpty(reason) || reason.Length < ReasonMin || reason.Length > ReasonMax))
                    return Results.BadRequest(new { message = ReasonMessage });
                var order = await db.KitchenOrders.Include(o => o.Items).FirstOrDefaultAsync(o => o.Id == id);
                if (order == null) return Results.NotFound();
                if (order.Status == OrderStatus.Cancelled) return Results.BadRequest(new { message = "A cancelled order cannot be changed." });
                var wanted = request.ItemIds?.Distinct().ToList() ?? new List<int>();
                var lines = request.WholeOrder ? order.Items.ToList() : order.Items.Where(i => wanted.Contains(i.Id)).ToList();
                if (lines.Count == 0 || (!request.WholeOrder && lines.Count != wanted.Count))
                    return Results.BadRequest(new { message = NoLinesMessage });
                var bill = await db.Bills.Include(b => b.Lines).Include(b => b.Payments)
                    .FirstOrDefaultAsync(b => b.KitchenOrderId == id && b.Status != BillStatus.Void);
                if (bill != null && (bill.Status != BillStatus.Unpaid || bill.Payments.Count > 0))
                    return Results.Json(new { code = "paid", message = PaidMessage }, statusCode: StatusCodes.Status409Conflict);

                string approvedBy;
                try
                {
                    approvedBy = await approvals.Approver(caller, request.ApproverPin);
                }
                catch (ApprovalException ex)
                {
                    return Results.Json(new { code = ex.Code, message = ex.Message }, statusCode: ex.Status);
                }

                foreach (var line in lines) line.Complimentary = request.Free;
                if (request.Free) order.ComplimentaryReason = reason;
                else if (!order.Items.Any(i => i.Complimentary)) order.ComplimentaryReason = null;
                order.Version++;
                var names = string.Join(", ", lines.Select(l => l.ItemName));
                approvals.Record("KitchenOrder", id.ToString(), request.Free
                    ? $"Complimentary ({reason}): {names}. Allowed by {approvedBy}"
                    : $"Complimentary taken off: {names}. By {approvedBy}");
                try
                {
                    if (bill != null) await BillService.RefreshUnpaid(db, bill, order);
                }
                catch (ArgumentException ex)
                {
                    return Results.BadRequest(new { message = ex.Message });
                }
                await db.SaveChangesAsync();
                return Results.Ok(new
                {
                    order = POSSystem.Dtos.OrderMapping.ToDto(order),
                    complimentaryValue = ValueOf(order.Items),
                    billId = bill?.Id,
                    billStatus = bill?.Status.ToString()
                });
            })
            .RequireAuthorization(p => p.RequireRole(Till))
            .WithName("SetComplimentary")
            .WithSummary("Make dishes of an order complimentary (or take it off)");
            return app;
        }
    }
}
