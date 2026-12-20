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
using POSSystem.Models;
using POSSystem.Platform;

namespace POSSystem.Retail
{
    public record RetailTaxRowDto(string? Hsn, decimal Rate, decimal Taxable, decimal Cgst, decimal Sgst, decimal Tax, decimal Total);

    public record RetailDayRowDto(DateOnly Date, int Bills, decimal Sales, decimal Returns);

    public record RetailTopProductDto(int ProductId, string Name, string Unit, decimal Quantity, decimal Amount);

    public record RetailSalesReportDto(DateOnly From, DateOnly To, int Bills, decimal Sales, decimal Discount, decimal Saving,
        decimal Cash, decimal Upi, decimal Khata, int ReturnCount, decimal Returns, decimal ReturnCash, decimal ReturnUpi, decimal ReturnKhata,
        decimal KhataPaidCash, decimal KhataPaidUpi, decimal NetSales, decimal CashIn, decimal UpiIn,
        List<RetailTaxRowDto> ByRate, List<RetailTaxRowDto> ByHsn, List<RetailDayRowDto> Days, List<RetailTopProductDto> TopProducts);

    public record RetailStockValueDto(int Products, int NoCost, decimal CostValue, decimal SellingValue, decimal MrpValue);

    public record RetailReportRange(DateOnly From, DateOnly To, DateTime Start, DateTime End, TimeZoneInfo Zone, int DayStart);

    // RTL09a (Mahesh, 15 Dec 2026): grocery reports for the owner and manager, per outlet and per business day (the
    // outlet's time zone and day start hour, like the restaurant reports). Read-only: nothing here changes a bill.
    // Returns count on the day they are made, with the GST in them worked out from the bill line they came from, so the
    // GST figures are what the shop owes for the period. Cash in hand = cash kept on bills less cash refunds plus khata
    // payments in cash; UPI the same way.
    public static class RetailReports
    {
        public const int MaxDays = 92;
        public const int TopCount = 10;
        public const string DateMessage = "Use dates like 2026-12-15.";
        private static readonly string[] Keepers = { "admin", "manager" };

        private static IResult Problem(string message) => Results.BadRequest(new { message });

        private static decimal Money(decimal value) => RetailPricing.Money(value);

