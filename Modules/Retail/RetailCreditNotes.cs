using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Platform;

namespace POSSystem.Retail
{
    public record RetailCreditNoteLineDto(int Position, string Name, string? Hsn, decimal GstRate, string Unit, decimal Quantity, decimal Taxable,
        decimal Cgst, decimal Sgst, decimal Amount);

    public record RetailCreditNoteTaxDto(decimal GstRate, decimal Taxable, decimal Cgst, decimal Sgst);

    public record RetailCreditNoteDto(int Id, string? CreditNoteNo, DateTime CreatedAt, string? BillNo, int SaleNumber, DateTime? BillDate,
        string? Customer, string? CustomerPhone, string Refund, string Reason, string? CreatedBy, List<RetailCreditNoteLineDto> Lines,
        List<RetailCreditNoteTaxDto> Taxes, decimal Taxable, decimal Cgst, decimal Sgst, decimal Total);

    // P7-05a (Mahesh, 15 Dec 2026): every grocery return is a credit note against the bill it came from. It has its own
    // number per outlet and financial year (CN/26-27/1, a series apart from the bills), the GST in each line worked out
    // from the bill line (the same way the GST report takes returns off), a printable view and a CSV for the accountant.
    // Owner and manager only, like returns.
    public static class RetailCreditNotes
    {
        public const string Series = "CN";
        private static readonly string[] Keepers = { "admin", "manager" };

        private static IResult Problem(string message) => Results.BadRequest(new { message });

        private static decimal Money(decimal value) => RetailPricing.Money(value);

        // 2026, 5 -> "CN/26-27/5"
        public static string Text(int year, int number) => $"{Series}/{RetailBillNumbers.YearText(year)}/{number}";

        // Gives a new return the next credit note number of this outlet's financial year.
        public static async Task NumberAsync(AppDbContext db, RetailReturn back)
        {
            var (year, _) = await RetailBillNumbers.TodayAsync(db);
            var outletId = db.CurrentOutletId;
            var last = await db.RetailReturns.Where(r => r.OutletId == outletId && r.FinancialYear == year && r.CreditNumber != null)
                .MaxAsync(r => (int?)r.CreditNumber) ?? 0;
            back.FinancialYear = year;
            back.CreditNumber = last + 1;
            back.CreditNoteNo = Text(year, last + 1);
        }

        // The GST in what a returned line gave back: the bill line's tax in proportion, split into CGST and SGST.
        public static (decimal Taxable, decimal Cgst, decimal Sgst) Split(decimal amount, decimal soldTaxable, decimal soldTax)
        {
            var paid = soldTaxable + soldTax;
            var tax = paid > 0 ? Money(amount * soldTax / paid) : 0m;
            var cgst = Money(tax / 2m);
            return (amount - tax, cgst, tax - cgst);
        }

        private static async Task<List<RetailCreditNoteDto>> BuildAsync(AppDbContext db, List<RetailReturn> returns)
        {
            var saleIds = returns.Select(r => r.RetailSaleId).Distinct().ToList();
            var sales = await db.RetailSales.AsNoTracking().Include(s => s.Lines).Where(s => saleIds.Contains(s.Id)).ToDictionaryAsync(s => s.Id);
            var customerIds = sales.Values.Where(s => s.RetailCustomerId != null).Select(s => s.RetailCustomerId!.Value).Distinct().ToList();
            var customers = await db.RetailCustomers.AsNoTracking().Where(c => customerIds.Contains(c.Id)).ToDictionaryAsync(c => c.Id);
            var notes = new List<RetailCreditNoteDto>();
            foreach (var r in returns)
            {
                var sale = sales[r.RetailSaleId];
                var lines = new List<RetailCreditNoteLineDto>();
                foreach (var l in r.Lines.OrderBy(l => l.Position))
                {
                    var sold = sale.Lines.FirstOrDefault(s => s.Position == l.Position);
                    var (taxable, cgst, sgst) = sold == null ? (l.Amount, 0m, 0m) : Split(l.Amount, sold.Taxable, sold.Tax);
                    lines.Add(new RetailCreditNoteLineDto(l.Position, l.Name, sold?.Hsn, sold?.GstRate ?? 0m, l.Unit, l.Quantity, taxable, cgst, sgst, l.Amount));
                }
                var taxes = lines.GroupBy(l => l.GstRate).OrderBy(g => g.Key)
                    .Select(g => new RetailCreditNoteTaxDto(g.Key, g.Sum(l => l.Taxable), g.Sum(l => l.Cgst), g.Sum(l => l.Sgst))).ToList();
                var customer = sale.RetailCustomerId is { } id ? customers.GetValueOrDefault(id) : null;
                notes.Add(new RetailCreditNoteDto(r.Id, r.CreditNoteNo, r.CreatedAt, sale.BillNo, r.SaleNumber, sale.PaidAt, customer?.Name, customer?.Phone,
                    r.Refund, r.Reason, r.CreatedBy, lines, taxes, lines.Sum(l => l.Taxable), lines.Sum(l => l.Cgst), lines.Sum(l => l.Sgst), r.Amount));
            }
            return notes;
        }

