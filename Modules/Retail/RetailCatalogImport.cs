using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;

namespace POSSystem.Retail
{
    // P6-06c (Mahesh, 15 Dec 2026): the platform owner fills the shared catalog in bulk, for example from Open Food Facts
    // (scripts/catalog/off-india.mjs makes the file). Rows are matched by barcode: a new barcode is added, an earlier
    // Open Food Facts row is refreshed, and a row approved from a shop or typed by the platform owner is never changed.
    // Every row is checked; bad rows are skipped and listed. Open Food Facts data is under the ODbL licence.
    public record RetailCatalogImportItem(string? Barcode, string? Name, string? LocalName, string? Brand, string? PackSize,
        string? Unit, string? Category, string? Hsn, decimal? GstRate, decimal? Mrp);
    public record RetailCatalogImportRequest(string? Source, List<RetailCatalogImportItem>? Items);
    public record RetailCatalogImportResult(int Added, int Updated, int Kept, int Rejected, List<string> Problems);

    public static class RetailCatalogImport
    {
        public const int MaxItems = 1000;
        public const int MaxProblems = 20;

        private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

        // The request as a whole; null when it can go on.
        public static string? Check(RetailCatalogImportRequest? req)
        {
            if (req == null || req.Items == null || req.Items.Count == 0) return "Send at least one product.";
            if (req.Items.Count > MaxItems) return $"Send at most {MaxItems} products at a time.";
            if (Clean(req.Source)?.ToLowerInvariant() != RetailCatalogRules.FromOpenFoodFacts)
                return "Only Open Food Facts imports are supported (source \"off\").";
            return null;
        }

        // One row: the cleaned item, or why it is skipped. Row numbers start at 1.
        public static (RetailCatalogItem? Item, string? Problem) Read(int row, RetailCatalogImportItem? x)
        {
            if (x == null) return (null, $"Row {row}: empty.");
            var barcode = Clean(x.Barcode) ?? string.Empty;
            if (!RetailRules.ValidEan13(barcode)) return (null, $"Row {row}: {(barcode.Length == 0 ? "no barcode" : barcode)} is not a valid 13-digit EAN barcode.");
            var name = Clean(x.Name) ?? string.Empty;
            var unit = Clean(x.Unit)?.ToLowerInvariant() ?? "pack";
            var hsn = Clean(x.Hsn);
            if (x.GstRate == null) return (null, $"Row {row} ({barcode}): the GST rate is missing.");
            var gst = x.GstRate.Value;
            var mrp = x.Mrp is { } m ? decimal.Round(m, 2, MidpointRounding.AwayFromZero) : (decimal?)null;
            var problem = RetailCatalogRules.Check(name, Clean(x.LocalName), Clean(x.Brand), Clean(x.PackSize), unit, Clean(x.Category), hsn, gst, mrp);
            if (problem != null) return (null, $"Row {row} ({barcode}): {problem}");
            return (new RetailCatalogItem
            {
                Barcode = barcode, Name = name, LocalName = Clean(x.LocalName), Brand = Clean(x.Brand), PackSize = Clean(x.PackSize),
                Unit = unit, Category = Clean(x.Category), Hsn = hsn, GstRate = gst, LastMrp = mrp,
                MrpSeenOn = mrp == null ? null : DateOnly.FromDateTime(DateTime.UtcNow), Source = RetailCatalogRules.FromOpenFoodFacts,
            }, null);
        }

        public static async Task<RetailCatalogImportResult> ImportAsync(AppDbContext db, List<RetailCatalogImportItem> items)
        {
            var problems = new List<string>();
            var rows = new List<RetailCatalogItem>();
            var seen = new HashSet<string>();
            for (var i = 0; i < items.Count; i++)
            {
                var (item, problem) = Read(i + 1, items[i]);
                if (item != null && !seen.Add(item.Barcode)) problem = $"Row {i + 1}: barcode {item.Barcode} is in the file twice; the first row is used.";
                if (problem != null) problems.Add(problem);
                else rows.Add(item!);
            }

            var codes = rows.Select(r => r.Barcode).ToList();
            var existing = await db.RetailCatalogItems.Where(c => codes.Contains(c.Barcode)).ToDictionaryAsync(c => c.Barcode);
            int added = 0, updated = 0, kept = 0;
            var now = DateTime.UtcNow;
            foreach (var row in rows)
            {
                if (!existing.TryGetValue(row.Barcode, out var item))
                {
                    row.UpdatedAt = now;
                    db.RetailCatalogItems.Add(row);
                    added++;
                    continue;
                }
                if (item.Source != RetailCatalogRules.FromOpenFoodFacts)
                {
                    kept++;
                    continue;
                }
                item.Name = row.Name;
                item.LocalName = row.LocalName ?? item.LocalName;
                item.Brand = row.Brand ?? item.Brand;
                item.PackSize = row.PackSize ?? item.PackSize;
                item.Unit = row.Unit;
                item.Category = row.Category ?? item.Category;
                item.Hsn = row.Hsn ?? item.Hsn;
                item.GstRate = row.GstRate;
                if (row.LastMrp != null)
                {
                    item.LastMrp = row.LastMrp;
                    item.MrpSeenOn = row.MrpSeenOn;
                }
                item.UpdatedAt = now;
                updated++;
            }
            await db.SaveChangesAsync();
            return new RetailCatalogImportResult(added, updated, kept, problems.Count, problems.Take(MaxProblems).ToList());
        }

        public static IEndpointRouteBuilder MapRetailCatalogImportEndpoints(this IEndpointRouteBuilder app)
        {
            app.MapPost("/api/catalog/import", async (RetailCatalogImportRequest? req, AppDbContext db) =>
            {
                var problem = Check(req);
                if (problem != null) return Results.BadRequest(new { message = problem });
                return Results.Ok(await ImportAsync(db, req!.Items!));
            }).RequireAuthorization(p => p.RequireRole(AuthSetup.PlatformRole)).WithTags("Retail")
                .WithName("ImportCatalogItems").WithSummary("Add or refresh shared catalog products in bulk, for example from Open Food Facts (platform owner)");
            return app;
        }
    }
}
