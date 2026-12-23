using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Platform;

namespace POSSystem.Retail
{
    public record RetailProductRequest(string? Name, string? LocalName, string? ShortCode, string? Hsn, decimal GstRate, decimal Mrp,
        decimal SellingPrice, decimal? CostPrice, string? Unit, bool? IsActive, List<string>? Barcodes, int? Plu = null, string? Category = null,
        string? Brand = null);

    public record RetailProductDto(int Id, string Name, string? LocalName, string? ShortCode, string? Hsn, decimal GstRate, decimal Mrp,
        decimal SellingPrice, decimal? CostPrice, string Unit, bool IsActive, IReadOnlyList<string> Barcodes, decimal Saving, int? Plu = null,
        string? Category = null, string? Brand = null, decimal? TodayPrice = null, string? PriceRule = null);

    // RTL01: the grocery product master. Cashiers find products (scan, short code, name in English or Gujarati);
    // owners and managers add and change them. Needs Capabilities.Retail.
    public static class RetailProductEndpoints
    {
        public const int PageSize = 50;
        private static readonly string[] Sellers = { "admin", "manager", "cashier" };
        private static readonly string[] Keepers = { "admin", "manager" };

        private static IResult Problem(string message) => Results.BadRequest(new { message });

        private static bool SeesCost(ClaimsPrincipal user) => user.IsInRole("admin") || user.IsInRole("manager");

        // P6-05a: TodayPrice and PriceRule are set when an owner's price rule lowers the selling price today (RetailPriceRules).
        public static RetailProductDto ToDto(RetailProduct p, bool withCost, RetailRulePrice? rule = null) =>
            new(p.Id, p.Name, p.LocalName, p.ShortCode, p.Hsn, p.GstRate, p.Mrp, p.SellingPrice, withCost ? p.CostPrice : null,
                p.Unit, p.IsActive, p.Barcodes.OrderBy(b => b.Id).Select(b => b.Code).ToList(), p.Mrp - p.SellingPrice, p.Plu,
                p.Category, p.Brand, rule?.Price, rule?.Name);

        private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

        // P6-04a: a typed number of 1 to 5 digits read as a PLU, or null.
        public static int? PluOf(string code) =>
            code.Length is >= 1 and <= 5 && code.All(char.IsAsciiDigit) && int.Parse(code) is var plu && plu > 0 ? plu : null;

        // The product that owns this barcode, short code or (P6-04a) PLU, in that order (active products only), or null.
        public static async Task<RetailProduct?> FindByCodeAsync(AppDbContext db, string? raw)
        {
            var code = RetailRules.NormalizeCode(raw);
            if (code.Length == 0) return null;
            var byBarcode = await db.RetailProducts.Include(p => p.Barcodes)
                .Where(p => p.IsActive && p.Barcodes.Any(b => b.Code == code)).FirstOrDefaultAsync();
            if (byBarcode != null) return byBarcode;
            var byShortCode = await db.RetailProducts.Include(p => p.Barcodes)
                .Where(p => p.IsActive && p.ShortCode == code).FirstOrDefaultAsync();
            if (byShortCode != null || PluOf(code) is not { } plu) return byShortCode;
            return await db.RetailProducts.Include(p => p.Barcodes)
                .Where(p => p.IsActive && p.Plu == plu).FirstOrDefaultAsync();
        }

        private static async Task<IResult?> SaveAsync(AppDbContext db, RetailProduct product, RetailProductRequest req)
        {
            var name = req.Name?.Trim() ?? string.Empty;
            var shortCode = Clean(req.ShortCode) is { } s ? RetailRules.NormalizeCode(s) : null;
            var hsn = Clean(req.Hsn);
            var unit = Clean(req.Unit)?.ToLowerInvariant() ?? RetailRules.Piece;
            var codes = (req.Barcodes ?? new List<string>()).Select(RetailRules.NormalizeCode).Where(c => c.Length > 0).ToList();
            var problem = RetailRules.Check(name, Clean(req.LocalName), shortCode, hsn, req.GstRate, req.Mrp, req.SellingPrice, req.CostPrice, unit, codes);
            if (problem != null) return Problem(problem);
            if (req.Plu is { } newPlu && (newPlu < 1 || newPlu > 99999)) return Problem("The PLU must be a number from 1 to 99999.");
            // P6-05a: the shelf group and the maker, used by the owner's price rules.
            var category = Clean(req.Category);
            var brand = Clean(req.Brand);
            if (category is { Length: > 60 }) return Problem("The category can have at most 60 characters.");
            if (brand is { Length: > 100 }) return Problem("The brand can have at most 100 characters.");

            if (shortCode != null && await db.RetailProducts.AnyAsync(p => p.Id != product.Id && p.ShortCode == shortCode))
                return Results.Conflict(new { message = $"Short code {shortCode} is already used by another product." });
            if (req.Plu is { } plu)
            {
                var holder = await db.RetailProducts.Where(p => p.Id != product.Id && p.Plu == plu).Select(p => p.Name).FirstOrDefaultAsync();
                if (holder != null) return Results.Conflict(new { message = $"PLU {plu} is already used by {holder}." });
            }
            foreach (var code in codes)
            {
                var other = await db.RetailBarcodes.Where(b => b.Code == code && b.RetailProductId != product.Id)
                    .Join(db.RetailProducts, b => b.RetailProductId, p => p.Id, (b, p) => p.Name).FirstOrDefaultAsync();
                if (other != null) return Results.Conflict(new { message = $"Barcode {code} is already on {other}." });
            }

            product.Name = name;
            product.LocalName = Clean(req.LocalName);
            product.ShortCode = shortCode;
            product.Plu = req.Plu;
            product.Category = category;
            product.Brand = brand;
            product.Hsn = hsn;
            product.GstRate = req.GstRate;
            // GAP03a: prices round half up, as bills do (28.125 is 28.13).
            product.Mrp = RetailPricing.Money(req.Mrp);
            product.SellingPrice = RetailPricing.Money(req.SellingPrice);
            product.CostPrice = req.CostPrice is { } cost ? RetailPricing.Money(cost) : null;
            product.Unit = unit;
            product.IsActive = req.IsActive ?? true;
            product.UpdatedAt = DateTime.UtcNow;
            var gone = product.Barcodes.Where(b => !codes.Contains(b.Code)).ToList();
            foreach (var b in gone)
            {
                product.Barcodes.Remove(b);
                db.RetailBarcodes.Remove(b);
            }
            foreach (var code in codes.Where(c => product.Barcodes.All(b => b.Code != c)))
                product.Barcodes.Add(new RetailBarcode { Code = code });
            await db.SaveChangesAsync();
            return null;
        }

