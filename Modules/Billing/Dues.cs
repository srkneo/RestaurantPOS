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
using POSSystem.Interfaces;
using POSSystem.Models;
using POSSystem.Platform;

namespace POSSystem.Billing
{
    // DUE1a (Mahesh, 13 Dec 2026): pay later (due) for regular guests. A bill on due stays Unpaid with the guest on it;
    // the guest pays on any later day with the usual payments endpoint. Built so the phase 7 khata can reuse it.
    public record PutOnDueRequest(int? CustomerId, int Version, string? ApproverPin = null);
    public record DueSettingsDto(bool DueEnabled, decimal MaxDuePerGuest);
    public record DueGuestDto(int CustomerId, string Name, string Phone, int Bills, decimal Total, DateTime OldestAt);
    public record DueBillDto(int BillId, string InvoiceNumber, DateOnly BusinessDate, DateTime DueAt, decimal Total, decimal Paid, decimal Due, int Version);
    public record DueGuestBillsDto(int CustomerId, string Name, string Phone, decimal Total, IReadOnlyList<DueBillDto> Bills);

    public class DueService
    {
        public const decimal MaxLimit = 1_000_000m;
        private readonly AppDbContext _db;

        public DueService(AppDbContext db)
        {
            _db = db;
        }

        private static string Money(decimal amount) => amount.ToString("0.##", CultureInfo.InvariantCulture);

        private async Task<Outlet> OutletAsync() =>
            await _db.Outlets.FirstOrDefaultAsync(o => o.Id == _db.CurrentOutletId && o.TenantId == _db.CurrentTenantId)
            ?? throw new KeyNotFoundException("Outlet not found.");

        public async Task<DueSettingsDto> Settings()
        {
            var s = (await OutletAsync()).GetSettings();
            return new DueSettingsDto(s.DueEnabled, s.MaxDuePerGuest);
        }

        public async Task<DueSettingsDto> SaveSettings(DueSettingsDto request)
        {
            var max = BillCalculator.Paise(request.MaxDuePerGuest);
            if (max <= 0 || max > MaxLimit) throw new ArgumentException("The most a guest can owe must be above 0 and at most 1000000 rupees.");
            var outlet = await OutletAsync();
            var s = outlet.GetSettings();
            s.DueEnabled = request.DueEnabled;
            s.MaxDuePerGuest = max;
            outlet.Settings = s.ToJson();
            await _db.SaveChangesAsync();
            return new DueSettingsDto(s.DueEnabled, s.MaxDuePerGuest);
        }

        // Bills still owed: on due, not paid and not void (a void bill leaves the dues at once).
        private IQueryable<Bill> OpenDueBills() =>
            _db.Bills.Include(b => b.Payments).Where(b => b.OutletId == _db.CurrentOutletId && b.DueCustomerId != null && b.Status == BillStatus.Unpaid && b.CreditedAt == null);

        // approve is asked only when the guest would owe more than the outlet's limit: a manager or the owner passes at once,
        // a cashier needs a manager PIN (403 pin-required otherwise).
        public async Task<Bill> PutOnDue(int billId, PutOnDueRequest request, Func<Task<string>> approve)
        {
            var bill = await _db.Bills.Include(b => b.Lines).Include(b => b.Payments).FirstOrDefaultAsync(b => b.Id == billId)
                ?? throw new KeyNotFoundException("Bill not found.");
            var settings = (await OutletAsync()).GetSettings();
            if (!settings.DueEnabled) throw new ArgumentException("Pay later (due) is turned off. The owner can turn it on in Billing settings.");
            if (bill.Status == BillStatus.Void) throw new OrderConflictException("This bill is void.");
            if (bill.Status == BillStatus.Paid) throw new OrderConflictException("This bill is already paid.");
            if (bill.CreditedAt != null) throw new OrderConflictException("This bill has a credit note.");
            if (bill.DueCustomerId != null) throw new OrderConflictException("This bill is already on due.");
            if (bill.Version != request.Version) throw new OrderConflictException("This bill was changed on another screen.");
            if (request.CustomerId is not { } customerId) throw new ArgumentException("Choose the loyalty guest who will pay later.");
            var guest = await _db.Customers.FirstOrDefaultAsync(c => c.Id == customerId) ?? throw new KeyNotFoundException("Guest not found.");
            var amount = BillService.DueOf(bill);
            if (amount <= 0) throw new OrderConflictException("Nothing is due on this bill.");

            var owed = (await OpenDueBills().Where(b => b.DueCustomerId == customerId).ToListAsync()).Sum(BillService.DueOf);
            string? approvedBy = null;
            if (owed + amount > settings.MaxDuePerGuest)
            {
                try
                {
                    approvedBy = await approve();
                }
                catch (ApprovalException e) when (e.Code == "pin-required")
                {
                    throw new ApprovalException("pin-required", 403,
                        $"{guest.Name} would owe {Money(owed + amount)} rupees, more than the limit of {Money(settings.MaxDuePerGuest)} rupees. A manager PIN is needed.");
                }
            }

            bill.DueCustomerId = guest.Id;
            bill.DueAt = DateTime.UtcNow;
            bill.DueAmount = amount;
            bill.DueBy = _db.CurrentUserId;
            bill.DueApprovedBy = approvedBy;
            bill.Version++;
            await _db.SaveChangesAsync();
            return bill;
        }

