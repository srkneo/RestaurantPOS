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
    public record RetailStarterGroupDto(string Key, string Name, int Items, int Added);

    public record RetailStarterImportRequest(List<string>? Groups);

    public record RetailStarterImportResult(int Added, int Skipped);

    // P6-06a (Mahesh, 15 Dec 2026): the starter list for a new grocery store (RetailStarterCatalog). The owner or manager picks
    // groups and adds their products in one click. Products come in switched off, with the sample MRP as MRP and selling price:
    // the owner checks the prices (one by one or in the price sheet, RetailPriceSheet) and puts them on sale. A product whose
    // name the store already has (any case, on sale or not) is skipped, so adding a group twice adds nothing.
    // The platform owner's demo data for a grocery store adds every group on sale at sample prices.
    public static class RetailStarter
    {
        private static readonly string[] Keepers = { "admin", "manager" };
        private const string GroceryType = "grocery";

        private static IResult Problem(string message) => Results.BadRequest(new { message });

        // A demo selling price: 5% under the MRP, in whole rupees, for packs of ₹20 or more; loose items and small packs sell at
        // their price.
        public static decimal SamplePrice(RetailStarterItem item) =>
            RetailRules.IsLoose(item.Unit) || item.Mrp < 20m ? item.Mrp : Math.Floor(item.Mrp * 0.95m);

        public static string? Check(RetailStarterImportRequest? req)
        {
            var keys = req?.Groups?.Where(k => !string.IsNullOrWhiteSpace(k)).Select(k => k.Trim()).ToList() ?? new List<string>();
            if (keys.Count == 0) return "Pick at least one group of products.";
            var unknown = keys.FirstOrDefault(k => RetailStarterCatalog.GroupOf(k) == null);
            return unknown == null ? null : $"There is no group of starter products called {unknown}.";
        }

        // The names of this store's products, in lower case (the tenant filter keeps other stores out).
        private static async Task<HashSet<string>> NamesAsync(AppDbContext db) =>
            new((await db.RetailProducts.Select(p => p.Name).ToListAsync()).Select(n => n.Trim().ToLowerInvariant()), StringComparer.Ordinal);

        // Adds the products of the groups that the store lacks. Off sale at the sample MRP, or (demo) on sale at sample prices.
        public static async Task<RetailStarterImportResult> AddAsync(AppDbContext db, IEnumerable<string> groups, bool onSale)
        {
            var names = await NamesAsync(db);
            var added = 0;
            var skipped = 0;
            foreach (var key in groups.Distinct())
            {
                var group = RetailStarterCatalog.GroupOf(key);
                if (group == null) continue;
                foreach (var item in RetailStarterCatalog.In(key))
                {
                    if (!names.Add(item.Name.ToLowerInvariant()))
                    {
                        skipped++;
                        continue;
                    }
                    db.RetailProducts.Add(new RetailProduct
                    {
                        Name = item.Name, LocalName = item.LocalName, Category = group.Name, Brand = item.Brand, Hsn = item.Hsn,
                        GstRate = item.GstRate, Mrp = item.Mrp, SellingPrice = onSale ? SamplePrice(item) : item.Mrp, Unit = item.Unit,
                        IsActive = onSale,
                    });
                    added++;
                }
            }
            await db.SaveChangesAsync();
            return new RetailStarterImportResult(added, skipped);
        }

        public static IEndpointRouteBuilder MapRetailStarterEndpoints(this IEndpointRouteBuilder app)
        {
            var group = app.MapGroup("/api/retail/starter").WithTags("Retail").RequireCapability(Capabilities.Retail)
                .RequireAuthorization(p => p.RequireRole(Keepers));

            group.MapGet("", async (AppDbContext db) =>
            {
                var names = await NamesAsync(db);
                return Results.Ok(RetailStarterCatalog.Groups.Select(g =>
                {
                    var items = RetailStarterCatalog.In(g.Key).ToList();
                    return new RetailStarterGroupDto(g.Key, g.Name, items.Count, items.Count(i => names.Contains(i.Name.ToLowerInvariant())));
                }).ToList());
            }).WithName("ListRetailStarterGroups").WithSummary("The groups of starter products and how many of each the store has");

            group.MapGet("/{key}", (string key) =>
            {
                if (RetailStarterCatalog.GroupOf(key) == null) return Results.NotFound();
                return Results.Ok(RetailStarterCatalog.In(key).ToList());
            }).WithName("ListRetailStarterItems").WithSummary("The starter products of one group, with sample MRPs");

            group.MapPost("/import", async (RetailStarterImportRequest? req, AppDbContext db) =>
            {
                var problem = Check(req);
                if (problem != null) return Problem(problem);
                return Results.Ok(await AddAsync(db, req!.Groups!.Select(k => k.Trim()), onSale: false));
            }).WithName("ImportRetailStarter").WithSummary("Add the starter products of the chosen groups, switched off until the prices are checked");

            // The platform owner's demo data for an empty grocery store: every starter product, on sale at sample prices.
            app.MapPost("/api/platform/tenants/{id:int}/grocery-demo", async (int id, AppDbContext db) =>
            {
                var tenant = await db.Tenants.FirstOrDefaultAsync(t => t.Id == id);
                var outlet = await db.Outlets.Where(o => o.TenantId == id).OrderBy(o => o.Id).FirstOrDefaultAsync();
                if (tenant == null || outlet == null) return Results.NotFound();
                if (tenant.OutletType != GroceryType) return Problem("Grocery demo data is only for a grocery store.");
                var tenantBefore = db.CurrentTenantId;
                var outletBefore = db.CurrentOutletId;
                db.CurrentTenantId = id;
                db.CurrentOutletId = outlet.Id;
                try
                {
                    if (await db.RetailProducts.AnyAsync() || await db.RetailSales.AnyAsync())
                        return Results.Conflict(new { message = "This store already has products or bills. Demo data is only for an empty store." });
                    var result = await AddAsync(db, RetailStarterCatalog.Groups.Select(g => g.Key), onSale: true);
                    return Results.Ok(new { categories = RetailStarterCatalog.Groups.Count, items = result.Added, orders = 0 });
                }
                finally
                {
                    db.CurrentTenantId = tenantBefore;
                    db.CurrentOutletId = outletBefore;
                }
            }).RequireAuthorization(p => p.RequireRole(AuthSetup.PlatformRole)).WithTags("Platform")
                .WithName("FillGroceryDemoData").WithSummary("Fill an empty grocery store with the starter products at sample prices, for demos");

            return app;
        }
    }
}
