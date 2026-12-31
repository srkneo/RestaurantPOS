using System;
using System.Linq;
using System.Threading;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using POSSystem.Data;

namespace POSSystem.Menu
{
    // SCANOFF1 (owner, 29 Dec 2026): "Menu from a photo" in the offline Android app. Its shop is only in the phone, so nobody signs in here: the app
    // sends the photos and gets the dishes back. Nothing is saved, neither the photos nor the dishes. Because everybody can reach this address and
    // Google limits the reader, there is a limit for a phone, for a network address and for the whole day, so that the online shops always have theirs.
    public static class OfflineMenuScan
    {
        public const string Address = "/api/offline-app/menu-scan";
        public const string AppOrigin = OfflineApp.Origin;
        public const string PhoneQuery = "phone";
        public const int PerPhone = 5;
        public const int PerAddress = 20;
        public const int DefaultPerDay = 100;

        public static WebApplication MapOfflineMenuScan(this WebApplication app)
        {
            app.MapOfflineMenuPhotos();
            app.MapPost(Address, async (HttpContext http, IMenuReader reader, IMemoryCache cache, IConfiguration config, CancellationToken ct) =>
            {
                var phone = http.Request.Query[PhoneQuery].ToString();
                if (!OfflineApp.IsPhone(phone)) return MenuImportEndpoints.Problem("photos", "Update the app and try again.");
                var (photos, wrong) = await MenuImportEndpoints.ReadPhotos(http.Request, ct);
                if (photos == null) return MenuImportEndpoints.Problem("photos", wrong);

                var perDay = int.TryParse(config["OfflineApp:MenuScansPerDay"], out var d) && d >= 0 ? d : DefaultPerDay;
                (string Key, int Most)[] limits =
                {
                    (OfflineApp.Today("scan:phone:" + phone), PerPhone), (OfflineApp.Today("scan:ip:" + http.Connection.RemoteIpAddress), PerAddress), (OfflineApp.Today("scan:all"), perDay)
                };
                if (!OfflineApp.Take(cache, limits))
                    return Results.Problem(statusCode: StatusCodes.Status429TooManyRequests, title: "No more menu scans today. Try again tomorrow, or add items by hand.");
                try
                {
                    var draft = MenuDraftRules.Clean(await reader.ReadAsync(photos, ct));
                    return Results.Ok(new MenuScanResult(draft.Select(i => new ScannedItemDto(i.Category, i.Name, i.Price, i.IsVeg, i.Description, false)).ToList(),
                        Math.Max(0, PerPhone - cache.Get<int>(limits[0].Key))));
                }
                catch (MenuScanUnavailableException ex)
                {
                    OfflineApp.GiveBack(cache, limits);
                    return Results.Problem(statusCode: StatusCodes.Status503ServiceUnavailable, title: ex.Message);
                }
                catch (MenuScanFailedException ex)
                {
                    return Results.Problem(statusCode: StatusCodes.Status502BadGateway, title: ex.Message);
                }
            }).AllowAnonymous().DisableAntiforgery().RequireCors(OfflineApp.Cors).RequireRateLimiting(RateLimits.Login).WithTags("Offline app")
              .WithName("ScanMenuPhotosOfflineApp").WithSummary("For the offline Android app: read dishes from 1-4 photos of a paper menu (nothing is saved)");
            return app;
        }
    }
}
