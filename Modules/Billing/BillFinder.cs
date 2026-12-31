using System;
using System.Linq;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Billing
{
    public record FoundBillDto(int Id, int OrderId, string InvoiceNumber, DateOnly BusinessDate, decimal Total, string Status, string? CustomerName, string? CustomerPhone);

    // FIND1 (owner, 24 Dec 2026): an old bill by its number (5, or INV/26-27/0005) or by the guest's mobile number, of any day.
    public static class BillFinder
    {
        public const int Most = 20;
        public const int MinPhoneDigits = 4;
        private static readonly string[] Till = { "cashier", "manager", "admin" };

        // The typed text as a bill count (null: not a plain number) and as the end of a mobile number (null: too short or not a number).
        public static (int? Count, string? Phone) Read(string text)
        {
            var digits = new string(text.Where(char.IsAsciiDigit).ToArray());
            if (digits.Length == 0 || text.Any(c => !char.IsAsciiDigit(c) && c is not (' ' or '+' or '-'))) return (null, null);
            int? count = digits.Length <= 7 && text.All(char.IsAsciiDigit) ? int.Parse(digits) : null;
            return (count, digits.Length < MinPhoneDigits ? null : digits.Length > 10 ? digits[^10..] : digits);
        }

        // The bills that fit the typed text; the Orders page and the Help box (HELP3) use the same rule.
        public static IQueryable<Bill> Fitting(IQueryable<Bill> bills, string text)
        {
            var (count, phone) = Read(text);
            var number = text.ToUpperInvariant();
            return count == null && phone == null
                ? bills.Where(b => b.InvoiceNumber.ToUpper().Contains(number))
                : bills.Where(b => (count != null && b.Sequence == count)
                    || (phone != null && b.CustomerPhone != null && b.CustomerPhone.Replace(" ", "").Replace("-", "").EndsWith(phone)));
        }

        public static WebApplication MapBillFinderEndpoints(this WebApplication app)
        {
            app.MapGet("/api/bills/find", async (string? q, AppDbContext db) =>
            {
                var text = (q ?? string.Empty).Trim();
                if (text.Length is 0 or > 24) return Results.BadRequest(new { message = "Type a bill number or a mobile number." });
                var outlet = db.CurrentOutletId;
                var bills = Fitting(db.Bills.AsNoTracking().Where(b => b.OutletId == outlet), text);
                return Results.Ok(await bills.OrderByDescending(b => b.Id).Take(Most)
                    .Select(b => new FoundBillDto(b.Id, b.KitchenOrderId, b.InvoiceNumber, b.BusinessDate, b.Total, b.Status.ToString(), b.CustomerName, b.CustomerPhone))
                    .ToListAsync());
            })
                .RequireAuthorization(p => p.RequireRole(Till)).WithTags("Billing")
                .WithName("FindBills").WithSummary("Bills of any day by bill number or by the end of the guest's mobile number (newest 20)");
            return app;
        }
    }
}
