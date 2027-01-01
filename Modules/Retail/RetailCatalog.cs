using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Platform;

namespace POSSystem.Retail
{
    public record RetailCatalogItemDto(int Id, string Barcode, string Name, string? LocalName, string? Brand, string? PackSize,
        string Unit, string? Category, string? Hsn, decimal GstRate, decimal? LastMrp, DateOnly? MrpSeenOn, string Source);

    public record RetailCatalogSuggestionDto(int Id, int FromTenantId, string? FromShop, string Barcode, string Name, string? LocalName,
        string Unit, string? Hsn, decimal GstRate, decimal? Mrp, string Status, DateTime CreatedAt, bool InCatalog);

    // What the platform owner fills in when approving; empty fields keep what the shop sent.
    public record RetailCatalogApproveRequest(string? Name, string? LocalName, string? Brand, string? PackSize, string? Unit,
        string? Category, string? Hsn, decimal? GstRate, decimal? Mrp);

    // RTL05b: the shared product catalog. Owners and managers look a maker's barcode up (or search by name) to fill a new
    // product; a new product with a maker's barcode the catalog lacks goes to the review list, which only the platform
    // owner sees and decides. Lookups need Capabilities.Retail; the review list is platform-wide (tenant 0).
    public static class RetailCatalogEndpoints
    {
        private static readonly string[] Keepers = { "admin", "manager" };
        internal const string OnlyMakers = "The shared catalog has only makers' 13-digit EAN barcodes.";
        internal const string NotThere = "This barcode is not in the shared catalog yet.";

        private static IResult Problem(string message) => Results.BadRequest(new { message });

        private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

        public static RetailCatalogItemDto ToDto(RetailCatalogItem c) =>
            new(c.Id, c.Barcode, c.Name, c.LocalName, c.Brand, c.PackSize, c.Unit, c.Category, c.Hsn, c.GstRate, c.LastMrp, c.MrpSeenOn, c.Source);

        // Called after a shop saves a new product: each maker's barcode (valid EAN-13) not in the catalog and not already
        // waiting from this shop goes to the review list. Copies name, unit, HSN, GST and MRP; never the selling or cost price.
        public static async Task SuggestAsync(AppDbContext db, RetailProduct product)
        {
            var added = false;
            foreach (var code in product.Barcodes.Select(b => b.Code).Where(RetailRules.ValidEan13).Distinct())
            {
                if (await db.RetailCatalogItems.AnyAsync(c => c.Barcode == code)) continue;
                if (await db.RetailCatalogSuggestions.AnyAsync(s => s.Barcode == code && s.FromTenantId == product.TenantId && s.Status == RetailCatalogRules.Waiting)) continue;
                db.RetailCatalogSuggestions.Add(new RetailCatalogSuggestion
                {
                    FromTenantId = product.TenantId, Barcode = code, Name = product.Name, LocalName = product.LocalName,
                    Unit = product.Unit, Hsn = product.Hsn, GstRate = product.GstRate, Mrp = product.Mrp > 0 ? product.Mrp : null,
                });
                added = true;
            }
            if (added) await db.SaveChangesAsync();
        }