        private static string Field(string? value)
        {
            var text = value ?? string.Empty;
            return text.IndexOfAny(new[] { ',', '"', '\n', '\r' }) >= 0 ? $"\"{text.Replace("\"", "\"\"")}\"" : text;
        }

        private static string Amount(decimal value) => value.ToString("0.00", CultureInfo.InvariantCulture);

        private static string Refund(string refund) => refund switch
        {
            RetailReturn.Upi => "UPI",
            RetailReturn.Khata => "Khata",
            _ => "Cash",
        };

        // One row per credit note and GST rate (what GSTR-1 asks for), then the total.
        public static string Csv(List<RetailCreditNoteDto> notes, TimeZoneInfo zone, int dayStart)
        {
            string Day(DateTime? utc) => utc == null ? string.Empty
                : RetailReports.DayOf(utc.Value, zone, dayStart).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            var csv = new StringBuilder("Credit note,Date,Bill,Bill date,Customer,Refund,GST rate,Taxable,CGST,SGST,Total,Reason\n");
            foreach (var n in notes)
            {
                foreach (var t in n.Taxes)
                {
                    csv.Append(Field(n.CreditNoteNo)).Append(',').Append(Day(n.CreatedAt)).Append(',')
                        .Append(Field(n.BillNo ?? n.SaleNumber.ToString(CultureInfo.InvariantCulture))).Append(',').Append(Day(n.BillDate)).Append(',')
                        .Append(Field(n.Customer)).Append(',').Append(Refund(n.Refund)).Append(',')
                        .Append(t.GstRate.ToString("0.##", CultureInfo.InvariantCulture)).Append(',')
                        .Append(Amount(t.Taxable)).Append(',').Append(Amount(t.Cgst)).Append(',').Append(Amount(t.Sgst)).Append(',')
                        .Append(Amount(t.Taxable + t.Cgst + t.Sgst)).Append(',').Append(Field(n.Reason)).Append('\n');
                }
            }
            csv.Append($"Total,,,,,,,{Amount(notes.Sum(n => n.Taxable))},{Amount(notes.Sum(n => n.Cgst))},{Amount(notes.Sum(n => n.Sgst))},{Amount(notes.Sum(n => n.Total))},\n");
            return csv.ToString();
        }

        public static IEndpointRouteBuilder MapRetailCreditNoteEndpoints(this IEndpointRouteBuilder app)
        {
            var group = app.MapGroup("/api/retail/returns").WithTags("Retail").RequireCapability(Capabilities.Retail)
                .RequireAuthorization()
                .AddEndpointFilter(async (context, next) =>
                    Keepers.Any(context.HttpContext.User.IsInRole)
                        ? await next(context)
                        : Results.Json(new { message = "Only the owner or manager can take returns." }, statusCode: StatusCodes.Status403Forbidden));

            group.MapGet("/{id:int}/credit-note", async (int id, AppDbContext db) =>
            {
                var outlet = db.CurrentOutletId;
                var back = await db.RetailReturns.AsNoTracking().Include(r => r.Lines).FirstOrDefaultAsync(r => r.Id == id && r.OutletId == outlet);
                if (back == null) return Results.NotFound(new { message = "No return has this number at this shop." });
                return Results.Ok((await BuildAsync(db, new List<RetailReturn> { back }))[0]);
            }).WithName("GetRetailCreditNote").WithSummary("The credit note of a grocery return, with GST by line and rate");

            // from and to are business days (yyyy-MM-dd); no dates means today. At most 92 days.
            group.MapGet("/credit-notes/csv", async (string? from, string? to, AppDbContext db) =>
            {
                var (range, problem) = await RetailReports.RangeAsync(db, from, to);
                if (range == null) return Problem(problem!);
                var outlet = db.CurrentOutletId;
                var returns = await db.RetailReturns.AsNoTracking().Include(r => r.Lines)
                    .Where(r => r.OutletId == outlet && r.CreditNoteNo != null && r.CreatedAt >= range.Start && r.CreatedAt < range.End)
                    .OrderBy(r => r.FinancialYear).ThenBy(r => r.CreditNumber).ToListAsync();
                var csv = Csv(await BuildAsync(db, returns), range.Zone, range.DayStart);
                return Results.File(Encoding.UTF8.GetBytes(csv), "text/csv", $"grocery-credit-notes-{range.From:yyyy-MM-dd}-to-{range.To:yyyy-MM-dd}.csv");
            }).WithName("GetRetailCreditNotesCsv").WithSummary("Credit notes of a range of business days as CSV, by GST rate");

            return app;
        }
    }
}
