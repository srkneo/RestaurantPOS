using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using POSSystem.Data;

namespace POSSystem.Retail
{
    // OFFA19d (owner, 29 Dec 2026): the name behind a maker's barcode for the offline Android app. Its shop is only in the phone, so nobody signs in; the
    // shared catalog says nothing about any shop. Limits as for its other addresses, so that nobody copies the whole catalog.
    public static class OfflineBarcode
    {
        public const string Address = "/api/offline-app/barcode";
        public const int PerPhone = 1000;
        public const int PerAddress = 2000;
        public const int PerDay = 50000;

        private static IResult Problem(string message, int status) => Results.Json(new { message }, statusCode: status);

        public static IEndpointRouteBuilder MapOfflineBarcode(this IEndpointRouteBuilder app)
        {
            app.MapGet(Address + "/{code}", async (string code, string? phone, HttpContext http, AppDbContext db, IMemoryCache cache) =>
            {
                if (!OfflineApp.IsPhone(phone)) return Problem("Update the app and try again.", StatusCodes.Status400BadRequest);
                var clean = RetailRules.NormalizeCode(code);
                if (!RetailRules.ValidEan13(clean)) return Problem(RetailCatalogEndpoints.OnlyMakers, StatusCodes.Status400BadRequest);
                if (!OfflineApp.Take(cache, (OfflineApp.Today("barcode:phone:" + phone), PerPhone), (OfflineApp.Today("barcode:ip:" + http.Connection.RemoteIpAddress), PerAddress), (OfflineApp.Today("barcode:all"), PerDay)))
                    return Problem("No more barcodes can be looked up today. Type the name.", StatusCodes.Status429TooManyRequests);
                var item = await db.RetailCatalogItems.AsNoTracking().FirstOrDefaultAsync(c => c.Barcode == clean);
                return item == null ? Problem(RetailCatalogEndpoints.NotThere, StatusCodes.Status404NotFound) : Results.Ok(RetailCatalogEndpoints.ToDto(item));
            }).AllowAnonymous().RequireCors(OfflineApp.Cors).RequireRateLimiting(RateLimits.Qr).WithTags("Offline app")
              .WithName("GetCatalogItemOfflineApp").WithSummary("For the offline Android app: the shared catalog's product for a maker's barcode");
            return app;
        }
    }
}
