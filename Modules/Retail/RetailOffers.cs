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
    public record RetailOfferRequest(string? Name, string? Kind, int ProductId, int Buy, int? Free, decimal? Price, bool? IsActive);

    public record RetailOfferDto(int Id, string Name, string Kind, int ProductId, string ProductName, string Unit, decimal SellingPrice,
        int Buy, int Free, decimal? Price, bool IsActive);

    // RTL11a (Mahesh, 15 Dec 2026): offers the owner or manager sets on single products, used by RetailPricing.Fill.
    // Cashiers read the offers that are on (the counter shows them while scanning); only owners and managers change them.
    public static class RetailOffers
    {
        public const int MaxPieces = 99;
        private static readonly string[] Sellers = { "admin", "manager", "cashier" };
        private static readonly string[] Keepers = { "admin", "manager" };

        // What the offer takes off one bill line. Only whole pieces count, so a part piece never earns a free one.
        // buyget: every Buy + Free pieces, Free of them are free. multi: every Buy pieces cost Price together.
        public static decimal SavingOf(RetailOffer? offer, decimal price, decimal quantity)
        {
            if (offer == null || quantity <= 0 || price <= 0) return 0m;
            var pieces = decimal.Truncate(quantity);
            if (offer.Kind == RetailOffer.BuyGet && offer.Buy > 0 && offer.Free > 0)
            {
                var free = decimal.Truncate(pieces / (offer.Buy + offer.Free)) * offer.Free;
                return RetailPricing.Money(price * free);
            }
            if (offer.Kind == RetailOffer.Multi && offer.Buy > 1 && offer.Price is { } setPrice)
            {
                var each = RetailPricing.Money(price * offer.Buy) - setPrice;
                if (each <= 0) return 0m;
                return RetailPricing.Money(decimal.Truncate(pieces / offer.Buy) * each);
            }
            return 0m;
        }

        // The offers that are on for these products, by product id.
        public static async Task<Dictionary<int, RetailOffer>> ActiveAsync(AppDbContext db, IEnumerable<RetailPricedItem> items)
        {
            var ids = items.Select(i => i.Product.Id).Distinct().ToList();
            var offers = await db.RetailOffers.AsNoTracking().Where(o => o.IsActive && ids.Contains(o.RetailProductId))
                .OrderBy(o => o.Id).ToListAsync();
            var byProduct = new Dictionary<int, RetailOffer>();
            foreach (var offer in offers) byProduct.TryAdd(offer.RetailProductId, offer);
            return byProduct;
        }

        // The message for a bad offer, or null. An offer that is on is checked against the product's selling price now;
        // switching an offer off is always allowed, even when the product or its price has changed since.
        public static string? Check(RetailOfferRequest req, RetailProduct? product)
        {
            var name = req.Name?.Trim() ?? string.Empty;
            if (name.Length == 0 || name.Length > 60) return "Enter an offer name of at most 60 characters.";
            if (req.Kind != RetailOffer.BuyGet && req.Kind != RetailOffer.Multi) return "Choose the kind of offer: buy and get free, or a price for many.";
            if (product == null) return "Choose a product that is on sale.";
            if (RetailRules.IsLoose(product.Unit)) return "Offers work only for products sold by the piece or pack.";
            var on = req.IsActive != false;
            if (on && !product.IsActive) return "Choose a product that is on sale.";
            if (req.Kind == RetailOffer.BuyGet)
            {
                if (req.Buy < 1 || req.Buy > MaxPieces || req.Free is not { } free || free < 1 || free > MaxPieces)
                    return $"Buy and free must each be 1 to {MaxPieces} pieces.";
                return null;
            }
            if (req.Buy < 2 || req.Buy > MaxPieces) return $"A price for many needs 2 to {MaxPieces} pieces.";
            if (req.Price is not { } price || price <= 0) return "Enter the offer price (more than ₹0).";
            if (decimal.Round(price, 2) != price) return "The offer price can have at most 2 decimals.";
            var now = RetailPricing.Money(product.SellingPrice * req.Buy);
            if (on && price >= now) return $"The price for {req.Buy} must be below ₹{now:0.00}, what {req.Buy} cost now.";
            return null;
        }

        private static void Apply(RetailOffer offer, RetailOfferRequest req)
        {
            offer.Name = req.Name!.Trim();
            offer.Kind = req.Kind!;
            offer.RetailProductId = req.ProductId;
            offer.Buy = req.Buy;
            offer.Free = req.Kind == RetailOffer.BuyGet ? req.Free!.Value : 0;
            offer.Price = req.Kind == RetailOffer.Multi ? req.Price : null;
            offer.IsActive = req.IsActive ?? true;
            offer.UpdatedAt = DateTime.UtcNow;
        }

        private static async Task<IResult?> ProblemAsync(AppDbContext db, RetailOfferRequest req, int? id)
        {
            var product = await db.RetailProducts.AsNoTracking().FirstOrDefaultAsync(p => p.Id == req.ProductId);
            var problem = Check(req, product);
            if (problem != null) return Results.BadRequest(new { message = problem });
            if (req.IsActive != false && await db.RetailOffers.AnyAsync(o => o.IsActive && o.RetailProductId == req.ProductId && o.Id != id))
                return Results.Conflict(new { message = $"{product!.Name} already has an offer on. Switch that one off first." });
            return null;
        }

        private static async Task<List<RetailOfferDto>> ListAsync(AppDbContext db, bool all)
        {
            var query = db.RetailOffers.AsNoTracking();
            if (!all) query = query.Where(o => o.IsActive);
            return await query.Join(db.RetailProducts.AsNoTracking(), o => o.RetailProductId, p => p.Id, (o, p) => new { o, p })
                .OrderByDescending(x => x.o.IsActive).ThenBy(x => x.p.Name).ThenBy(x => x.o.Id)
                .Select(x => new RetailOfferDto(x.o.Id, x.o.Name, x.o.Kind, x.p.Id, x.p.Name, x.p.Unit, x.p.SellingPrice,
                    x.o.Buy, x.o.Free, x.o.Price, x.o.IsActive))
                .ToListAsync();
        }

        private static async Task<RetailOfferDto> OneAsync(AppDbContext db, int id) =>
            (await ListAsync(db, true)).First(o => o.Id == id);

        public static IEndpointRouteBuilder MapRetailOfferEndpoints(this IEndpointRouteBuilder app)
        {
            var offers = app.MapGroup("/api/retail/offers").WithTags("Retail").RequireCapability(Capabilities.Retail);

            offers.MapGet("", async (bool? all, AppDbContext db, ClaimsPrincipal user) =>
            {
                var keeper = user.IsInRole("admin") || user.IsInRole("manager");
                return Results.Ok(await ListAsync(db, all == true && keeper));
            }).RequireAuthorization(p => p.RequireRole(Sellers)).WithName("ListRetailOffers").WithSummary("Grocery offers (cashiers see only the ones that are on)");

            offers.MapPost("", async (RetailOfferRequest req, AppDbContext db) =>
            {
                var problem = await ProblemAsync(db, req, null);
                if (problem != null) return problem;
                var offer = new RetailOffer();
                Apply(offer, req);
                db.RetailOffers.Add(offer);
                await db.SaveChangesAsync();
                return Results.Created($"/api/retail/offers/{offer.Id}", await OneAsync(db, offer.Id));
            }).RequireAuthorization(p => p.RequireRole(Keepers)).WithName("AddRetailOffer").WithSummary("Add an offer on one product");

            offers.MapPut("/{id:int}", async (int id, RetailOfferRequest req, AppDbContext db) =>
            {
                var offer = await db.RetailOffers.FirstOrDefaultAsync(o => o.Id == id);
                if (offer == null) return Results.NotFound();
                var problem = await ProblemAsync(db, req, id);
                if (problem != null) return problem;
                Apply(offer, req);
                await db.SaveChangesAsync();
                return Results.Ok(await OneAsync(db, id));
            }).RequireAuthorization(p => p.RequireRole(Keepers)).WithName("UpdateRetailOffer").WithSummary("Change or switch off an offer");

            return app;
        }
    }
}
