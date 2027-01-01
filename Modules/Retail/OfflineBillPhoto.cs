using System;
using System.Threading;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using POSSystem.Data;
using POSSystem.Integrations;

namespace POSSystem.Retail
{
    // OFFA20e (owner, 29 Dec 2026): a supplier's bill from photos in the offline Android app. Its shop is only in the phone, so nobody signs in: the
    // app sends the photos and gets the lines back; the products of the shop are found on the phone. Nothing is saved. Limits as for its menu scan.
    public static class OfflineBillPhoto
    {
        public const string Address = "/api/offline-app/bill-scan";
        public const int PerPhone = 10;
        public const int PerAddress = 30;
        public const int DefaultPerDay = 100;

        public static IEndpointRouteBuilder MapOfflineBillPhoto(this IEndpointRouteBuilder app)
        {
            app.MapPost(Address, async (HttpContext http, IBillPhotoReader reader, IMemoryCache cache, IConfiguration config, CancellationToken ct) =>
            {
                var phone = http.Request.Query["phone"].ToString();
                if (!OfflineApp.IsPhone(phone)) return RetailBillPhotoEndpoints.Problem("Update the app and try again.");
                var (photos, wrong) = await RetailBillPhotoEndpoints.ReadPhotosAsync(http.Request, ct);
                if (photos == null) return RetailBillPhotoEndpoints.Problem(wrong!);

                var perDay = int.TryParse(config["OfflineApp:BillScansPerDay"], out var d) && d >= 0 ? d : DefaultPerDay;
                (string Key, int Most)[] limits =
                {
                    (OfflineApp.Today("bill:phone:" + phone), PerPhone), (OfflineApp.Today("bill:ip:" + http.Connection.RemoteIpAddress), PerAddress), (OfflineApp.Today("bill:all"), perDay)
                };
                if (!OfflineApp.Take(cache, limits)) return RetailBillPhotoEndpoints.Problem("No more bills can be read today. Try again tomorrow, or type the bill.", StatusCodes.Status429TooManyRequests);
                try
                {
                    var bill = await reader.ReadAsync(photos, ct);
                    if (bill.Lines.Count == 0) return RetailBillPhotoEndpoints.Problem(RetailBillPhotoEndpoints.NothingFound, StatusCodes.Status422UnprocessableEntity);
                    return Results.Ok(new { bill.Supplier, bill.Gstin, bill.BillNo, bill.BillDate, bill.Total, bill.Lines, LeftToday = Math.Max(0, PerPhone - cache.Get<int>(limits[0].Key)) });
                }
                catch (PhotoReadException e)
                {
                    if (e.NotSetUp) OfflineApp.GiveBack(cache, limits);
                    return RetailBillPhotoEndpoints.Problem(e.Message, e.NotSetUp ? StatusCodes.Status503ServiceUnavailable : StatusCodes.Status502BadGateway);
                }
            }).AllowAnonymous().DisableAntiforgery().RequireCors(OfflineApp.Cors).RequireRateLimiting(RateLimits.Login).WithTags("Offline app")
              .WithName("ReadSupplierBillPhotoOfflineApp").WithSummary("For the offline Android app: read a supplier's bill from 1 to 4 photos (nothing is saved)");
            return app;
        }
    }
}
