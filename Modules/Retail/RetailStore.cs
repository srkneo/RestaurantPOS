using System.Linq;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Platform;

namespace POSSystem.Retail
{
    public record RetailStoreDto(string ShopName, string? OutletName, string? Address, string? Phone, string? Gstin, string? Header, string? Footer);

    // RTL04 (Mahesh, 15 Dec 2026): the shop details printed at the top of a grocery bill (name, address, phone, GSTIN),
    // from the business and outlet the owner filled in under Store.
    public static class RetailStoreEndpoints
    {
        private static readonly string[] Sellers = { "admin", "manager", "cashier" };

        public static IEndpointRouteBuilder MapRetailStoreEndpoints(this IEndpointRouteBuilder app)
        {
            app.MapGet("/api/retail/store", async (AppDbContext db) =>
            {
                var tenant = await db.Tenants.AsNoTracking().Where(x => x.Id == db.CurrentTenantId).Select(x => x.Name).FirstOrDefaultAsync();
                var outlet = await db.Outlets.AsNoTracking()
                    .FirstOrDefaultAsync(o => o.Id == db.CurrentOutletId && o.TenantId == db.CurrentTenantId);
                return Results.Ok(new RetailStoreDto(tenant ?? string.Empty, outlet?.Name, outlet?.Address, outlet?.Phone, outlet?.Gstin,
                    outlet?.ReceiptHeader, outlet?.ReceiptFooter));
            }).RequireAuthorization(p => p.RequireRole(Sellers)).RequireCapability(Capabilities.Retail)
                .WithTags("Retail").WithName("GetRetailStore").WithSummary("Shop details for the top of a grocery bill");
            return app;
        }
    }
}