        public static IEndpointRouteBuilder MapRetailProductEndpoints(this IEndpointRouteBuilder app)
        {
            var group = app.MapGroup("/api/retail/products").WithTags("Retail").RequireCapability(Capabilities.Retail);

            // Search by name (English or the local name as typed), short code or barcode. all=true also lists switched-off products,
            // for the owner or manager only (GAP03a): a cashier always gets the products on sale.
            group.MapGet("", async (string? q, bool? all, int? page, AppDbContext db, ClaimsPrincipal user) =>
            {
                var query = db.RetailProducts.AsNoTracking().Include(p => p.Barcodes).AsQueryable();
                if (!(all == true && SeesCost(user))) query = query.Where(p => p.IsActive);
                var text = q?.Trim() ?? string.Empty;
                if (text.Length > 0)
                {
                    var lower = text.ToLowerInvariant();
                    var code = RetailRules.NormalizeCode(text);
                    var plu = PluOf(code) ?? -1;
                    query = query.Where(p => p.Name.ToLower().Contains(lower)
                        || (p.LocalName != null && p.LocalName.Contains(text))
                        || (p.Brand != null && p.Brand.ToLower().Contains(lower))
                        || p.ShortCode == code
                        || p.Plu == plu
                        || p.Barcodes.Any(b => b.Code == code));
                }
                var skip = Math.Max(0, (page ?? 1) - 1) * PageSize;
                var rows = await query.OrderBy(p => p.Name).ThenBy(p => p.Id).Skip(skip).Take(PageSize).ToListAsync();
                var withCost = SeesCost(user);
                var prices = await RetailPriceRules.ForAsync(db, rows.Where(p => p.IsActive));
                return Results.Ok(rows.Select(p => ToDto(p, withCost, prices.GetValueOrDefault(p.Id))).ToList());
            }).RequireAuthorization(p => p.RequireRole(Sellers)).WithName("SearchRetailProducts").WithSummary("Find grocery products by name, local name, brand, short code, PLU or barcode");

            // A scan or a typed short code: exactly one active product, or 404.
            group.MapGet("/code/{code}", async (string code, AppDbContext db, ClaimsPrincipal user) =>
            {
                var product = await FindByCodeAsync(db, code);
                if (product == null) return Results.NotFound(new { message = "No product has this barcode or short code." });
                var prices = await RetailPriceRules.ForAsync(db, new[] { product });
                return Results.Ok(ToDto(product, SeesCost(user), prices.GetValueOrDefault(product.Id)));
            }).RequireAuthorization(p => p.RequireRole(Sellers)).WithName("GetRetailProductByCode").WithSummary("The product for a scanned barcode or a typed short code");

            group.MapGet("/{id:int}", async (int id, AppDbContext db, ClaimsPrincipal user) =>
            {
                var product = await db.RetailProducts.AsNoTracking().Include(p => p.Barcodes).FirstOrDefaultAsync(p => p.Id == id);
                if (product == null) return Results.NotFound();
                var prices = await RetailPriceRules.ForAsync(db, product.IsActive ? new[] { product } : Array.Empty<RetailProduct>());
                return Results.Ok(ToDto(product, SeesCost(user), prices.GetValueOrDefault(product.Id)));
            }).RequireAuthorization(p => p.RequireRole(Sellers)).WithName("GetRetailProduct").WithSummary("One grocery product");

            group.MapPost("", async (RetailProductRequest req, AppDbContext db) =>
            {
                var product = new RetailProduct();
                db.RetailProducts.Add(product);
                var problem = await SaveAsync(db, product, req);
                if (problem != null) return problem;
                // RTL05b: a maker's barcode the shared catalog lacks goes to the platform owner's review list.
                await RetailCatalogEndpoints.SuggestAsync(db, product);
                return Results.Created($"/api/retail/products/{product.Id}", ToDto(product, true));
            }).RequireAuthorization(p => p.RequireRole(Keepers)).WithName("AddRetailProduct").WithSummary("Add a grocery product");

            group.MapPut("/{id:int}", async (int id, RetailProductRequest req, AppDbContext db) =>
            {
                var product = await db.RetailProducts.Include(p => p.Barcodes).FirstOrDefaultAsync(p => p.Id == id);
                if (product == null) return Results.NotFound();
                var problem = await SaveAsync(db, product, req);
                return problem ?? Results.Ok(ToDto(product, true));
            }).RequireAuthorization(p => p.RequireRole(Keepers)).WithName("UpdateRetailProduct").WithSummary("Change a grocery product, its prices and barcodes");

            return app;
        }
    }
}
