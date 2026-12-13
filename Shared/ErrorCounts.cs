using System;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace POSSystem.Logging
{
    // QA5a: counts of requests and server errors (status 500 and up) since start and over the last hour.
    // The hourly release watch (QA5b) reads them from GET /health/errors after a release and pauses work when errors jump.
    public sealed class ErrorCounter
    {
        private const int Minutes = 60;
        private readonly object _gate = new();
        private readonly long[] _minute = new long[Minutes];
        private readonly int[] _requests = new int[Minutes];
        private readonly int[] _errors = new int[Minutes];
        private long _total;
        private long _totalErrors;

        public static bool IsError(int status) => status >= 500;

        public void Record(int status, DateTime nowUtc)
        {
            var minute = nowUtc.Ticks / TimeSpan.TicksPerMinute;
            var i = (int)(minute % Minutes);
            lock (_gate)
            {
                if (_minute[i] != minute)
                {
                    _minute[i] = minute;
                    _requests[i] = 0;
                    _errors[i] = 0;
                }
                _requests[i]++;
                _total++;
                if (IsError(status))
                {
                    _errors[i]++;
                    _totalErrors++;
                }
            }
        }

        public (long Requests, long Errors, int LastHourRequests, int LastHourErrors) Snapshot(DateTime nowUtc)
        {
            var now = nowUtc.Ticks / TimeSpan.TicksPerMinute;
            lock (_gate)
            {
                int requests = 0, errors = 0;
                for (var i = 0; i < Minutes; i++)
                {
                    var age = now - _minute[i];
                    if (age < 0 || age >= Minutes) continue;
                    requests += _requests[i];
                    errors += _errors[i];
                }
                return (_total, _totalErrors, requests, errors);
            }
        }
    }

    public static class ErrorCounts
    {
        public record ErrorCountsDto(string Version, DateTime StartedAtUtc, long UptimeSeconds, long Requests, long Errors, int LastHourRequests, int LastHourErrors);

        // Health checks and the live order hub are not counted: the watch itself must not change the numbers.
        public static bool Counted(PathString path) =>
            !path.StartsWithSegments("/health") && !path.StartsWithSegments("/orderHub");

        // Runs outside the exception handler, so a crash that the handler turns into a 500 is counted as an error.
        public static async Task Count(HttpContext context, Func<Task> next, ErrorCounter counter, DateTime? nowUtc = null)
        {
            if (!Counted(context.Request.Path))
            {
                await next();
                return;
            }
            try
            {
                await next();
            }
            catch
            {
                counter.Record(StatusCodes.Status500InternalServerError, nowUtc ?? DateTime.UtcNow);
                throw;
            }
            counter.Record(context.Response.StatusCode, nowUtc ?? DateTime.UtcNow);
        }

        public static WebApplication UseErrorCounts(this WebApplication app)
        {
            var counter = app.Services.GetRequiredService<ErrorCounter>();
            app.Use((context, next) => Count(context, () => next(context), counter));
            return app;
        }

        public static WebApplication MapErrorCountEndpoints(this WebApplication app)
        {
            app.MapGet("/health/errors", (IConfiguration config, ErrorCounter counter) =>
            {
                var version = Diagnostics.Version(config);
                var (requests, errors, hourRequests, hourErrors) = counter.Snapshot(DateTime.UtcNow);
                return Results.Ok(new ErrorCountsDto(version.Version, version.StartedAtUtc, version.UptimeSeconds, requests, errors, hourRequests, hourErrors));
            })
                .AllowAnonymous()
                .WithTags("About")
                .WithName("GetErrorCounts")
                .WithSummary("Requests and server errors since start and in the last hour, for the release watch (counts only, no paths or messages)");
            return app;
        }
    }
}