        public static DateOnly DayOf(DateTime utc, TimeZoneInfo zone, int dayStart) =>
            DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utc, DateTimeKind.Utc), zone).AddHours(-dayStart));

        public static DateTime StartOf(DateOnly day, TimeZoneInfo zone, int dayStart) =>
            TimeZoneInfo.ConvertTimeToUtc(DateTime.SpecifyKind(day.ToDateTime(new TimeOnly(dayStart, 0)), DateTimeKind.Unspecified), zone);

        private static bool TryDay(string? text, out DateOnly day) =>
            DateOnly.TryParseExact(text?.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out day);

        // No dates: today's business day. Only from: that one day.
        public static async Task<(RetailReportRange? Range, string? Problem)> RangeAsync(AppDbContext db, string? from, string? to)
        {
            var outlet = await db.Outlets.AsNoTracking()
                .Where(o => o.Id == db.CurrentOutletId && o.TenantId == db.CurrentTenantId)
                .Select(o => new { o.TimeZone, o.BusinessDayStartHour }).FirstOrDefaultAsync();
            var zone = BusinessClock.FindZone(outlet?.TimeZone);
            var dayStart = outlet?.BusinessDayStartHour ?? BusinessClock.DefaultDayStartHour;
            var first = DayOf(DateTime.UtcNow, zone, dayStart);
            if (!string.IsNullOrWhiteSpace(from) && !TryDay(from, out first)) return (null, DateMessage);
            var last = first;
            if (!string.IsNullOrWhiteSpace(to) && !TryDay(to, out last)) return (null, DateMessage);
            if (last < first) return (null, "The end date is before the start date.");
            if (last.DayNumber - first.DayNumber + 1 > MaxDays) return (null, $"Pick at most {MaxDays} days.");
            return (new RetailReportRange(first, last, StartOf(first, zone, dayStart), StartOf(last.AddDays(1), zone, dayStart), zone, dayStart), null);
        }

        private sealed class RetailTaxSum
        {
            public decimal Taxable;
            public decimal Tax;
        }

        private sealed class RetailProductSum
        {
            public string Name = string.Empty;
            public string Unit = RetailRules.Piece;
            public decimal Quantity;
            public decimal Amount;
        }

        private static RetailTaxRowDto TaxRow(string? hsn, decimal rate, decimal taxable, decimal tax)
        {
            var cgst = Money(tax / 2m);
            return new RetailTaxRowDto(hsn, rate, Money(taxable), cgst, Money(tax) - cgst, Money(tax), Money(taxable + tax));
        }

        public static async Task<RetailSalesReportDto> BuildAsync(AppDbContext db, RetailReportRange r)
        {
            var outlet = db.CurrentOutletId;
            var paid = db.RetailSales.AsNoTracking()
                .Where(s => s.OutletId == outlet && s.Status == RetailSale.Paid && s.PaidAt >= r.Start && s.PaidAt < r.End);
            var sales = await paid.Select(s => new { s.Id, s.PaidAt, s.Total, s.Discount, s.Saving, s.Cash, s.Change, s.Upi, s.Khata }).ToListAsync();
            var lines = await db.RetailSaleLines.AsNoTracking().Where(l => paid.Any(s => s.Id == l.RetailSaleId))
                .Select(l => new { l.RetailProductId, l.Name, l.Unit, l.Hsn, l.GstRate, l.Quantity, l.Taxable, l.Tax }).ToListAsync();

            var made = db.RetailReturns.AsNoTracking().Where(x => x.OutletId == outlet && x.CreatedAt >= r.Start && x.CreatedAt < r.End);
            var returns = await made.Select(x => new { x.Id, x.RetailSaleId, x.CreatedAt, x.Amount, x.Refund }).ToListAsync();
            var returnLines = await db.RetailReturnLines.AsNoTracking().Where(l => made.Any(x => x.Id == l.RetailReturnId))
                .Select(l => new { l.RetailReturnId, l.Position, l.RetailProductId, l.Name, l.Unit, l.Quantity, l.Amount }).ToListAsync();
            // The bill lines the goods came from, which may be from before the period.
            var returnSaleIds = returns.Select(x => x.RetailSaleId).Distinct().ToList();
            var soldLines = (await db.RetailSaleLines.AsNoTracking().Where(l => returnSaleIds.Contains(l.RetailSaleId))
                    .Select(l => new { l.RetailSaleId, l.Position, l.Hsn, l.GstRate, l.Taxable, l.Tax }).ToListAsync())
                .ToDictionary(l => (l.RetailSaleId, l.Position));
            var saleOfReturn = returns.ToDictionary(x => x.Id, x => x.RetailSaleId);

            var payments = await db.RetailKhataEntries.AsNoTracking()
                .Where(e => e.OutletId == outlet && e.Kind == RetailKhataEntry.Payment && e.CreatedAt >= r.Start && e.CreatedAt < r.End)
                .Select(e => new { e.Amount, e.Mode }).ToListAsync();

            var taxes = new Dictionary<(string Hsn, decimal Rate), RetailTaxSum>();
            RetailTaxSum TaxOf(string? hsn, decimal rate)
            {
                var key = (hsn ?? string.Empty, rate);
                if (!taxes.TryGetValue(key, out var sum)) taxes[key] = sum = new RetailTaxSum();
                return sum;
            }
            var products = new Dictionary<int, RetailProductSum>();
            RetailProductSum ProductOf(int id, string name, string unit)
            {
                if (!products.TryGetValue(id, out var sum)) products[id] = sum = new RetailProductSum { Name = name, Unit = unit };
                return sum;
            }

            foreach (var l in lines)
            {
                var t = TaxOf(l.Hsn, l.GstRate);
                t.Taxable += l.Taxable;
                t.Tax += l.Tax;
                var p = ProductOf(l.RetailProductId, l.Name, l.Unit);
                p.Quantity += l.Quantity;
                p.Amount += l.Taxable + l.Tax;
            }
            foreach (var l in returnLines)
            {
                if (soldLines.TryGetValue((saleOfReturn[l.RetailReturnId], l.Position), out var sold))
                {
                    var linePaid = sold.Taxable + sold.Tax;
                    var backTax = linePaid > 0 ? Money(l.Amount * sold.Tax / linePaid) : 0m;
                    var t = TaxOf(sold.Hsn, sold.GstRate);
                    t.Taxable -= l.Amount - backTax;
                    t.Tax -= backTax;
                }
                var p = ProductOf(l.RetailProductId, l.Name, l.Unit);
                p.Quantity -= l.Quantity;
                p.Amount -= l.Amount;
            }

            var byHsn = taxes.OrderBy(x => x.Key.Hsn, StringComparer.Ordinal).ThenBy(x => x.Key.Rate)
                .Select(x => TaxRow(x.Key.Hsn.Length == 0 ? null : x.Key.Hsn, x.Key.Rate, x.Value.Taxable, x.Value.Tax)).ToList();
            var byRate = taxes.GroupBy(x => x.Key.Rate).OrderBy(g => g.Key)
                .Select(g => TaxRow(null, g.Key, g.Sum(x => x.Value.Taxable), g.Sum(x => x.Value.Tax))).ToList();

            var days = new List<RetailDayRowDto>();
            for (var day = r.From; day <= r.To; day = day.AddDays(1))
            {
                var onDay = sales.Where(s => DayOf(s.PaidAt!.Value, r.Zone, r.DayStart) == day).ToList();
                var back = returns.Where(x => DayOf(x.CreatedAt, r.Zone, r.DayStart) == day).Sum(x => x.Amount);
                days.Add(new RetailDayRowDto(day, onDay.Count, onDay.Sum(s => s.Total), back));
            }

            var top = products.Where(x => x.Value.Amount > 0)
                .OrderByDescending(x => x.Value.Amount).ThenBy(x => x.Value.Name, StringComparer.Ordinal).Take(TopCount)
                .Select(x => new RetailTopProductDto(x.Key, x.Value.Name, x.Value.Unit, x.Value.Quantity, Money(x.Value.Amount))).ToList();

            decimal Back(string refund) => returns.Where(x => x.Refund == refund).Sum(x => x.Amount);
            decimal PaidBy(string mode) => payments.Where(e => e.Mode == mode).Sum(e => e.Amount);
            var total = sales.Sum(s => s.Total);
            var cashKept = sales.Sum(s => s.Cash - s.Change);
            var upi = sales.Sum(s => s.Upi);
            var returned = returns.Sum(x => x.Amount);
            var returnCash = Back(RetailReturn.Cash);
            var returnUpi = Back(RetailReturn.Upi);
            var paidCash = PaidBy(RetailReturn.Cash);
            var paidUpi = PaidBy(RetailReturn.Upi);

            return new RetailSalesReportDto(r.From, r.To, sales.Count, total, sales.Sum(s => s.Discount), sales.Sum(s => s.Saving),
                cashKept, upi, sales.Sum(s => s.Khata), returns.Count, returned, returnCash, returnUpi, Back(RetailReturn.Khata),
                paidCash, paidUpi, total - returned, cashKept - returnCash + paidCash, upi - returnUpi + paidUpi,
                byRate, byHsn, days, top);
        }

        private static string Csv(decimal value) => value.ToString("0.00", CultureInfo.InvariantCulture);

        // For the accountant: the HSN summary of the period (GSTR-1 table 12), returns taken off.
        public static string GstCsv(RetailSalesReportDto report)
        {
            var csv = new StringBuilder("HSN,GST rate,Taxable value,CGST,SGST,Total tax,Total\n");
            foreach (var row in report.ByHsn)
                csv.Append($"{row.Hsn ?? "No HSN"},{Csv(row.Rate)},{Csv(row.Taxable)},{Csv(row.Cgst)},{Csv(row.Sgst)},{Csv(row.Tax)},{Csv(row.Total)}\n");
            csv.Append($"Total,,{Csv(report.ByHsn.Sum(x => x.Taxable))},{Csv(report.ByHsn.Sum(x => x.Cgst))},{Csv(report.ByHsn.Sum(x => x.Sgst))},")
                .Append($"{Csv(report.ByHsn.Sum(x => x.Tax))},{Csv(report.ByHsn.Sum(x => x.Total))}\n");
            return csv.ToString();
        }

        public static async Task<RetailStockValueDto> StockValueAsync(AppDbContext db)
        {
            var products = await db.RetailProducts.AsNoTracking().Where(p => p.IsActive)
                .Select(p => new { p.Id, p.CostPrice, p.SellingPrice, p.Mrp }).ToListAsync();
            var onHand = await RetailStock.OnHandAsync(db);
            int count = 0, noCost = 0;
            decimal cost = 0m, selling = 0m, mrp = 0m;
            foreach (var p in products)
            {
                var quantity = onHand.GetValueOrDefault(p.Id);
                if (quantity <= 0) continue;
                count++;
                selling += quantity * p.SellingPrice;
                mrp += quantity * p.Mrp;
                if (p.CostPrice is { } c) cost += quantity * c;
                else noCost++;
            }
            return new RetailStockValueDto(count, noCost, Money(cost), Money(selling), Money(mrp));
        }

        public static IEndpointRouteBuilder MapRetailReportEndpoints(this IEndpointRouteBuilder app)
        {
            var group = app.MapGroup("/api/retail/reports").WithTags("Retail").RequireCapability(Capabilities.Retail)
                .RequireAuthorization(p => p.RequireRole(Keepers));

            group.MapGet("/sales", async (string? from, string? to, AppDbContext db) =>
            {
                var (range, problem) = await RangeAsync(db, from, to);
                if (range == null) return Problem(problem!);
                return Results.Ok(await BuildAsync(db, range));
            }).WithName("GetRetailSalesReport").WithSummary("Grocery sales, returns, money in, GST and top products for a range of business days");

            group.MapGet("/gst.csv", async (string? from, string? to, AppDbContext db) =>
            {
                var (range, problem) = await RangeAsync(db, from, to);
                if (range == null) return Problem(problem!);
                var csv = GstCsv(await BuildAsync(db, range));
                return Results.File(Encoding.UTF8.GetBytes(csv), "text/csv", $"grocery-gst-{range.From:yyyy-MM-dd}-to-{range.To:yyyy-MM-dd}.csv");
            }).WithName("GetRetailGstCsv").WithSummary("HSN-wise GST of a range of business days as CSV, returns taken off");

            group.MapGet("/stock-value", async (AppDbContext db) => Results.Ok(await StockValueAsync(db)))
                .WithName("GetRetailStockValue").WithSummary("What the stock on hand is worth at cost, selling price and MRP");
            return app;
        }
    }
}