        public static IEndpointRouteBuilder MapRetailCatalogEndpoints(this IEndpointRouteBuilder app)
        {
            var shops = app.MapGroup("/api/catalog").WithTags("Retail").RequireCapability(Capabilities.Retail);

            shops.MapGet("/barcode/{code}", async (string code, AppDbContext db) =>
            {
                var clean = RetailRules.NormalizeCode(code);
                if (!RetailRules.ValidEan13(clean)) return Problem(OnlyMakers);
                var item = await db.RetailCatalogItems.AsNoTracking().FirstOrDefaultAsync(c => c.Barcode == clean);
                return item == null ? Results.NotFound(new { message = NotThere }) : Results.Ok(ToDto(item));
            }).RequireAuthorization(p => p.RequireRole(Keepers)).WithName("GetCatalogItemByBarcode").WithSummary("The shared catalog's product for a maker's barcode");

            shops.MapGet("", async (string? q, AppDbContext db) =>
            {
                var text = q?.Trim() ?? string.Empty;
                if (text.Length < 2) return Problem("Type at least 2 letters to search the shared catalog.");
                var lower = text.ToLowerInvariant();
                var rows = await db.RetailCatalogItems.AsNoTracking()
                    .Where(c => c.Name.ToLower().Contains(lower) || (c.Brand != null && c.Brand.ToLower().Contains(lower))
                        || (c.LocalName != null && c.LocalName.Contains(text)) || c.Barcode == text)
                    .OrderBy(c => c.Name).ThenBy(c => c.Id).Take(RetailCatalogRules.SearchLimit).ToListAsync();
                return Results.Ok(rows.Select(ToDto).ToList());
            }).RequireAuthorization(p => p.RequireRole(Keepers)).WithName("SearchCatalog").WithSummary("Search the shared catalog by name, brand, local name or barcode");

            app.MapOfflineBarcode();

            var review = app.MapGroup("/api/catalog/suggestions").WithTags("Retail").RequireAuthorization(p => p.RequireRole(AuthSetup.PlatformRole));

            review.MapGet("", async (string? status, AppDbContext db) =>
            {
                var wanted = Clean(status)?.ToLowerInvariant() ?? RetailCatalogRules.Waiting;
                if (!RetailCatalogRules.Statuses.Contains(wanted)) return Problem("Status must be waiting, approved or rejected.");
                // FIX02 (Mahesh, 15 Dec 2026): newest first. Every new grocery shop adds rows, so the oldest 100 hid
                // the suggestions the platform owner had just been told about.
                var rows = await db.RetailCatalogSuggestions.AsNoTracking().Where(s => s.Status == wanted)
                    .OrderByDescending(s => s.CreatedAt).ThenByDescending(s => s.Id).Take(100).ToListAsync();
                var tenantIds = rows.Select(s => s.FromTenantId).Distinct().ToList();
                var shopNames = await db.Tenants.AsNoTracking().Where(t => tenantIds.Contains(t.Id)).ToDictionaryAsync(t => t.Id, t => t.Name);
                var codes = rows.Select(s => s.Barcode).Distinct().ToList();
                var known = await db.RetailCatalogItems.AsNoTracking().Where(c => codes.Contains(c.Barcode)).Select(c => c.Barcode).ToListAsync();
                return Results.Ok(rows.Select(s => new RetailCatalogSuggestionDto(s.Id, s.FromTenantId, shopNames.GetValueOrDefault(s.FromTenantId),
                    s.Barcode, s.Name, s.LocalName, s.Unit, s.Hsn, s.GstRate, s.Mrp, s.Status, s.CreatedAt, known.Contains(s.Barcode))).ToList());
            }).WithName("ListCatalogSuggestions").WithSummary("Products shops added that the shared catalog lacks (platform owner)");

            review.MapPost("/{id:int}/approve", async (int id, RetailCatalogApproveRequest? req, AppDbContext db) =>
            {
                var s = await db.RetailCatalogSuggestions.FirstOrDefaultAsync(x => x.Id == id);
                if (s == null) return Results.NotFound();
                if (s.Status != RetailCatalogRules.Waiting) return Results.Conflict(new { message = "This suggestion is already decided." });
                req ??= new RetailCatalogApproveRequest(null, null, null, null, null, null, null, null, null);
                var item = await db.RetailCatalogItems.FirstOrDefaultAsync(c => c.Barcode == s.Barcode);
                var name = Clean(req.Name) ?? s.Name;
                var localName = Clean(req.LocalName) ?? s.LocalName ?? item?.LocalName;
                var brand = Clean(req.Brand) ?? item?.Brand;
                var packSize = Clean(req.PackSize) ?? item?.PackSize;
                var unit = Clean(req.Unit)?.ToLowerInvariant() ?? s.Unit;
                var category = Clean(req.Category) ?? item?.Category;
                var hsn = Clean(req.Hsn) ?? s.Hsn;
                var gst = req.GstRate ?? s.GstRate;
                var mrp = req.Mrp ?? s.Mrp;
                var problem = RetailCatalogRules.Check(name, localName, brand, packSize, unit, category, hsn, gst, mrp);
                if (problem != null) return Problem(problem);

                if (item == null)
                {
                    item = new RetailCatalogItem { Barcode = s.Barcode };
                    db.RetailCatalogItems.Add(item);
                }
                item.Name = name;
                item.LocalName = localName;
                item.Brand = brand;
                item.PackSize = packSize;
                item.Unit = unit;
                item.Category = category;
                item.Hsn = hsn;
                item.GstRate = gst;
                if (mrp is { } m)
                {
                    item.LastMrp = decimal.Round(m, 2, MidpointRounding.AwayFromZero);
                    item.MrpSeenOn = DateOnly.FromDateTime(s.CreatedAt);
                }
                item.UpdatedAt = DateTime.UtcNow;
                // P6-06c: checked by the platform owner, so a later Open Food Facts import leaves it alone.
                item.Source = RetailCatalogRules.FromShop;

                // Other shops' suggestions for the same barcode are answered by this one.
                var now = DateTime.UtcNow;
                var same = await db.RetailCatalogSuggestions.Where(x => x.Barcode == s.Barcode && x.Status == RetailCatalogRules.Waiting).ToListAsync();
                foreach (var x in same)
                {
                    x.Status = RetailCatalogRules.Approved;
                    x.DecidedAt = now;
                }
                await db.SaveChangesAsync();
                return Results.Ok(ToDto(item));
            }).WithName("ApproveCatalogSuggestion").WithSummary("Put a shop's product in the shared catalog for every shop (platform owner)");

            review.MapPost("/{id:int}/reject", async (int id, AppDbContext db) =>
            {
                var s = await db.RetailCatalogSuggestions.FirstOrDefaultAsync(x => x.Id == id);
                if (s == null) return Results.NotFound();
                if (s.Status != RetailCatalogRules.Waiting) return Results.Conflict(new { message = "This suggestion is already decided." });
                s.Status = RetailCatalogRules.Rejected;
                s.DecidedAt = DateTime.UtcNow;
                await db.SaveChangesAsync();
                return Results.NoContent();
            }).WithName("RejectCatalogSuggestion").WithSummary("Leave a shop's product out of the shared catalog (platform owner)");

            return app;
        }
    }
}
