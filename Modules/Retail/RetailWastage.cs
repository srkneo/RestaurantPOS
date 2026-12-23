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
    public record RetailWastageReasonDto(string Reason, int Count, decimal Value);

    public record RetailWastageProductDto(int ProductId, string Name, string Unit, decimal Quantity, decimal Value);

    public record RetailWastageRowDto(int Id, DateTime CreatedAt, int ProductId, string Name, string Unit, decimal Quantity, string Reason,
        string? Note, decimal Value, string? By);

    public record RetailWastageDto(DateOnly From, DateOnly To, int Count, decimal Value, List<RetailWastageReasonDto> ByReason,
        List<RetailWastageProductDto> TopProducts, List<RetailWastageRowDto> Rows);

    // P7-03a (Mahesh, 15 Dec 2026): wastage, the goods written off from a grocery outlet's stock (damage moves of
    // RetailStock with a reason), by business day like the other grocery reports. Value is the cost of the day the goods
    // were written off; older write-offs without it use today's cost price. Owners and managers only.
    public static class RetailWastage
    {
        public const string Expired = "expired";
        public const string Damaged = "damaged";
        public const string Lost = "lost";
        public const string OwnUse = "own";
        public const string Other = "other";
        public static readonly string[] Reasons = { Expired, Damaged, Lost, OwnUse, Other };
        public const string PickReason = "Pick a reason: expired, damaged, lost, own use or other.";
        public const int RowsShown = 500;
        public const int TopShown = 10;
        private static readonly string[] Keepers = { "admin", "manager" };

        private static IResult Problem(string message) => Results.BadRequest(new { message });

        private static string Field(string? value)
        {
            var text = value ?? string.Empty;
            return text.IndexOfAny(new[] { ',', '"', '\n', '\r' }) >= 0 ? "\"" + text.Replace("\"", "\"\"") + "\"" : text;
        }

        private static string Money(decimal value) => value.ToString("0.00", CultureInfo.InvariantCulture);

        public static string Label(string reason) => reason switch
        {
            Expired => "Expired",
            Damaged => "Damaged",
            Lost => "Lost or stolen",
            OwnUse => "Own use",
            _ => "Other",
        };

        public static async Task<(RetailWastageDto? Report, string? Problem)> BuildAsync(AppDbContext db, string? from, string? to, string? reason)
        {
            var (range, problem) = await RetailReports.RangeAsync(db, from, to);
            if (range == null) return (null, problem);
            var wanted = string.IsNullOrWhiteSpace(reason) ? null : reason.Trim().ToLowerInvariant();
            if (wanted != null && !Reasons.Contains(wanted)) return (null, PickReason);
            var outlet = db.CurrentOutletId;
            var moves = await db.RetailStockMoves.AsNoTracking()
                .Where(m => m.OutletId == outlet && m.Kind == RetailStockMove.Damage && m.CreatedAt >= range.Start && m.CreatedAt < range.End)
                .OrderByDescending(m => m.Id).ToListAsync();
            if (wanted != null) moves = moves.Where(m => (m.Reason ?? Other) == wanted).ToList();
            var ids = moves.Select(m => m.RetailProductId).Distinct().ToList();
            var products = await db.RetailProducts.AsNoTracking().Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id);
            var people = moves.Where(m => !string.IsNullOrEmpty(m.CreatedBy)).Select(m => m.CreatedBy!).Distinct().ToList();
            var names = (await db.Users.IgnoreQueryFilters().AsNoTracking().Where(u => people.Contains(u.Id))
                    .Select(u => new { u.Id, u.DisplayName, u.Email }).ToListAsync())
                .ToDictionary(u => u.Id, u => string.IsNullOrWhiteSpace(u.DisplayName) ? u.Email : u.DisplayName!.Trim());

            var rows = moves.Select(m =>
            {
                var p = products.GetValueOrDefault(m.RetailProductId);
                var quantity = -m.Quantity;
                var value = m.CostValue ?? (p?.CostPrice is { } cost ? decimal.Round(cost * quantity, 2) : 0m);
                return new RetailWastageRowDto(m.Id, m.CreatedAt, m.RetailProductId, p?.Name ?? string.Empty, p?.Unit ?? RetailRules.Piece, quantity,
                    m.Reason ?? Other, m.Note, value, m.CreatedBy == null ? null : names.GetValueOrDefault(m.CreatedBy));
            }).ToList();
            var byReason = Reasons.Select(r => new RetailWastageReasonDto(r, rows.Count(x => x.Reason == r), rows.Where(x => x.Reason == r).Sum(x => x.Value)))
                .Where(r => r.Count > 0).ToList();
            var top = rows.GroupBy(r => r.ProductId)
                .Select(g => new RetailWastageProductDto(g.Key, g.First().Name, g.First().Unit, g.Sum(x => x.Quantity), g.Sum(x => x.Value)))
                .OrderByDescending(x => x.Value).ThenBy(x => x.Name).Take(TopShown).ToList();
            return (new RetailWastageDto(range.From, range.To, rows.Count, rows.Sum(r => r.Value), byReason, top, rows.Take(RowsShown).ToList()), null);
        }

        public static string Csv(RetailWastageDto report, TimeZoneInfo? zone = null)
        {
            var csv = new StringBuilder("Date,Product,Quantity,Unit,Reason,Note,Value at cost,By\n");
            foreach (var r in report.Rows.OrderBy(r => r.Id))
            {
                var when = zone == null ? r.CreatedAt : TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(r.CreatedAt, DateTimeKind.Utc), zone);
                csv.Append(when.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture)).Append(',')
                    .Append(Field(r.Name)).Append(',')
                    .Append(r.Quantity.ToString("0.###", CultureInfo.InvariantCulture)).Append(',')
                    .Append(r.Unit).Append(',')
                    .Append(Label(r.Reason)).Append(',')
                    .Append(Field(r.Note)).Append(',')
                    .Append(Money(r.Value)).Append(',')
                    .Append(Field(r.By)).Append('\n');
            }
            csv.Append($"Total,,,,,,{Money(report.Value)},\n");
            return csv.ToString();
        }

        public static IEndpointRouteBuilder MapRetailWastageEndpoints(this IEndpointRouteBuilder app)
        {
            var group = app.MapGroup("/api/retail/wastage").WithTags("Retail").RequireCapability(Capabilities.Retail)
                .RequireAuthorization(p => p.RequireRole(Keepers));

            // from and to are business days (yyyy-MM-dd); no dates means today. reason keeps one reason.
            group.MapGet("", async (string? from, string? to, string? reason, AppDbContext db) =>
            {
                var (report, problem) = await BuildAsync(db, from, to, reason);
                return report == null ? Problem(problem!) : Results.Ok(report);
            }).WithName("GetRetailWastage").WithSummary("Goods written off by reason and product, with their value at cost");

            group.MapGet("/csv", async (string? from, string? to, string? reason, AppDbContext db) =>
            {
                var (report, problem) = await BuildAsync(db, from, to, reason);
                if (report == null) return Problem(problem!);
                var (range, _) = await RetailReports.RangeAsync(db, from, to);
                var csv = Csv(report, range?.Zone);
                return Results.File(Encoding.UTF8.GetBytes(csv), "text/csv", $"grocery-wastage-{report.From:yyyy-MM-dd}-to-{report.To:yyyy-MM-dd}.csv");
            }).WithName("GetRetailWastageCsv").WithSummary("The wastage list as CSV for Excel");

            return app;
        }
    }
}
