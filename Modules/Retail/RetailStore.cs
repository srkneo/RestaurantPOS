using System;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Platform;
using QRCoder;

namespace POSSystem.Retail
{
    // P6-03a: UpiReady says the owner has a UPI ID under Billing settings, so the customer screen can show a UPI QR.
    public record RetailStoreDto(string ShopName, string? OutletName, string? Address, string? Phone, string? Gstin, string? Header, string? Footer,
        bool UpiReady = false);

    // RTL04 (Mahesh, 15 Dec 2026): the shop details printed at the top of a grocery bill (name, address, phone, GSTIN),
    // from the business and outlet the owner filled in under Store.
    public static class RetailStoreEndpoints
    {
        private static readonly string[] Sellers = { "admin", "manager", "cashier" };
        public const decimal MaxUpiAmount = 1_000_000m;

        // P6-03a (Mahesh, 15 Dec 2026): a upi:// pay link any UPI app reads from a QR code. Retail builds its own link:
        // Billing's types are for restaurants only.
        public static string UpiLink(string upiId, string payee, decimal amount, string note) =>
            "upi://pay?pa=" + upiId.Trim() +
            "&pn=" + Uri.EscapeDataString(payee) +
            "&am=" + amount.ToString("0.00", CultureInfo.InvariantCulture) +
            "&cu=INR" +
            "&tn=" + Uri.EscapeDataString(note);

        public static string? CheckUpiAmount(decimal? amount)
        {
            if (amount is not { } value || value <= 0 || value > MaxUpiAmount) return "Send the amount to pay by UPI (more than ₹0, at most ₹10,00,000).";
            if (decimal.Round(value, 2) != value) return "Use at most 2 decimals in the amount.";
            return null;
        }

        // The shop details of the current store, for the counter and for the bill behind a link.
        public static async Task<RetailStoreDto> ReadAsync(AppDbContext db)
        {
            var tenant = await db.Tenants.AsNoTracking().Where(x => x.Id == db.CurrentTenantId).Select(x => x.Name).FirstOrDefaultAsync();
            var outlet = await db.Outlets.AsNoTracking()
                .FirstOrDefaultAsync(o => o.Id == db.CurrentOutletId && o.TenantId == db.CurrentTenantId);
            var upiReady = !string.IsNullOrWhiteSpace(outlet?.GetSettings().UpiId);
            return new RetailStoreDto(tenant ?? string.Empty, outlet?.Name, outlet?.Address, outlet?.Phone, outlet?.Gstin,
                outlet?.ReceiptHeader, outlet?.ReceiptFooter, upiReady);
        }

        private static string Short(string text, int max) => text.Length <= max ? text : text[..max];

        public static IEndpointRouteBuilder MapRetailStoreEndpoints(this IEndpointRouteBuilder app)
        {
            app.MapGet("/api/retail/store", async (AppDbContext db) => Results.Ok(await ReadAsync(db)))
                .RequireAuthorization(p => p.RequireRole(Sellers)).RequireCapability(Capabilities.Retail)
                .WithTags("Retail").WithName("GetRetailStore").WithSummary("Shop details for the top of a grocery bill");

            // P6-03a: the UPI QR for the amount the customer pays by UPI, shown on the customer screen at the counter.
            app.MapGet("/api/retail/store/upi-qr.svg", async (decimal? amount, AppDbContext db) =>
            {
                var problem = CheckUpiAmount(amount);
                if (problem != null) return Results.BadRequest(new { message = problem });
                var tenant = await db.Tenants.AsNoTracking().Where(x => x.Id == db.CurrentTenantId).Select(x => x.Name).FirstOrDefaultAsync();
                var outlet = await db.Outlets.AsNoTracking()
                    .FirstOrDefaultAsync(o => o.Id == db.CurrentOutletId && o.TenantId == db.CurrentTenantId);
                var settings = outlet?.GetSettings();
                if (string.IsNullOrWhiteSpace(settings?.UpiId))
                    return Results.NotFound(new { message = "Add your UPI ID under Billing settings first." });
                var shop = string.IsNullOrWhiteSpace(tenant) ? outlet!.Name : tenant!;
                var payee = string.IsNullOrWhiteSpace(settings.UpiName) ? shop : settings.UpiName!;
                var link = UpiLink(settings.UpiId!, payee, amount!.Value, Short(shop, 50));
                using var generator = new QRCodeGenerator();
                using var data = generator.CreateQrCode(link, QRCodeGenerator.ECCLevel.M);
                return Results.Content(new SvgQRCode(data).GetGraphic(8), "image/svg+xml");
            }).RequireAuthorization(p => p.RequireRole(Sellers)).RequireCapability(Capabilities.Retail)
                .WithTags("Retail").WithName("GetRetailUpiQr").WithSummary("UPI QR (SVG) for an amount paid at the grocery counter");
            return app;
        }
    }
}