        public async Task<List<DueGuestDto>> Guests()
        {
            var bills = await OpenDueBills().ToListAsync();
            var ids = bills.Select(b => b.DueCustomerId!.Value).Distinct().ToList();
            var guests = await _db.Customers.Where(c => ids.Contains(c.Id)).ToDictionaryAsync(c => c.Id);
            return bills.Where(b => guests.ContainsKey(b.DueCustomerId!.Value))
                .GroupBy(b => b.DueCustomerId!.Value)
                .Select(g => new DueGuestDto(g.Key, guests[g.Key].Name, guests[g.Key].Phone, g.Count(), g.Sum(BillService.DueOf), g.Min(b => b.DueAt!.Value)))
                .Where(d => d.Total > 0)
                .OrderBy(d => d.OldestAt).ToList();
        }

        public async Task<DueGuestBillsDto> GuestBills(int customerId)
        {
            var guest = await _db.Customers.FirstOrDefaultAsync(c => c.Id == customerId) ?? throw new KeyNotFoundException("Guest not found.");
            var bills = await OpenDueBills().Where(b => b.DueCustomerId == customerId).ToListAsync();
            var list = bills.OrderBy(b => b.DueAt)
                .Select(b => new DueBillDto(b.Id, b.InvoiceNumber, b.BusinessDate, b.DueAt!.Value, b.Total, BillService.PaidOf(b), BillService.DueOf(b), b.Version))
                .Where(b => b.Due > 0).ToList();
            return new DueGuestBillsDto(guest.Id, guest.Name, guest.Phone, list.Sum(b => b.Due), list);
        }
    }

    public static class DueEndpoints
    {
        private static readonly string[] Till = { "cashier", "manager", "admin" };

        private static async Task<IResult> Run(Func<Task<IResult>> action)
        {
            try { return await action(); }
            catch (KeyNotFoundException e) { return Results.NotFound(new { message = e.Message }); }
            catch (ApprovalException e) { return ApprovalEndpoints.ApprovalProblem(e); }
            catch (OrderConflictException e) { return Results.Conflict(new { message = e.Message }); }
            catch (DbUpdateConcurrencyException) { return Results.Conflict(new { message = "This bill was changed on another screen." }); }
            catch (ArgumentException e) { return Results.BadRequest(new { message = e.Message }); }
        }

        public static WebApplication MapDueEndpoints(this WebApplication app)
        {
            var dues = app.MapGroup("/api/dues").WithTags("Dues").RequireCapability(Capabilities.Due);

            dues.MapGet("/settings", async (DueService s) => Results.Ok(await s.Settings()))
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("GetDueSettings").WithSummary("Whether pay later (due) is on, and the most one guest can owe");

            dues.MapPut("/settings", (DueSettingsDto request, DueService s) => Run(async () => Results.Ok(await s.SaveSettings(request))))
                .RequireAuthorization(p => p.RequireRole("admin"))
                .WithName("SaveDueSettings").WithSummary("Turn pay later (due) on or off and set the most one guest can owe");

            dues.MapGet("", async (DueService s) => Results.Ok(await s.Guests()))
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("GetDues").WithSummary("Guests who owe money on due bills, oldest first");

            dues.MapGet("/{customerId:int}", (int customerId, DueService s) => Run(async () => Results.Ok(await s.GuestBills(customerId))))
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("GetGuestDues").WithSummary("One guest's due bills; collect with POST /api/bills/{id}/payments");

            app.MapPost("/api/bills/{id:int}/due", (int id, PutOnDueRequest request, ClaimsPrincipal caller, DueService s, ApprovalService approvals,
                    IOrderService orders, BillService bills, AppDbContext db, IDataProtectionProvider protection) => Run(async () =>
                {
                    var bill = await s.PutOnDue(id, request, () => approvals.Approver(caller, request.ApproverPin));
                    // The guest leaves: the order completes like a paid one (when the food is out, or there is no kitchen screen
                    // and no tokens), so the table shows as done until staff tap Customer left.
                    var order = await orders.GetOrder(bill.KitchenOrderId);
                    var outlet = await db.Outlets.FirstOrDefaultAsync(o => o.Id == db.CurrentOutletId && o.TenantId == db.CurrentTenantId);
                    var noKitchenScreen = outlet != null && !outlet.GetSettings().KitchenScreenEnabled;
                    var noKitchenOrTokens = !await bills.HasCapability(Capabilities.KitchenScreen) && !await bills.HasCapability(Capabilities.Tokens);
                    if (order != null && (order.Status is OrderStatus.Ready or OrderStatus.Served || noKitchenScreen || noKitchenOrTokens))
                    {
                        try { await orders.UpdateOrderStatus(bill.KitchenOrderId, OrderStatus.Completed); }
                        catch (InvalidOperationException) { }
                        catch (OrderConflictException) { }
                    }
                    return Results.Ok(PublicBillEndpoints.WithShareToken(protection, bill));
                }))
                .RequireAuthorization(p => p.RequireRole(Till))
                .RequireCapability(Capabilities.Due)
                .WithTags("Dues")
                .WithName("PutBillOnDue").WithSummary("Put an unpaid bill on due for a loyalty guest (pay later)");

            return app;
        }
    }
}
