using System;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Retail
{
    // GAP02a (Mahesh, 15 Dec 2026): grocery bill numbers. GST asks for invoice numbers that run in order and are unique
    // within a financial year (1 April to 31 March), so each outlet counts 1, 2, 3... and starts again at 1 every April.
    // The receipt prints the outlet's bill prefix, the year and the count, like INV/26-27/5 (16 letters at most for GST).
    // Retail keeps its own copy of these rules: the Billing module is restaurant-only (RetailGuardTests).
    public static class RetailBillNumbers
    {
        public static int YearOf(DateOnly day) => day.Month >= 4 ? day.Year : day.Year - 1;

        // 2026 -> "26-27"
        public static string YearText(int year) => $"{year % 100:00}-{(year + 1) % 100:00}";

        public static string Text(string? prefix, int year, int number)
        {
            var p = string.IsNullOrWhiteSpace(prefix) ? "INV" : prefix.Trim().ToUpperInvariant();
            return $"{p}/{YearText(year)}/{number}";
        }

        // This outlet's financial year today (by its business day, so a sale at 1 am on 1 April before the day starts is
        // still in March) and its bill prefix.
        public static async Task<(int Year, string Prefix)> TodayAsync(AppDbContext db)
        {
            var outlet = await db.Outlets.AsNoTracking()
                .Where(o => o.Id == db.CurrentOutletId && o.TenantId == db.CurrentTenantId)
                .Select(o => new { o.TimeZone, o.BusinessDayStartHour, o.Settings }).FirstOrDefaultAsync();
            var day = BusinessClock.BusinessDate(DateTime.UtcNow, outlet?.TimeZone, outlet?.BusinessDayStartHour ?? BusinessClock.DefaultDayStartHour);
            var prefix = outlet == null ? "INV" : OutletSettings.Parse(outlet.Settings).BillPrefix;
            return (YearOf(day), string.IsNullOrWhiteSpace(prefix) ? "INV" : prefix);
        }
    }
}
