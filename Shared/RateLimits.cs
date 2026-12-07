using System;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace POSSystem.Data
{
    // Limits against password guessing and runaway screens. Over the limit the answer is 429 Too Many Requests.
    public static class RateLimits
    {
        public const string Login = "login";
        public const int DefaultLoginPerMinute = 10;
        public const int DefaultRequestsPerMinute = 600;
        // Guests ordering by table QR code (no sign-in): 30 requests a minute per network address.
        public const string Qr = "qr";
        public const int DefaultQrPerMinute = 30;
        // Photo search (Pixabay): 30 searches per minute per business.
        public const string PhotoSearch = "photo-search";
        public const int DefaultPhotoSearchPerMinute = 30;

        // Limits can be raised by configuration (RateLimits__LoginPerMinute), e.g. for the E2E test setup only.
        public static IServiceCollection AddPosRateLimits(this IServiceCollection services, IConfiguration config)
        {
            var loginPerMinute = int.TryParse(config["RateLimits:LoginPerMinute"], out var l) && l > 0 ? l : DefaultLoginPerMinute;
            var requestsPerMinute = int.TryParse(config["RateLimits:RequestsPerMinute"], out var r) && r > 0 ? r : DefaultRequestsPerMinute;

            services.AddRateLimiter(o =>
            {
                o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;

                // Sign-in: 10 tries a minute per network address (default).
                var qrPerMinute = int.TryParse(config["RateLimits:QrPerMinute"], out var q) && q > 0 ? q : DefaultQrPerMinute;
                o.AddPolicy(Qr, ctx => RateLimitPartition.GetFixedWindowLimiter(
                    "qr:" + (ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown"),
                    _ => new FixedWindowRateLimiterOptions { PermitLimit = qrPerMinute, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));

                var photoSearchPerMinute = int.TryParse(config["RateLimits:PhotoSearchPerMinute"], out var ps) && ps > 0 ? ps : DefaultPhotoSearchPerMinute;
                o.AddPolicy(PhotoSearch, ctx => RateLimitPartition.GetFixedWindowLimiter(
                    "photo:" + (ctx.User.FindFirst("tenant_id")?.Value ?? ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown"),
                    _ => new FixedWindowRateLimiterOptions { PermitLimit = photoSearchPerMinute, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));

                o.AddPolicy(Login, ctx => RateLimitPartition.GetFixedWindowLimiter(
                    "ip:" + (ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown"),
                    _ => new FixedWindowRateLimiterOptions { PermitLimit = loginPerMinute, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));

                // Everything else: 600 requests (default) a minute per signed-in user, or per address when signed out.
                o.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(ctx => RateLimitPartition.GetFixedWindowLimiter(
                    ctx.User.Identity?.IsAuthenticated == true
                        ? "user:" + ctx.User.Identity.Name
                        : "ip:" + (ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown"),
                    _ => new FixedWindowRateLimiterOptions { PermitLimit = requestsPerMinute, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
            });
            return services;
        }
    }
}
