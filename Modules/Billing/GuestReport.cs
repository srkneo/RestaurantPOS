using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Billing
{
    public record GuestDayDto(DateOnly Date, int Guests, int Bills, decimal Total, decimal AveragePerGuest);
    public record GuestReportDto(DateOnly From, DateOnly To, int Guests, int DineInBills, int BillsWithGuests, decimal Total,
        decimal AveragePerGuest, IReadOnlyList<GuestDayDto> Days);

    // GUEST1a (billing gaps, spec 25): guests served and spend per guest for a range of business days.
    // Only bills that carry a number of guests count towards the average; void bills never count.
    public static class GuestReport
    {
        private static readonly string[] Managers = { "manager", "admin" };

        public static WebApplication MapGuestReport(this WebApplication app)
        {
            app.MapGet("/api/reports/guests", async (string? from, string? to, AppDbContext db, BillService bills) =>
            {
                var range = await SalesReports.Range(from, to, bills);
                if (range.Error != null) return Results.BadRequest(new { message = range.Error });
                return Results.Ok(await Build(db, range.From, range.To));
            })
                .RequireAuthorization(p => p.RequireRole(Managers))
                .WithTags("Reports")
                .WithName("GetGuestReport").WithSummary("Guests, dine-in bills and average spend per guest for a range of business days");
            return app;
        }

        public static async Task<GuestReportDto> Build(AppDbContext db, DateOnly from, DateOnly to)
        {
            var bills = await db.Bills.AsNoTracking()
                .Where(b => b.OutletId == db.CurrentOutletId && b.BusinessDate >= from && b.BusinessDate <= to && b.Status != BillStatus.Void)
                .Select(b => new { b.KitchenOrderId, b.BusinessDate, b.Guests, b.Total })
                .ToListAsync();
            var orderIds = bills.Select(b => b.KitchenOrderId).Distinct().ToList();
            var dineIn = (await db.KitchenOrders.AsNoTracking()
                .Where(o => orderIds.Contains(o.Id) && o.OrderType == OrderType.DineIn)
                .Select(o => o.Id).ToListAsync()).ToHashSet();

            var withGuests = bills.Where(b => b.Guests is > 0).ToList();
            var days = withGuests.GroupBy(b => b.BusinessDate).OrderBy(g => g.Key)
                .Select(g => new GuestDayDto(g.Key, g.Sum(b => b.Guests!.Value), g.Count(), g.Sum(b => b.Total),
                    Average(g.Sum(b => b.Total), g.Sum(b => b.Guests!.Value))))
                .ToList();
            var guests = withGuests.Sum(b => b.Guests!.Value);
            var total = withGuests.Sum(b => b.Total);
            return new GuestReportDto(from, to, guests, bills.Count(b => dineIn.Contains(b.KitchenOrderId)), withGuests.Count, total,
                Average(total, guests), days);
        }

        private static decimal Average(decimal total, int guests) => guests > 0 ? BillCalculator.Paise(total / guests) : 0m;
    }
}
