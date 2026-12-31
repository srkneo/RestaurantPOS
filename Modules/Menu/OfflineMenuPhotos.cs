using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Caching.Memory;
using POSSystem.Data;

namespace POSSystem.Menu
{
    public record OfflinePhotoDto(string File, string Credit, string CreditUrl);

    // OFFA20a: "Search a photo" in the offline Android app. The app sends the word that was typed and gets the photos of Pixabay back; the photo that
    // the owner chooses is kept in the phone. Nothing about the shop comes along and nothing is saved here. As for the menu scan there is a limit for a
    // phone, a network address and the whole day; an answer that is still in the cache does not count.
    public static class OfflineMenuPhotos
    {
        public const string Address = "/api/offline-app/photos";
        public const int PerPhone = 150;
        public const int PerAddress = 500;
        public const int PerDay = 5000;

        public static WebApplication MapOfflineMenuPhotos(this WebApplication app)
        {
            app.MapGet(Address, (string? q, string? phone, HttpContext http, IPixabayClient pixabay, IMemoryCache cache, CancellationToken ct) =>
            {
                var word = (q ?? "").Trim();
                if (word.Length is < 2 or > 60) return Task.FromResult(Say(400, "Enter 2 to 60 characters to search photos."));
                var known = PixabayPhotoEndpoints.CacheKey(word);
                if (OfflineApp.IsPhone(phone) && cache.TryGetValue(known, out IReadOnlyList<PixabayHitDto>? hits) && hits != null) return Task.FromResult(Results.Ok(hits));
                return Ask(http, phone, pixabay, cache, async () =>
                {
                    var found = await pixabay.SearchAsync(word, ct);
                    cache.Set(known, found, TimeSpan.FromHours(24));
                    return Results.Ok(found);
                });
            }).ForTheApp("SearchPhotosOfflineApp", "For the offline Android app: search stock food photos");

            app.MapGet(Address + "/{id:int}", (int id, string? phone, HttpContext http, IPixabayClient pixabay, IMemoryCache cache, CancellationToken ct) =>
                id <= 0 ? Task.FromResult(Say(400, "Choose a photo first.")) : Ask(http, phone, pixabay, cache, async () =>
                {
                    var photo = await pixabay.DownloadByIdAsync(id, ct);
                    return Results.Ok(new OfflinePhotoDto(Convert.ToBase64String(photo.Bytes), photo.Credit, photo.CreditUrl));
                })).ForTheApp("PickPhotoOfflineApp", "For the offline Android app: one stock photo with the name of its maker");
            return app;
        }

        private static async Task<IResult> Ask(HttpContext http, string? phone, IPixabayClient pixabay, IMemoryCache cache, Func<Task<IResult>> answer)
        {
            if (!pixabay.IsConfigured) return Results.Json(new { code = "photos-not-set-up", message = "Photo search is not set up yet." }, statusCode: 409);
            if (!OfflineApp.IsPhone(phone)) return Say(400, "Update the app and try again.");
            if (!OfflineApp.Take(cache, (OfflineApp.Today("photo:phone:" + phone), PerPhone), (OfflineApp.Today("photo:ip:" + http.Connection.RemoteIpAddress), PerAddress), (OfflineApp.Today("photo:all"), PerDay)))
                return Say(429, "No more photo searches today. Try again tomorrow, or upload a photo.");
            try
            {
                return await answer();
            }
            catch (PixabayUpstreamException ex)
            {
                return Say(ex.StatusCode, ex.Message);
            }
        }

        private static IResult Say(int status, string message) => Results.Json(new { message }, statusCode: status);

        private static void ForTheApp(this RouteHandlerBuilder route, string name, string summary) =>
            route.AllowAnonymous().RequireCors(OfflineApp.Cors).RequireRateLimiting(RateLimits.PhotoSearch).WithTags("Offline app").WithName(name).WithSummary(summary);
    }
}
