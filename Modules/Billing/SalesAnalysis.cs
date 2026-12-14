using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Billing
{
    public record AnalysisTotalsDto(decimal Sales, int Bills, decimal AverageBill, int ItemsSold, decimal GrossSales, decimal CreditTotal);
    public record AnalysisChangePercentDto(decimal? Sales, decimal? Bills);
    public record AnalysisSeriesPointDto(string Label, DateOnly Start, decimal Sales, int Bills);
    public record AnalysisTopItemDto(string Name, int Quantity, decimal Amount, int WeekdayQuantity, int WeekendQuantity);
    public record AnalysisShareSliceDto(string Name, decimal Amount, decimal Share);
    public record AnalysisPeriodSplitDto(int Days, decimal Sales, int Bills, decimal AveragePerDay);
    public record AnalysisWeekdayWeekendDto(AnalysisPeriodSplitDto Weekday, AnalysisPeriodSplitDto Weekend);
    public record AnalysisDayOfWeekDto(string Day, decimal AverageSales, decimal AverageBills);
    public record AnalysisHourDto(int Hour, int Bills, decimal Sales);
    public record AnalysisMoverDto(string Name, int Quantity, int PreviousQuantity, int Change);
    public record AnalysisMoversDto(IReadOnlyList<AnalysisMoverDto> Rising, IReadOnlyList<AnalysisMoverDto> Falling);

    public record SalesAnalysisDto(
        DateOnly From,
        DateOnly To,
        string GroupBy,
        AnalysisTotalsDto Totals,
        AnalysisTotalsDto Previous,
        AnalysisChangePercentDto ChangePercent,
        IReadOnlyList<AnalysisSeriesPointDto> Series,
        IReadOnlyList<AnalysisTopItemDto> TopItems,
        IReadOnlyList<AnalysisShareSliceDto> Categories,
        IReadOnlyList<AnalysisShareSliceDto> Payments,
        AnalysisWeekdayWeekendDto WeekdayWeekend,
        IReadOnlyList<AnalysisDayOfWeekDto> DayOfWeek,
        IReadOnlyList<AnalysisHourDto> Hours,
        AnalysisMoversDto Movers,
        IReadOnlyList<AnalysisShareSliceDto> AllCategories);

    // Owner/manager sales analysis backed by DB GroupBy queries across up to two years (731 days).
    public static class SalesAnalysis
    {
        public const int MaxDays = 731;
        private static readonly string[] Managers = { "manager", "admin" };

        private static readonly DayOfWeek[] OrderedDays =
        {
            DayOfWeek.Monday,
            DayOfWeek.Tuesday,
            DayOfWeek.Wednesday,
            DayOfWeek.Thursday,
            DayOfWeek.Friday,
            DayOfWeek.Saturday,
            DayOfWeek.Sunday,
        };

        public static WebApplication MapAnalysisEndpoints(this WebApplication app)
        {
            app.MapGet("/api/reports/analysis", async (string? from, string? to, string? groupBy, AppDbContext db, BillService bills) =>
            {
                var parsed = await ParseParams(from, to, groupBy, bills);
                if (parsed.Error != null) return Results.BadRequest(new { message = parsed.Error });
                return Results.Ok(await Build(db, parsed.From, parsed.To, parsed.GroupBy));
            })
                .RequireAuthorization(p => p.RequireRole(Managers))
                .WithTags("Reports")
                .WithName("GetSalesAnalysis")
                .WithSummary("Sales analysis with trend series, weekday/weekend split, hours, categories, payments and movers");

            return app;
        }

        private static async Task<(DateOnly From, DateOnly To, string GroupBy, string? Error)> ParseParams(
            string? from, string? to, string? groupBy, BillService bills)
        {
            var today = await bills.Today();
            DateOnly start = today, end = today;
            var hasFrom = !string.IsNullOrWhiteSpace(from);
            var hasTo = !string.IsNullOrWhiteSpace(to);
            if (hasFrom && !DateOnly.TryParseExact(from, "yyyy-MM-dd", out start))
                return (today, today, "day", "Use from=YYYY-MM-DD.");
            if (hasTo && !DateOnly.TryParseExact(to, "yyyy-MM-dd", out end))
                return (today, today, "day", "Use to=YYYY-MM-DD.");
            if (hasFrom && !hasTo) end = start;
            if (hasTo && !hasFrom) start = end;
            if (end < start) return (today, today, "day", "The end date is before the start date.");

            var totalDays = end.DayNumber - start.DayNumber + 1;
            if (totalDays > MaxDays) return (today, today, "day", "Choose up to two years.");

            string resolvedGroup;
            if (string.IsNullOrWhiteSpace(groupBy))
            {
                resolvedGroup = totalDays <= 62 ? "day" : totalDays <= 182 ? "week" : "month";
            }
            else
            {
                resolvedGroup = groupBy.Trim().ToLowerInvariant();
                if (resolvedGroup is not ("day" or "week" or "month" or "year"))
                    return (today, today, "day", "Choose day, week, month or year.");
            }

            return (start, end, resolvedGroup, null);
        }

        public static async Task<SalesAnalysisDto> Build(AppDbContext db, DateOnly startDate, DateOnly endDate, string groupBy)
        {
            var from = startDate;
            var to = endDate;
            var outletId = db.CurrentOutletId;
            var outlet = await db.Outlets.AsNoTracking().FirstOrDefaultAsync(o => o.Id == outletId);
            var zone = BusinessClock.FindZone(outlet?.TimeZone);

            var spanDays = to.DayNumber - from.DayNumber + 1;
            var prevTo = from.AddDays(-1);
            var prevFrom = from.AddDays(-spanDays);

            // 1. Daily totals for current and previous period (DB GroupBy).
            var dayRows = await db.Bills.AsNoTracking()
                .Where(b => b.OutletId == outletId && b.BusinessDate >= prevFrom && b.BusinessDate <= to && b.Status != BillStatus.Void)
                .GroupBy(b => b.BusinessDate)
                .Select(g => new { Date = g.Key, Bills = g.Count(), Sales = g.Sum(b => b.Total) })
                .ToListAsync();

            var creditRows = await db.CreditNotes.AsNoTracking()
                .Where(c => c.OutletId == outletId && c.BusinessDate >= prevFrom && c.BusinessDate <= to)
                .GroupBy(c => c.BusinessDate)
                .Select(g => new { Date = g.Key, Total = g.Sum(c => c.Total) })
                .ToListAsync();

            var creditByDate = creditRows.ToDictionary(x => x.Date, x => x.Total);
            var billsByDate = dayRows.ToDictionary(x => x.Date, x => (x.Bills, x.Sales));

            // 2. Item sales by (ItemName, BusinessDate) across current + previous period (DB GroupBy).
            var itemDateRows = await (
                from l in db.BillLines.AsNoTracking()
                join b in db.Bills.AsNoTracking() on l.BillId equals b.Id
                where b.OutletId == outletId && b.BusinessDate >= prevFrom && b.BusinessDate <= endDate && b.Status != BillStatus.Void && l.ChargeKind == null
                group l by new { l.ItemName, b.BusinessDate } into g
                select new ItemDateRow(
                    g.Key.ItemName,
                    g.Key.BusinessDate,
                    g.Sum(x => x.Quantity),
                    g.Sum(x => x.Amount))
            ).ToListAsync();

            // 3. Categories for current period (DB GroupBy via SalesReports helper to reuse existing module access).
            var categoryRows = await SalesReports.LoadCategoryTotalsAsync(db, outletId, startDate, endDate);

            // 4. Payments for current period (DB GroupBy).
            var paymentRows = await (
                from p in db.BillPayments.AsNoTracking()
                join b in db.Bills.AsNoTracking() on p.BillId equals b.Id
                where b.OutletId == outletId && b.BusinessDate >= startDate && b.BusinessDate <= endDate && b.Status != BillStatus.Void
                group p by p.Method into g
                select new { Method = g.Key, Amount = g.Sum(x => x.Amount) }
            ).ToListAsync();

            // 5. Hourly breakdown aggregated in 15-min UTC buckets in DB so any timezone offset (:00/:15/:30/:45) + DST converts accurately.
            var hourBuckets = await db.Bills.AsNoTracking()
                .Where(b => b.OutletId == outletId && b.BusinessDate >= from && b.BusinessDate <= to && b.Status != BillStatus.Void)
                .GroupBy(b => new
                {
                    b.IssuedAt.Year,
                    b.IssuedAt.Month,
                    b.IssuedAt.Day,
                    b.IssuedAt.Hour,
                    Quarter = b.IssuedAt.Minute / 15,
                })
                .Select(g => new
                {
                    g.Key.Year,
                    g.Key.Month,
                    g.Key.Day,
                    g.Key.Hour,
                    g.Key.Quarter,
                    Bills = g.Count(),
                    Sales = g.Sum(b => b.Total),
                })
                .ToListAsync();

            var curItemsSold = itemDateRows.Where(x => x.BusinessDate >= from).Sum(x => x.Quantity);
            var prevItemsSold = itemDateRows.Where(x => x.BusinessDate < from).Sum(x => x.Quantity);

            var totals = BuildTotals(from, to, billsByDate, creditByDate, curItemsSold);
            var previous = BuildTotals(prevFrom, prevTo, billsByDate, creditByDate, prevItemsSold);
            var changePercent = new AnalysisChangePercentDto(
                previous.Sales == 0m ? null : Math.Round((totals.Sales - previous.Sales) * 100m / previous.Sales, 1, MidpointRounding.AwayFromZero),
                previous.Bills == 0 ? null : Math.Round((decimal)(totals.Bills - previous.Bills) * 100m / previous.Bills, 1, MidpointRounding.AwayFromZero));

            var series = BuildSeries(from, to, groupBy, billsByDate, creditByDate);
            var (weekdayWeekend, dayOfWeek) = BuildWeekdayStats(from, to, billsByDate, creditByDate);

            var topItems = BuildTopItems(itemDateRows.Where(x => x.BusinessDate >= from));
            var movers = BuildMovers(itemDateRows, from);

            var catNormalized = categoryRows
                .GroupBy(x => string.IsNullOrWhiteSpace(x.Category) ? "Other" : x.Category.Trim())
                .Select(g => (Name: g.Key, Amount: BillCalculator.Paise(g.Sum(x => x.Amount))))
                .Where(x => x.Amount > 0m)
                .ToList();
            var categories = BuildSlices(catNormalized);
            var allCategories = BuildAllSlices(catNormalized);

            var payNormalized = paymentRows
                .Where(x => x.Amount > 0m)
                .Select(x => (Name: x.Method.ToString(), Amount: BillCalculator.Paise(x.Amount)))
                .ToList();
            var payments = BuildSlices(payNormalized);

            var hourTotals = new (int Bills, decimal Sales)[24];
            foreach (var hb in hourBuckets)
            {
                var utc = new DateTime(hb.Year, hb.Month, hb.Day, hb.Hour, hb.Quarter * 15, 0, DateTimeKind.Utc);
                var localHour = TimeZoneInfo.ConvertTimeFromUtc(utc, zone).Hour;
                hourTotals[localHour].Bills += hb.Bills;
                hourTotals[localHour].Sales += hb.Sales;
            }
            var hours = Enumerable.Range(0, 24)
                .Select(h => new AnalysisHourDto(h, hourTotals[h].Bills, hourTotals[h].Sales))
                .ToList();

            return new SalesAnalysisDto(
                from,
                to,
                groupBy,
                totals,
                previous,
                changePercent,
                series,
                topItems,
                categories,
                payments,
                weekdayWeekend,
                dayOfWeek,
                hours,
                movers,
                allCategories);
        }

        private static AnalysisTotalsDto BuildTotals(
            DateOnly start,
            DateOnly end,
            Dictionary<DateOnly, (int Bills, decimal Sales)> billsByDate,
            Dictionary<DateOnly, decimal> creditByDate,
            int itemsSold)
        {
            var bills = billsByDate.Where(kv => kv.Key >= start && kv.Key <= end).Sum(kv => kv.Value.Bills);
            var gross = billsByDate.Where(kv => kv.Key >= start && kv.Key <= end).Sum(kv => kv.Value.Sales);
            var credit = creditByDate.Where(kv => kv.Key >= start && kv.Key <= end).Sum(kv => kv.Value);
            var net = gross - credit;
            var avg = bills == 0 ? 0m : BillCalculator.Paise(net / bills);
            return new AnalysisTotalsDto(net, bills, avg, itemsSold, gross, credit);
        }

        private static IReadOnlyList<AnalysisSeriesPointDto> BuildSeries(
            DateOnly from,
            DateOnly to,
            string groupBy,
            Dictionary<DateOnly, (int Bills, decimal Sales)> billsByDate,
            Dictionary<DateOnly, decimal> creditByDate)
        {
            static DateOnly BucketStart(DateOnly d, string g) => g switch
            {
                "week" => d.AddDays(-(((int)d.DayOfWeek + 6) % 7)),
                "month" => new DateOnly(d.Year, d.Month, 1),
                "year" => new DateOnly(d.Year, 1, 1),
                _ => d,
            };

            static DateOnly NextBucket(DateOnly s, string g) => g switch
            {
                "week" => s.AddDays(7),
                "month" => s.AddMonths(1),
                "year" => s.AddYears(1),
                _ => s.AddDays(1),
            };

            static string LabelFor(DateOnly s, string g) => g switch
            {
                "month" => s.ToString("MMM yyyy", CultureInfo.InvariantCulture),
                "year" => s.ToString("yyyy", CultureInfo.InvariantCulture),
                _ => s.ToString("dd MMM", CultureInfo.InvariantCulture),
            };

            var accum = new Dictionary<DateOnly, (decimal Sales, int Bills)>();
            for (var d = from; d <= to; d = d.AddDays(1))
            {
                var key = BucketStart(d, groupBy);
                billsByDate.TryGetValue(d, out var dayVal);
                creditByDate.TryGetValue(d, out var dayCredit);
                accum.TryGetValue(key, out var cur);
                accum[key] = (cur.Sales + dayVal.Sales - dayCredit, cur.Bills + dayVal.Bills);
            }

            var result = new List<AnalysisSeriesPointDto>();
            var endBucket = BucketStart(to, groupBy);
            for (var b = BucketStart(from, groupBy); b <= endBucket; b = NextBucket(b, groupBy))
            {
                accum.TryGetValue(b, out var val);
                result.Add(new AnalysisSeriesPointDto(LabelFor(b, groupBy), b, val.Sales, val.Bills));
            }
            return result;
        }

        private static (AnalysisWeekdayWeekendDto Split, IReadOnlyList<AnalysisDayOfWeekDto> DayOfWeek) BuildWeekdayStats(
            DateOnly from,
            DateOnly to,
            Dictionary<DateOnly, (int Bills, decimal Sales)> billsByDate,
            Dictionary<DateOnly, decimal> creditByDate)
        {
            var calCounts = new Dictionary<DayOfWeek, int>();
            var dowSales = new Dictionary<DayOfWeek, decimal>();
            var dowBills = new Dictionary<DayOfWeek, int>();
            foreach (var d in OrderedDays)
            {
                calCounts[d] = 0;
                dowSales[d] = 0m;
                dowBills[d] = 0;
            }

            int wkDays = 0, wkBills = 0, weDays = 0, weBills = 0;
            decimal wkSales = 0m, weSales = 0m;

            for (var date = from; date <= to; date = date.AddDays(1))
            {
                var dow = date.DayOfWeek;
                billsByDate.TryGetValue(date, out var dayVal);
                creditByDate.TryGetValue(date, out var dayCredit);
                var net = dayVal.Sales - dayCredit;

                calCounts[dow]++;
                dowSales[dow] += net;
                dowBills[dow] += dayVal.Bills;

                if (dow is DayOfWeek.Saturday or DayOfWeek.Sunday)
                {
                    weDays++;
                    weBills += dayVal.Bills;
                    weSales += net;
                }
                else
                {
                    wkDays++;
                    wkBills += dayVal.Bills;
                    wkSales += net;
                }
            }

            var split = new AnalysisWeekdayWeekendDto(
                new AnalysisPeriodSplitDto(wkDays, wkSales, wkBills, wkDays == 0 ? 0m : BillCalculator.Paise(wkSales / wkDays)),
                new AnalysisPeriodSplitDto(weDays, weSales, weBills, weDays == 0 ? 0m : BillCalculator.Paise(weSales / weDays)));

            var dayList = OrderedDays.Select(d =>
            {
                var count = calCounts[d];
                var avgSales = count == 0 ? 0m : BillCalculator.Paise(dowSales[d] / count);
                var avgBills = count == 0 ? 0m : Math.Round((decimal)dowBills[d] / count, 1, MidpointRounding.AwayFromZero);
                return new AnalysisDayOfWeekDto(d.ToString(), avgSales, avgBills);
            }).ToList();

            return (split, dayList);
        }

        private sealed record ItemDateRow(string ItemName, DateOnly BusinessDate, int Quantity, decimal Amount);

        private static IReadOnlyList<AnalysisTopItemDto> BuildTopItems(
            IEnumerable<ItemDateRow> currentItemRows)
        {
            var byItem = new Dictionary<string, (int Qty, decimal Amt, int WkQty, int WeQty)>();
            foreach (var row in currentItemRows)
            {
                var isWeekend = row.BusinessDate.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday;

                byItem.TryGetValue(row.ItemName, out var cur);
                byItem[row.ItemName] = (
                    cur.Qty + row.Quantity,
                    cur.Amt + row.Amount,
                    cur.WkQty + (isWeekend ? 0 : row.Quantity),
                    cur.WeQty + (isWeekend ? row.Quantity : 0));
            }

            // ANA2 (Mahesh, 10 Dec 2026): every item sold is returned, largest amount first; nothing is lumped into an
            // Other row here. The page groups the small items for the chart only and lists them on click.
            return byItem
                .Select(kv => new AnalysisTopItemDto(kv.Key, kv.Value.Qty, kv.Value.Amt, kv.Value.WkQty, kv.Value.WeQty))
                .OrderByDescending(x => x.Amount)
                .ThenByDescending(x => x.Quantity)
                .ThenBy(x => x.Name, StringComparer.Ordinal)
                .ToList();
        }

        private static AnalysisMoversDto BuildMovers(IEnumerable<ItemDateRow> allRows, DateOnly from)
        {
            var cur = new Dictionary<string, int>();
            var prev = new Dictionary<string, int>();
            foreach (var row in allRows)
            {
                var target = row.BusinessDate >= from ? cur : prev;
                target.TryGetValue(row.ItemName, out var existing);
                target[row.ItemName] = existing + row.Quantity;
            }

            var allNames = cur.Keys.Union(prev.Keys);
            var diffs = new List<AnalysisMoverDto>();
            foreach (var name in allNames)
            {
                cur.TryGetValue(name, out var q);
                prev.TryGetValue(name, out var pq);
                if (q < 5 && pq < 5) continue;
                var change = q - pq;
                if (change != 0)
                    diffs.Add(new AnalysisMoverDto(name, q, pq, change));
            }

            var rising = diffs
                .Where(d => d.Change > 0)
                .OrderByDescending(d => d.Change)
                .ThenByDescending(d => d.Quantity)
                .ThenBy(d => d.Name)
                .Take(5)
                .ToList();

            var falling = diffs
                .Where(d => d.Change < 0)
                .OrderBy(d => d.Change)
                .ThenByDescending(d => d.PreviousQuantity)
                .ThenBy(d => d.Name)
                .Take(5)
                .ToList();

            return new AnalysisMoversDto(rising, falling);
        }

        // ANA2: every category with its own share (no Other group), largest first; the page uses it for Show as table.
        private static IReadOnlyList<AnalysisShareSliceDto> BuildAllSlices(List<(string Name, decimal Amount)> rows)
        {
            var total = rows.Sum(r => r.Amount);
            if (total <= 0m) return Array.Empty<AnalysisShareSliceDto>();
            return rows
                .OrderByDescending(r => r.Amount)
                .ThenBy(r => r.Name, StringComparer.Ordinal)
                .Select(r => new AnalysisShareSliceDto(r.Name, r.Amount, Math.Round(r.Amount * 100m / total, 1, MidpointRounding.AwayFromZero)))
                .ToList();
        }

        private static IReadOnlyList<AnalysisShareSliceDto> BuildSlices(List<(string Name, decimal Amount)> rows)
        {
            var total = rows.Sum(r => r.Amount);
            if (total <= 0m) return Array.Empty<AnalysisShareSliceDto>();

            var named = rows.Where(r => !string.Equals(r.Name, "Other", StringComparison.OrdinalIgnoreCase))
                .OrderByDescending(r => r.Amount)
                .ThenBy(r => r.Name)
                .ToList();

            var top = named.Take(6).ToList();
            var otherAmount = named.Skip(6).Sum(r => r.Amount)
                + rows.Where(r => string.Equals(r.Name, "Other", StringComparison.OrdinalIgnoreCase)).Sum(r => r.Amount);

            var combined = top.Select(r => (r.Name, r.Amount)).ToList();
            if (otherAmount > 0m) combined.Add(("Other", otherAmount));

            var rawShares = combined.Select(r => Math.Round(r.Amount * 100m / total, 1, MidpointRounding.AwayFromZero)).ToList();
            var shareSum = rawShares.Sum();
            if (combined.Count > 0 && shareSum != 100.0m && Math.Abs(100.0m - shareSum) <= 0.5m)
            {
                var maxIdx = 0;
                for (var i = 1; i < combined.Count; i++)
                {
                    if (combined[i].Amount > combined[maxIdx].Amount) maxIdx = i;
                }
                rawShares[maxIdx] += 100.0m - shareSum;
            }

            return combined.Select((r, idx) => new AnalysisShareSliceDto(r.Name, r.Amount, rawShares[idx])).ToList();
        }
    }
}
