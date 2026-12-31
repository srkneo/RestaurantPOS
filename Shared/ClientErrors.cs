using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using POSSystem.Data;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

namespace POSSystem.Logging
{
    public record ClientErrorReport(string? Message, string? Stack, string? Url, string? Source, string? Version = null);

    public class ClientErrorClock
    {
        public static readonly ClientErrorClock System = new();
        public virtual DateTimeOffset UtcNow => DateTimeOffset.UtcNow;
    }

    public sealed class ClientErrorDeduplicator
    {
        private static readonly TimeSpan Window = TimeSpan.FromMinutes(10);
        private readonly ClientErrorClock _clock;
        private readonly object _sync = new();
        private readonly Dictionary<string, Bucket> _buckets = new();

        private sealed class Bucket
        {
            public DateTimeOffset WindowStart;
            public int Count;
            public string BaseHeadline = "";
            public string FramesSuffix = "";
        }

        public ClientErrorDeduplicator(ClientErrorClock clock)
        {
            _clock = clock;
        }

        public (bool LogNow, List<string> ExpiredSummaries) Record(string message, string firstFrame, string baseHeadline, string framesSuffix)
        {
            var now = _clock.UtcNow;
            var key = $"{message}\n{firstFrame}";
            var expiredSummaries = new List<string>();
            var logNow = false;

            lock (_sync)
            {
                var expiredKeys = _buckets
                    .Where(kv => now - kv.Value.WindowStart >= Window)
                    .Select(kv => kv.Key)
                    .ToList();

                foreach (var k in expiredKeys)
                {
                    var old = _buckets[k];
                    _buckets.Remove(k);
                    if (old.Count > 1)
                        expiredSummaries.Add($"{old.BaseHeadline} (seen {old.Count} times){old.FramesSuffix}");
                }

                if (_buckets.TryGetValue(key, out var active))
                {
                    active.Count++;
                }
                else
                {
                    _buckets[key] = new Bucket
                    {
                        WindowStart = now,
                        Count = 1,
                        BaseHeadline = baseHeadline,
                        FramesSuffix = framesSuffix
                    };
                    logNow = true;
                }
            }

            return (logNow, expiredSummaries);
        }
    }

    // OB2 / BUGFIX1d2: the browser reports uncaught/React errors here at Error level (after noise filtering & 10-minute dedup).
    // No sign-in needed (errors on the login and guest pages count too), limited per network address, small bodies only.
    public static class ClientErrors
    {
        public const int MaxMessage = 500;
        public const int MaxStack = 4000;
        public const int MaxUrl = 300;
        public const int MaxSource = 40;
        public const int MaxVersion = 30;
        public const string OfflineAppAddress = "/api/offline-app/errors";

        private static readonly string[] ChunkLoadPatterns =
        {
            "Failed to fetch dynamically imported module",
            "Loading chunk",
            "Importing a module script failed"
        };

        private static readonly string[] ExtensionSchemes =
        {
            "chrome-extension://",
            "moz-extension://",
            "safari-extension://"
        };

        // Cuts to length and removes control characters, so a report cannot fake extra log lines.
        public static string Cut(string? s, int max, bool keepNewLines = false)
        {
            if (string.IsNullOrEmpty(s)) return "";
            var sb = new StringBuilder(Math.Min(s.Length, max));
            foreach (var ch in s)
            {
                if (sb.Length >= max) break;
                if (ch == '\n' && keepNewLines) sb.Append('\n');
                else if (char.IsControl(ch)) sb.Append(' ');
                else sb.Append(ch);
            }
            return sb.ToString();
        }

        public static string SanitizePath(string? rawUrl)
        {
            if (string.IsNullOrWhiteSpace(rawUrl)) return "";
            var cleaned = Cut(rawUrl, 1000).Trim();
            var cutIdx = cleaned.IndexOfAny(new[] { '?', '#' });
            if (cutIdx >= 0) cleaned = cleaned[..cutIdx];
            if (Uri.TryCreate(cleaned, UriKind.Absolute, out var abs))
                cleaned = abs.AbsolutePath;
            return Cut(cleaned, MaxUrl);
        }

        public static string FormatVersion(string? rawVersion)
        {
            var v = Cut(rawVersion, MaxVersion).Trim();
            if (string.IsNullOrEmpty(v)) return "";
            if (v.StartsWith("v", StringComparison.OrdinalIgnoreCase)) return v;
            return char.IsDigit(v[0]) ? Cut("v" + v, MaxVersion) : v;
        }

