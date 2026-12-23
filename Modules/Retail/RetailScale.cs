using System;
using System.Linq;
using System.Security.Claims;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Platform;

namespace POSSystem.Retail
{
    // P6-04a (Mahesh, 15 Dec 2026): what a weighing scale's label gives the counter: the product, the kg to bill and, when the
    // label carries a price, that price.
    public record RetailScaleDto(RetailProductDto Product, decimal Quantity, decimal? LabelAmount);

    // A weighing scale prints a 13-digit EAN label for a loose item: two digits the shop picks (20 to 29, codes kept for
    // in-store use), the item's PLU in 5 digits, the weight in grams or the price in paise in 5 digits, and a check digit.
    // Example with start 21, PLU 101, 750 g: 21 00101 00750 and the check digit.
    public static class RetailScale
    {
        public const string Weight = "weight";
        public const string Price = "price";
        public const string DefaultPrefix = "21";
        private static readonly string[] Sellers = { "admin", "manager", "cashier" };

        public static string PrefixOf(RetailSetting s) => string.IsNullOrEmpty(s.ScalePrefix) ? DefaultPrefix : s.ScalePrefix;
        public static string ValueOf(RetailSetting s) => s.ScaleValue == Price ? Price : Weight;
        public static bool ValidPrefix(string? prefix) => prefix is { Length: 2 } && prefix[0] == '2' && char.IsAsciiDigit(prefix[1]);

        public record RetailScaleLabel(int Plu, int Value);

        // The PLU and the value of a code shaped like this shop's scale label (13 digits, the shop's start), or null.
        // The check digit is checked separately.
        public static RetailScaleLabel? Read(string code, string prefix)
        {
            if (code.Length != 13 || !code.All(char.IsAsciiDigit) || !code.StartsWith(prefix, StringComparison.Ordinal)) return null;
            return new RetailScaleLabel(int.Parse(code.Substring(2, 5)), int.Parse(code.Substring(7, 5)));
        }

        // The label a scale would print (used by tests and the owner's example).
        public static string Make(string prefix, int plu, int value)
        {
            var body = prefix + plu.ToString("D5") + value.ToString("D5");
            var sum = 0;
            for (var i = 0; i < 12; i++) sum += (body[i] - '0') * (i % 2 == 0 ? 1 : 3);
            return body + (char)('0' + (10 - sum % 10) % 10);
        }

        private static IResult Problem(string message) => Results.BadRequest(new { message });

        public static IEndpointRouteBuilder MapRetailScaleEndpoints(this IEndpointRouteBuilder app)
        {
            var group = app.MapGroup("/api/retail/products/scale").WithTags("Retail").RequireCapability(Capabilities.Retail);

            group.MapGet("/{code}", async (string code, AppDbContext db, ClaimsPrincipal user) =>
            {
                var settings = await RetailSettingsStore.GetAsync(db);
                if (!settings.ScaleLabels)
                    return Results.NotFound(new { message = "Scale labels are switched off. The owner can switch them on under Grocery products." });
                var raw = RetailRules.NormalizeCode(code);
                var prefix = PrefixOf(settings);
                var label = Read(raw, prefix);
                if (label == null) return Problem($"This is not a scale label for this shop. Scale labels have 13 digits and start with {prefix}.");
                if (!RetailRules.ValidEan13(raw)) return Problem("This scale label's barcode is damaged. Check the last digit, or type the PLU and the weight.");
                if (label.Plu == 0) return Problem("This scale label has no PLU.");
                var product = await db.RetailProducts.Include(p => p.Barcodes).FirstOrDefaultAsync(p => p.IsActive && p.Plu == label.Plu);
                if (product == null)
                    return Results.NotFound(new { message = $"No product has PLU {label.Plu}. Add the PLU to the product under Grocery products." });
                if (product.Unit != "kg") return Problem($"{product.Name} is sold by {product.Unit}, not by kg, so it can't come from a scale label.");
                if (label.Value == 0) return Problem("This scale label shows no weight or price.");

                // P6-05a: the owner's price rule that lowers this product's price today, if any.
                var rule = (await RetailPriceRules.ForAsync(db, new[] { product })).GetValueOrDefault(product.Id);
                decimal quantity;
                decimal? labelAmount = null;
                if (ValueOf(settings) == Weight)
                {
                    quantity = label.Value / 1000m;
                }
                else
                {
                    labelAmount = label.Value / 100m;
                    // The bill prices the kg at today's price, so the line can differ from the label by a paisa or two.
                    // P6-05a: today's price includes the owner's price rules.
                    quantity = Math.Round(labelAmount.Value / (rule?.Price ?? product.SellingPrice), 3, MidpointRounding.AwayFromZero);
                    if (quantity <= 0) return Problem($"The price on this label is too small for {product.Name}.");
                }
                var withCost = user.IsInRole("admin") || user.IsInRole("manager");
                return Results.Ok(new RetailScaleDto(RetailProductEndpoints.ToDto(product, withCost, rule), quantity, labelAmount));
            }).RequireAuthorization(p => p.RequireRole(Sellers)).WithName("GetRetailScaleLabel").WithSummary("The product and kg for a weighing scale's barcode");

            return app;
        }
    }
}
