using System;
using System.Collections.Generic;
using System.Linq;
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
    public record RetailPriceRuleRequest(string? Name, string? Scope, int? ProductId, string? Category, string? Brand, string? Kind,
        decimal? Price, decimal? Percent, DateOnly? StartsOn, DateOnly? EndsOn, bool? IsActive);

    // State: on (runs today), later (starts on a later day), ended (its last day has passed) or off (switched off).
    public record RetailPriceRuleDto(int Id, string Name, string Scope, int? ProductId, string? ProductName, string? Category, string? Brand,
        string Kind, decimal? Price, decimal? Percent, DateOnly? StartsOn, DateOnly? EndsOn, bool IsActive, string State, int Products);

    public record RetailProductGroupsDto(IReadOnlyList<string> Categories, IReadOnlyList<string> Brands);

    // The price a rule gives one product today, and the rule's name.
    public record RetailRulePrice(decimal Price, string Name);

    // P6-05a (Mahesh, 15 Dec 2026): the owner's price rules (RetailPriceRule). The counter, the bill (RetailSales) and the
    // product search all use RetailPriceRules.ForAsync, so the price the cashier sees on a scan is the price on the bill.
    public static class RetailPriceRules
    {
        public const decimal MaxPercent = 90m;
        public const string On = "on";
        public const string Later = "later";
        public const string Ended = "ended";
        public const string Off = "off";
        private static readonly string[] Keepers = { "admin", "manager" };

        private static IResult Problem(string message) => Results.BadRequest(new { message });

        private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

        private static bool Same(string? a, string? b) =>
            a != null && b != null && string.Equals(a.Trim(), b.Trim(), StringComparison.OrdinalIgnoreCase);

        // This outlet's business day today (a sale at 1 am before the day starts still counts for yesterday).
        public static async Task<DateOnly> TodayAsync(AppDbContext db)
        {
            var outlet = await db.Outlets.AsNoTracking()
                .Where(o => o.Id == db.CurrentOutletId && o.TenantId == db.CurrentTenantId)
                .Select(o => new { o.TimeZone, o.BusinessDayStartHour }).FirstOrDefaultAsync();
            return BusinessClock.BusinessDate(DateTime.UtcNow, outlet?.TimeZone, outlet?.BusinessDayStartHour ?? BusinessClock.DefaultDayStartHour);
        }

        public static string StateOf(RetailPriceRule rule, DateOnly today)
        {
            if (!rule.IsActive) return Off;
            if (rule.StartsOn is { } start && start > today) return Later;
            if (rule.EndsOn is { } end && end < today) return Ended;
            return On;
        }

        public static bool Matches(RetailPriceRule rule, RetailProduct product) => rule.Scope switch
        {
            RetailPriceRule.ForProduct => rule.RetailProductId == product.Id,
            RetailPriceRule.ForCategory => Same(rule.Category, product.Category),
            RetailPriceRule.ForBrand => Same(rule.Brand, product.Brand),
            _ => false,
        };

        // What the rule would charge for the product, before comparing with the selling price; never above the MRP.
        public static decimal PriceOf(RetailPriceRule rule, RetailProduct product)
        {
            var price = rule.Kind == RetailPriceRule.Fixed && rule.Price is { } fixedPrice
                ? fixedPrice
                : RetailPricing.Money(product.Mrp * (100m - (rule.PercentOff ?? 0m)) / 100m);
            return Math.Min(price, product.Mrp);
        }

        // The lowest price the rules give the product, when it is below the selling price; null when no rule lowers it.
        // On a tie the older rule names the price.
        public static RetailRulePrice? Best(IEnumerable<RetailPriceRule> rules, RetailProduct product)
        {
            RetailRulePrice? best = null;
            foreach (var rule in rules.OrderBy(r => r.Id))
            {
                if (!Matches(rule, product)) continue;
                var price = PriceOf(rule, product);
                if (price <= 0 || price >= product.SellingPrice) continue;
                if (best == null || price < best.Price) best = new RetailRulePrice(price, rule.Name);
            }
            return best;
        }

        // The rules that run today.
        public static async Task<List<RetailPriceRule>> TodayRulesAsync(AppDbContext db)
        {
            var today = await TodayAsync(db);
            var rules = await db.RetailPriceRules.AsNoTracking().Where(r => r.IsActive).ToListAsync();
            return rules.Where(r => StateOf(r, today) == On).ToList();
        }

        // Today's rule price of each product that a rule lowers, by product id.
        public static async Task<Dictionary<int, RetailRulePrice>> ForAsync(AppDbContext db, IEnumerable<RetailProduct> products)
        {
            var list = products.ToList();
            var prices = new Dictionary<int, RetailRulePrice>();
            if (list.Count == 0) return prices;
            var rules = await TodayRulesAsync(db);
            if (rules.Count == 0) return prices;
            foreach (var product in list)
                if (Best(rules, product) is { } best) prices[product.Id] = best;
            return prices;
        }

        // The bill's items at today's prices.
        public static async Task<List<RetailPricedItem>> ApplyAsync(AppDbContext db, List<RetailPricedItem> items)
        {
            var prices = await ForAsync(db, items.Select(i => i.Product).DistinctBy(p => p.Id));
            return items.Select(i => prices.TryGetValue(i.Product.Id, out var rule) ? i with { RulePrice = rule.Price, RuleName = rule.Name } : i).ToList();
        }

        // The message for a bad rule, or null. A rule that is switched off is always saved, even when its product or dates
        // have changed since.
        public static string? Check(RetailPriceRuleRequest req, RetailProduct? product, DateOnly today)
        {
            var name = req.Name?.Trim() ?? string.Empty;
            if (name.Length == 0 || name.Length > 60) return "Enter a rule name of at most 60 characters.";
            var on = req.IsActive != false;
            switch (req.Scope)
            {
                case RetailPriceRule.ForProduct:
                    if (product == null || (on && !product.IsActive)) return "Choose a product that is on sale.";
                    break;
                case RetailPriceRule.ForCategory:
                    if (Clean(req.Category) is not { } category || category.Length > 60) return "Enter the category, at most 60 characters.";
                    break;
                case RetailPriceRule.ForBrand:
                    if (Clean(req.Brand) is not { } brand || brand.Length > 100) return "Enter the brand, at most 100 characters.";
                    break;
                default:
                    return "Choose what the rule is for: one product, a category or a brand.";
            }
            if (req.Kind == RetailPriceRule.Fixed)
            {
                if (req.Scope != RetailPriceRule.ForProduct)
                    return "A fixed price works for one product only. For a category or a brand, take a percent off the MRP.";
                if (req.Price is not { } price || price <= 0) return "Enter the rule price (more than ₹0).";
                if (decimal.Round(price, 2) != price) return "The rule price can have at most 2 decimals.";
                if (price > product!.Mrp) return $"The rule price can't be more than the MRP of ₹{product.Mrp:0.00}.";
                if (on && price >= product.SellingPrice)
                    return $"The rule price must be below the selling price of ₹{product.SellingPrice:0.00}. Rules only lower prices.";
            }
            else if (req.Kind == RetailPriceRule.Percent)
            {
                if (req.Percent is not { } percent || percent <= 0 || percent > MaxPercent)
                    return $"Take more than 0% and at most {MaxPercent:0}% off the MRP.";
                if (decimal.Round(percent, 2) != percent) return "The percent can have at most 2 decimals.";
            }
            else
            {
                return "Choose the kind of rule: a fixed price, or a percent off the MRP.";
            }
            if (req.StartsOn is { } start && req.EndsOn is { } end && end < start) return "The last day can't be before the first day.";
            if (on && req.EndsOn is { } last && last < today) return "The last day has already passed. Pick today or a later day, or switch the rule off.";
            return null;
        }

        private static void Apply(RetailPriceRule rule, RetailPriceRuleRequest req)
        {
            rule.Name = req.Name!.Trim();
            rule.Scope = req.Scope!;
            rule.RetailProductId = req.Scope == RetailPriceRule.ForProduct ? req.ProductId : null;
            rule.Category = req.Scope == RetailPriceRule.ForCategory ? Clean(req.Category) : null;
            rule.Brand = req.Scope == RetailPriceRule.ForBrand ? Clean(req.Brand) : null;
            rule.Kind = req.Kind!;
            rule.Price = req.Kind == RetailPriceRule.Fixed ? req.Price : null;
            rule.PercentOff = req.Kind == RetailPriceRule.Percent ? req.Percent : null;
            rule.StartsOn = req.StartsOn;
            rule.EndsOn = req.EndsOn;
            rule.IsActive = req.IsActive ?? true;
            rule.UpdatedAt = DateTime.UtcNow;
        }

        private static async Task<IResult?> ProblemAsync(AppDbContext db, RetailPriceRuleRequest req)
        {
            var product = req.Scope == RetailPriceRule.ForProduct && req.ProductId is { } id
                ? await db.RetailProducts.AsNoTracking().FirstOrDefaultAsync(p => p.Id == id)
                : null;
            var problem = Check(req, product, await TodayAsync(db));
            return problem == null ? null : Problem(problem);
        }

        private static async Task<List<RetailPriceRuleDto>> ListAsync(AppDbContext db, bool all)
        {
            var today = await TodayAsync(db);
            var query = db.RetailPriceRules.AsNoTracking();
            if (!all) query = query.Where(r => r.IsActive);
            var rules = await query.ToListAsync();
            var products = await db.RetailProducts.AsNoTracking().Where(p => p.IsActive).ToListAsync();
            var names = await db.RetailProducts.AsNoTracking().ToDictionaryAsync(p => p.Id, p => p.Name);
            return rules
                .Select(r => new RetailPriceRuleDto(r.Id, r.Name, r.Scope, r.RetailProductId,
                    r.RetailProductId is { } pid && names.TryGetValue(pid, out var productName) ? productName : null,
                    r.Category, r.Brand, r.Kind, r.Price, r.PercentOff, r.StartsOn, r.EndsOn, r.IsActive, StateOf(r, today),
                    products.Count(p => Matches(r, p))))
                .OrderBy(r => r.State == On ? 0 : r.State == Later ? 1 : r.State == Ended ? 2 : 3).ThenBy(r => r.Name).ThenBy(r => r.Id)
                .ToList();
        }

        private static async Task<RetailPriceRuleDto> OneAsync(AppDbContext db, int id) =>
            (await ListAsync(db, true)).First(r => r.Id == id);

        public static IEndpointRouteBuilder MapRetailPriceRuleEndpoints(this IEndpointRouteBuilder app)
        {
            var rules = app.MapGroup("/api/retail/price-rules").WithTags("Retail").RequireCapability(Capabilities.Retail)
                .RequireAuthorization(p => p.RequireRole(Keepers));

            rules.MapGet("", async (bool? all, AppDbContext db) => Results.Ok(await ListAsync(db, all == true)))
                .WithName("ListRetailPriceRules").WithSummary("The owner's grocery price rules (all=true also lists the ones switched off)");

            // The categories and brands the shop's products use, for picking a rule's group.
            rules.MapGet("/groups", async (AppDbContext db) =>
            {
                var rows = await db.RetailProducts.AsNoTracking().Select(p => new { p.Category, p.Brand }).ToListAsync();
                List<string> Distinct(IEnumerable<string?> values) => values.Where(v => !string.IsNullOrWhiteSpace(v)).Select(v => v!.Trim())
                    .GroupBy(v => v, StringComparer.OrdinalIgnoreCase).Select(g => g.First()).OrderBy(v => v, StringComparer.OrdinalIgnoreCase).ToList();
                return Results.Ok(new RetailProductGroupsDto(Distinct(rows.Select(r => r.Category)), Distinct(rows.Select(r => r.Brand))));
            }).WithName("ListRetailProductGroups").WithSummary("The categories and brands of the shop's grocery products");

            rules.MapPost("", async (RetailPriceRuleRequest req, AppDbContext db) =>
            {
                var problem = await ProblemAsync(db, req);
                if (problem != null) return problem;
                var rule = new RetailPriceRule();
                Apply(rule, req);
                db.RetailPriceRules.Add(rule);
                await db.SaveChangesAsync();
                return Results.Created($"/api/retail/price-rules/{rule.Id}", await OneAsync(db, rule.Id));
            }).WithName("AddRetailPriceRule").WithSummary("Add a price rule for one product, a category or a brand");

            rules.MapPut("/{id:int}", async (int id, RetailPriceRuleRequest req, AppDbContext db) =>
            {
                var rule = await db.RetailPriceRules.FirstOrDefaultAsync(r => r.Id == id);
                if (rule == null) return Results.NotFound();
                var problem = await ProblemAsync(db, req);
                if (problem != null) return problem;
                Apply(rule, req);
                await db.SaveChangesAsync();
                return Results.Ok(await OneAsync(db, id));
            }).WithName("UpdateRetailPriceRule").WithSummary("Change or switch off a price rule");

            return app;
        }
    }
}
