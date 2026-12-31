using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Menu
{
    public record PixabayHitDto(int Id, string Thumb, string User, string PageUrl);
    public record PickPixabayPhotoRequest(int PhotoId);

    public sealed class PixabayUpstreamException : Exception
    {
        public int StatusCode { get; }
        public PixabayUpstreamException(int statusCode, string message) : base(message) => StatusCode = statusCode;
    }

    public sealed record PixabayPickedPhoto(string ContentType, byte[] Bytes, string Credit, string CreditUrl);

    public interface IPixabayClient
    {
        bool IsConfigured { get; }
        Task<IReadOnlyList<PixabayHitDto>> SearchAsync(string query, CancellationToken ct);
        Task<PixabayPickedPhoto> DownloadByIdAsync(int photoId, CancellationToken ct);
    }

    // Pixabay stock photo client (IMG1b). API key stays server-side and is redacted from all logs.
    public sealed class PixabayClient : IPixabayClient
    {
        private static readonly Regex KeyRegex = new(@"key=[^&\s]+", RegexOptions.Compiled | RegexOptions.IgnoreCase);
        private readonly HttpClient _http;
        private readonly string? _apiKey;
        private readonly ILogger<PixabayClient> _log;

        public PixabayClient(HttpClient http, IConfiguration config, ILogger<PixabayClient> log)
        {
            _http = http;
            _apiKey = config["Pixabay:ApiKey"]?.Trim();
            _log = log;
        }

        public bool IsConfigured => !string.IsNullOrWhiteSpace(_apiKey);

        public static string Redact(string text) => KeyRegex.Replace(text, "key=REDACTED");

        public async Task<IReadOnlyList<PixabayHitDto>> SearchAsync(string query, CancellationToken ct)
        {
            var url = $"https://pixabay.com/api/?key={Uri.EscapeDataString(_apiKey!)}&q={Uri.EscapeDataString(query + " food")}&image_type=photo&safesearch=true&per_page=12";
            using var res = await SendSafeAsync(url, ct);
            await EnsureUpstreamOkAsync(res, url, ct);

            await using var stream = await res.Content.ReadAsStreamAsync(ct);
            using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
            if (!doc.RootElement.TryGetProperty("hits", out var hitsEl) || hitsEl.ValueKind != JsonValueKind.Array)
                return Array.Empty<PixabayHitDto>();

            var list = new List<PixabayHitDto>();
            foreach (var hit in hitsEl.EnumerateArray())
            {
                if (!hit.TryGetProperty("id", out var idEl) || !idEl.TryGetInt32(out var id)) continue;
                var thumb = hit.TryGetProperty("previewURL", out var tEl) ? tEl.GetString() : null;
                var user = hit.TryGetProperty("user", out var uEl) ? uEl.GetString() : null;
                var pageUrl = hit.TryGetProperty("pageURL", out var pEl) ? pEl.GetString() : null;
                if (string.IsNullOrWhiteSpace(thumb) || string.IsNullOrWhiteSpace(user) || string.IsNullOrWhiteSpace(pageUrl)) continue;
                list.Add(new PixabayHitDto(id, thumb, user, pageUrl));
            }
            return list;
        }

        public async Task<PixabayPickedPhoto> DownloadByIdAsync(int photoId, CancellationToken ct)
        {
            var metaUrl = $"https://pixabay.com/api/?key={Uri.EscapeDataString(_apiKey!)}&id={photoId}";
            using var metaRes = await SendSafeAsync(metaUrl, ct);
            await EnsureUpstreamOkAsync(metaRes, metaUrl, ct);

            await using var metaStream = await metaRes.Content.ReadAsStreamAsync(ct);
            using var doc = await JsonDocument.ParseAsync(metaStream, cancellationToken: ct);
            if (!doc.RootElement.TryGetProperty("hits", out var hitsEl) || hitsEl.ValueKind != JsonValueKind.Array)
                throw new PixabayUpstreamException(400, "That photo is no longer available.");

            JsonElement? firstHit = null;
            foreach (var h in hitsEl.EnumerateArray()) { firstHit = h; break; }
            if (firstHit is not JsonElement hit)
                throw new PixabayUpstreamException(400, "That photo is no longer available.");

            var imgUrl = hit.TryGetProperty("webformatURL", out var wEl) ? wEl.GetString() : null;
            var user = hit.TryGetProperty("user", out var uEl) ? uEl.GetString() : "Pixabay";
            var pageUrl = hit.TryGetProperty("pageURL", out var pEl) ? pEl.GetString() : "https://pixabay.com/";

            if (!Uri.TryCreate(imgUrl, UriKind.Absolute, out var uri)
                || uri.Scheme != Uri.UriSchemeHttps
                || (!uri.Host.Equals("pixabay.com", StringComparison.OrdinalIgnoreCase)
                    && !uri.Host.Equals("cdn.pixabay.com", StringComparison.OrdinalIgnoreCase)))
            {
                throw new PixabayUpstreamException(400, "That photo cannot be used. Choose another one or upload your own.");
            }

            using var imgRes = await SendSafeAsync(imgUrl, ct);
            await EnsureUpstreamOkAsync(imgRes, imgUrl, ct);

            var bytes = await imgRes.Content.ReadAsByteArrayAsync(ct);
            if (bytes.Length == 0 || bytes.Length > MenuPhotos.MaxPhotoBytes)
                throw new PixabayUpstreamException(400, "That photo is too big. Choose another one or upload your own.");

            var contentType = MenuPhotos.DetectImageType(bytes);
            if (contentType == null)
                throw new PixabayUpstreamException(400, "That photo is too big. Choose another one or upload your own.");

            var safeUser = (user ?? "Pixabay").Trim();
            if (safeUser.Length > 80) safeUser = safeUser[..80];
            var credit = $"Image by {safeUser} on Pixabay";
            var creditUrl = (pageUrl ?? "https://pixabay.com/").Trim();
            if (creditUrl.Length > 300) creditUrl = creditUrl[..300];
            return new PixabayPickedPhoto(contentType, bytes, credit, creditUrl);
        }

        private async Task<HttpResponseMessage> SendSafeAsync(string url, CancellationToken ct)
        {
            try
            {
                return await _http.GetAsync(url, ct);
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
            {
                _log.LogWarning("Pixabay request failed for {Url}: {Error}", Redact(url), Redact(ex.Message));
                throw new PixabayUpstreamException(502, "Photo search is not available right now. Try again or upload a photo.");
            }
        }

        private Task EnsureUpstreamOkAsync(HttpResponseMessage res, string url, CancellationToken ct)
        {
            if (res.IsSuccessStatusCode) return Task.CompletedTask;
            if (res.StatusCode == HttpStatusCode.TooManyRequests)
            {
                _log.LogWarning("Pixabay returned 429 for {Url}", Redact(url));
                throw new PixabayUpstreamException(503, "Too many photo searches right now. Try again in a minute.");
            }
            _log.LogWarning("Pixabay returned {Status} for {Url}", (int)res.StatusCode, Redact(url));
            throw new PixabayUpstreamException(502, "Photo search is not available right now. Try again or upload a photo.");
        }
    }

    public static class PixabayPhotoEndpoints
    {
        public static IServiceCollection AddPixabayPhotos(this IServiceCollection services)
        {
            services.AddHttpClient<IPixabayClient, PixabayClient>(c => c.Timeout = TimeSpan.FromSeconds(15))
                .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
            return services;
        }

        public static string CacheKey(string words) => $"pixabay:search:{words.ToLowerInvariant()}";

        public static WebApplication MapPixabayPhotoEndpoints(this WebApplication app)
        {
            app.MapGet("/api/admin/menu/photo-search", async (string? q, IPixabayClient pixabay, IMemoryCache cache, CancellationToken ct) =>
            {
                if (!pixabay.IsConfigured)
                    return Results.Json(new { code = "photos-not-set-up", message = "Photo search is not set up yet." }, statusCode: 409);

                var trimmed = (q ?? "").Trim();
                if (trimmed.Length < 2 || trimmed.Length > 60)
                    return Results.BadRequest(new { message = "Enter 2 to 60 characters to search photos." });

                var cacheKey = CacheKey(trimmed);
                if (cache.TryGetValue(cacheKey, out IReadOnlyList<PixabayHitDto>? cached) && cached is not null)
                    return Results.Ok(cached);

                try
                {
                    var results = await pixabay.SearchAsync(trimmed, ct);
                    cache.Set(cacheKey, results, TimeSpan.FromHours(24));
                    return Results.Ok(results);
                }
                catch (PixabayUpstreamException ex)
                {
                    return Results.Json(new { message = ex.Message }, statusCode: ex.StatusCode);
                }
            })
                .RequireAuthorization(p => p.RequireRole("admin", "manager"))
                .RequireRateLimiting(RateLimits.PhotoSearch)
                .WithTags("Menu admin")
                .WithName("SearchPixabayPhotos")
                .WithSummary("Search stock food photos via Pixabay (cached 24 hours)");

            app.MapPost("/api/admin/menu/items/{id:int}/photo/pixabay", async (
                int id,
                PickPixabayPhotoRequest req,
                IPixabayClient pixabay,
                AppDbContext db,
                CancellationToken ct) =>
            {
                if (!pixabay.IsConfigured)
                    return Results.Json(new { code = "photos-not-set-up", message = "Photo search is not set up yet." }, statusCode: 409);

                if (req.PhotoId <= 0)
                    return Results.BadRequest(new { message = "Choose a photo first." });

                var item = await db.MenuItems.FirstOrDefaultAsync(m => m.Id == id && !m.IsDeleted && m.OutletId == db.CurrentOutletId, ct);
                if (item == null) return Results.NotFound();

                PixabayPickedPhoto picked;
                try
                {
                    picked = await pixabay.DownloadByIdAsync(req.PhotoId, ct);
                }
                catch (PixabayUpstreamException ex)
                {
                    return Results.Json(new { message = ex.Message }, statusCode: ex.StatusCode);
                }

                var photo = await db.MenuItemPhotos.FirstOrDefaultAsync(p => p.MenuItemId == id, ct);
                var nextTicks = MenuPhotos.NextVersionTicks(photo?.UpdatedAt.Ticks);
                if (photo == null)
                {
                    photo = new MenuItemPhoto
                    {
                        MenuItemId = item.Id,
                        TenantId = item.TenantId,
                        OutletId = item.OutletId,
                    };
                    db.MenuItemPhotos.Add(photo);
                }
                photo.ContentType = picked.ContentType;
                photo.Bytes = picked.Bytes;
                photo.Credit = picked.Credit;
                photo.CreditUrl = picked.CreditUrl;
                photo.UpdatedAt = new DateTime(nextTicks, DateTimeKind.Utc);

                db.AuditLogs.Add(new AuditLog
                {
                    TenantId = db.CurrentTenantId,
                    Action = "Photo changed",
                    EntityType = nameof(MenuItem),
                    EntityId = item.Id.ToString(),
                    Details = JsonSerializer.Serialize(new { item = item.Name, source = "pixabay", picked.Credit }),
                });

                await db.SaveChangesAsync(ct);
                return Results.Ok(new { menuItemId = item.Id, photoVersion = nextTicks, credit = photo.Credit, creditUrl = photo.CreditUrl });
            })
                .RequireAuthorization(p => p.RequireRole("admin", "manager"))
                .WithTags("Menu admin")
                .WithName("PickPixabayMenuItemPhoto")
                .WithSummary("Download and attach a Pixabay stock photo to a menu item");

            return app;
        }
    }
}