        public static List<string> ExtractStackFrames(string? stack, int maxFrames = 5)
        {
            var cleaned = Cut(stack, MaxStack, keepNewLines: true);
            if (string.IsNullOrWhiteSpace(cleaned)) return new List<string>();

            var lines = cleaned.Split('\n')
                .Select(l => l.Trim())
                .Where(l => !string.IsNullOrWhiteSpace(l))
                .ToList();

            var frameLines = lines.Where(IsFrameLine).ToList();
            var source = frameLines.Count > 0 ? frameLines : lines;
            return source.Take(maxFrames).Select(l => Cut(l, 300)).ToList();
        }

        private static bool IsFrameLine(string line) =>
            line.StartsWith("at ", StringComparison.Ordinal)
            || line.Contains("://", StringComparison.Ordinal)
            || line.Contains("@", StringComparison.Ordinal)
            || line.Contains(".js", StringComparison.OrdinalIgnoreCase)
            || line.Contains(".jsx", StringComparison.OrdinalIgnoreCase);

        public static bool IsNoise(string message, IReadOnlyList<string> frames)
        {
            if (message.Contains("ResizeObserver loop", StringComparison.OrdinalIgnoreCase))
                return true;

            if (ChunkLoadPatterns.Any(p => message.Contains(p, StringComparison.OrdinalIgnoreCase)))
                return true;

            if (frames.Count == 0 && message.Contains("Script error", StringComparison.OrdinalIgnoreCase))
                return true;

            if (frames.Count > 0 && frames.All(f => ExtensionSchemes.Any(ext => f.Contains(ext, StringComparison.OrdinalIgnoreCase))))
                return true;

            return false;
        }

        public static WebApplication MapClientErrorEndpoints(this WebApplication app)
        {
            var clock = app.Services.GetService<ClientErrorClock>() ?? ClientErrorClock.System;
            var dedup = new ClientErrorDeduplicator(clock);

            IResult Log(ClientErrorReport report, ILoggerFactory loggers)
            {
                if (string.IsNullOrWhiteSpace(report.Message)) return Results.BadRequest();

                var cleanMsg = Cut(report.Message, MaxMessage).Trim();
                var frames = ExtractStackFrames(report.Stack, maxFrames: 5);
                if (IsNoise(cleanMsg, frames)) return Results.NoContent();

                var cleanUrl = SanitizePath(report.Url);
                var cleanSource = Cut(report.Source, MaxSource).Trim();
                if (string.IsNullOrEmpty(cleanSource)) cleanSource = "error";
                var ver = FormatVersion(report.Version);
                var verPart = string.IsNullOrEmpty(ver) ? "" : " " + ver;

                var baseHeadline = $"{cleanMsg} on {cleanUrl} ({cleanSource}){verPart}";
                var framesSuffix = frames.Count > 0 ? "\n  " + string.Join("\n  ", frames) : "";
                var firstFrame = frames.Count > 0 ? frames[0] : "";

                var (logNow, expiredSummaries) = dedup.Record(cleanMsg, firstFrame, baseHeadline, framesSuffix);
                var log = loggers.CreateLogger("BrowserErrors");
                foreach (var summary in expiredSummaries)
                    log.LogError("{BrowserError}", summary);
                if (logNow)
                    log.LogError("{BrowserError}", baseHeadline + framesSuffix);

                return Results.NoContent();
            }

            RouteHandlerBuilder Open(RouteHandlerBuilder call, string name, string summary) => call
                .AllowAnonymous()
                .RequireRateLimiting(RateLimits.Qr)
                .WithMetadata(new Microsoft.AspNetCore.Mvc.RequestSizeLimitAttribute(16 * 1024))
                .WithName(name)
                .WithSummary(summary);

            Open(app.MapPost("/api/client-errors", Log), "ReportClientError", "Browser error report (noise filtered, logged at Error for alerts)");
            // OFFA20a: the offline Android app tells the same: the error, the page and the version, never anything of the shop.
            Open(app.MapPost(OfflineAppAddress, Log), "ReportOfflineAppError", "Error report of the offline Android app").RequireCors(OfflineApp.Cors);
            return app;
        }
    }
}
