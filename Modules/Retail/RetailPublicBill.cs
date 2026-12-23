using System;
using System.Globalization;
using System.Security.Cryptography;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Platform;

namespace POSSystem.Retail
{
    public sealed record RetailBillLinkDto(string Token);
    public sealed record RetailPublicBillDto(RetailBillDto Receipt, RetailStoreDto Store);

    // EBILL1 (owner, 23 Dec 2026): the link in the WhatsApp or SMS message of a paid grocery bill, like the one of a restaurant bill. It is
    // signed, opens only that bill without signing in, and shows no customer, cashier or shop-internal data.
    public static class RetailPublicBillEndpoints
    {
        private const string Purpose = "POS.PublicRetailBill.v1";
        private static readonly string[] Sellers = { "admin", "manager", "cashier" };

        public static string TokenFor(IDataProtectionProvider protection, int tenantId, int saleId) =>
            protection.CreateProtector(Purpose).Protect(FormattableString.Invariant($"{tenantId}:{saleId}"));

        private static (int Tenant, int Sale)? Read(IDataProtectionProvider protection, string token)
        {
            if (string.IsNullOrWhiteSpace(token) || token.Length > 400) return null;
            string text;
            try { text = protection.CreateProtector(Purpose).Unprotect(token); }
            catch (Exception e) when (e is CryptographicException or FormatException) { return null; }
            var parts = text.Split(':');
            return parts.Length == 2 && int.TryParse(parts[0], NumberStyles.None, CultureInfo.InvariantCulture, out var tenant)
                && int.TryParse(parts[1], NumberStyles.None, CultureInfo.InvariantCulture, out var sale) ? (tenant, sale) : null;
        }

        public static IEndpointRouteBuilder MapRetailPublicBillEndpoints(this IEndpointRouteBuilder app)
        {
            app.MapGet("/api/retail/sales/{id:int}/link", async (int id, AppDbContext db, IDataProtectionProvider protection) =>
                await db.RetailSales.AnyAsync(s => s.Id == id && s.Status == RetailSale.Paid)
                    ? Results.Ok(new RetailBillLinkDto(TokenFor(protection, db.CurrentTenantId, id))) : Results.NotFound())
                .RequireAuthorization(p => p.RequireRole(Sellers)).RequireCapability(Capabilities.Retail)
                .WithTags("Retail").WithName("GetRetailBillLink").WithSummary("The signed link of a paid grocery bill, for the message to the customer");

            app.MapGet("/api/public/retail-bill/{token}", async (string token, AppDbContext db, TenantStatus tenants, IDataProtectionProvider protection) =>
            {
                if (Read(protection, token) is not { } link || await tenants.IsDisabledAsync(db, link.Tenant)) return Results.NotFound();
                var sale = await db.RetailSales.IgnoreQueryFilters().AsNoTracking().Include(s => s.Lines)
                    .FirstOrDefaultAsync(s => s.Id == link.Sale && s.TenantId == link.Tenant && s.Status == RetailSale.Paid);
                if (sale == null) return Results.NotFound();
                // The shop details of the store that made the bill.
                (db.CurrentTenantId, db.CurrentOutletId) = (sale.TenantId, sale.OutletId);
                var bill = RetailPricing.ToDto(sale) with { CustomerId = null, DiscountId = null, HoldName = null };
                return Results.Ok(new RetailPublicBillDto(bill, await RetailStoreEndpoints.ReadAsync(db)));
            }).AllowAnonymous().RequireRateLimiting(RateLimits.Qr)
                .WithTags("Retail").WithName("GetPublicRetailBill").WithSummary("A paid grocery bill behind its signed link, without signing in");
            return app;
        }
    }
}
