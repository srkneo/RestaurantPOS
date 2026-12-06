using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Reflection;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace POSSystem.Alerts
{
    // Sends server errors to the owner's Telegram: at most one message a minute, up to 10 errors each.
    // Turned on only when Alerts:TelegramToken and Alerts:TelegramChatId are set (environment variables on the server).
    public static class ErrorAlerts
    {
        public static IServiceCollection AddTelegramErrorAlerts(this IServiceCollection services, IConfiguration config)
        {
            var token = config["Alerts:TelegramToken"];
            var chat = config["Alerts:TelegramChatId"];
            if (string.IsNullOrWhiteSpace(token) || string.IsNullOrWhiteSpace(chat)) return services;

            var queue = new ErrorAlertQueue();
            services.AddHttpContextAccessor();
            services.AddSingleton(queue);
            services.AddSingleton<ILoggerProvider>(sp => new ErrorAlertLoggerProvider(
                queue, sp.GetService<IHttpContextAccessor>(), config["App:Version"]));
            services.AddHttpClient("telegram-alerts");
            services.AddHostedService(sp => new ErrorAlertSender(
                queue, sp.GetRequiredService<IHttpClientFactory>(), token, chat, config["Alerts:Name"] ?? ErrorAlertSender.DefaultName));
            return services;
        }
    }

    public class ErrorAlertQueue
    {
        public const int Capacity = 50;
        private readonly ConcurrentQueue<string> _items = new();
        private int _dropped;

        public void Add(string message)
        {
            if (_items.Count >= Capacity)
            {
                Interlocked.Increment(ref _dropped);
                return;
            }
            _items.Enqueue(message);
        }

        public (List<string> Items, int Dropped) Take(int max)
        {
            var list = new List<string>();
            while (list.Count < max && _items.TryDequeue(out var item)) list.Add(item);
            var dropped = Interlocked.Exchange(ref _dropped, 0) + _items.Count;
            _items.Clear();
            return (list, dropped);
        }
    }

    public class ErrorAlertLoggerProvider : ILoggerProvider
    {
        private readonly ErrorAlertQueue _queue;
        private readonly IHttpContextAccessor? _http;
        private readonly string? _version;

        public ErrorAlertLoggerProvider(ErrorAlertQueue queue, IHttpContextAccessor? http = null, string? version = null)
        {
            _queue = queue;
            _http = http;
            _version = version;
        }

        public ILogger CreateLogger(string categoryName) => new ErrorAlertLogger(categoryName, _queue, _http, _version);
        public void Dispose() { }
    }

    public class ErrorAlertLogger : ILogger
    {
        private static readonly Regex AsyncMethodRegex = new("^<([^>]+)>d__\\d+$", RegexOptions.Compiled);
        private static readonly string[] RepoMarkers = ["/Modules/", "/Shared/", "/POSSystem/", "/RestaurantPOS.Tests/"];

        private readonly string _category;
        private readonly ErrorAlertQueue _queue;
        private readonly IHttpContextAccessor? _http;
        private readonly string? _version;

        public ErrorAlertLogger(string category, ErrorAlertQueue queue, IHttpContextAccessor? http = null, string? version = null)
        {
            _category = category;
            _queue = queue;
            _http = http;
            _version = version;
        }

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        // Errors only, and never from the HTTP client or this feature itself (that could loop).
        public bool IsEnabled(LogLevel logLevel) =>
            logLevel >= LogLevel.Error
            && !_category.StartsWith("System.Net.Http", StringComparison.Ordinal)
            && !_category.StartsWith("POSSystem.Alerts", StringComparison.Ordinal);

        public static string? FormatWhere(Exception? exception)
        {
            if (exception == null) return null;
            var (_, frames) = FindTarget(exception);
            return frames.Count == 0 ? null : string.Join(" < ", frames);
        }

        private static (Exception Target, List<string> Frames) FindTarget(Exception root)
        {
            Exception? best = null;
            List<string>? bestFrames = null;
            var bestDepth = -1;
            var visited = new HashSet<Exception>(ReferenceEqualityComparer.Instance);

            void Walk(Exception? ex, int depth)
            {
                if (ex == null || !visited.Add(ex)) return;
                var frames = CollectFrames(ex);
                if (frames.Count > 0 && depth > bestDepth)
                {
                    best = ex;
                    bestFrames = frames;
                    bestDepth = depth;
                }

                if (ex is AggregateException agg && agg.InnerExceptions.Count > 0)
                {
                    foreach (var inner in agg.InnerExceptions)
                        Walk(inner, depth + 1);
                }
                else
                {
                    Walk(ex.InnerException, depth + 1);
                }
            }

            Walk(root, 0);
            return best != null ? (best, bestFrames!) : (root, new List<string>());
        }

        public static string FormatFrame(Type type, MethodBase method, string? file, int line)
        {
            var asyncMatch = AsyncMethodRegex.Match(type.Name);
            var methodName = asyncMatch.Success && method.Name == "MoveNext" ? asyncMatch.Groups[1].Value : method.Name;
            if (!string.IsNullOrWhiteSpace(file) && line > 0)
                return $"{RepoRelativePath(file)}:{line} {methodName}";

            var typeName = asyncMatch.Success ? (type.DeclaringType?.Name ?? type.Name) : type.Name;
            return $"{typeName}.{methodName}";
        }

        public static string? FormatRequest(HttpContext? ctx, string? version)
        {
            if (ctx == null) return null;
            var method = string.IsNullOrWhiteSpace(ctx.Request.Method) ? "HTTP" : ctx.Request.Method;
            var rawPath = ctx.Request.Path.HasValue ? ctx.Request.Path.Value! : "/";
            var qIdx = rawPath.IndexOf('?');
            var path = qIdx >= 0 ? rawPath[..qIdx] : rawPath;
            var id = string.IsNullOrWhiteSpace(ctx.TraceIdentifier) ? "-" : ctx.TraceIdentifier;
            var ver = string.IsNullOrWhiteSpace(version) ? ""
                : version.StartsWith('v') ? $"  {version}" : $"  v{version}";
            return $"request: {method} {path}  id: {id}{ver}";
        }

        private static List<string> CollectFrames(Exception ex)
        {
            var frames = new StackTrace(ex, true).GetFrames();
            var result = new List<string>(3);
            foreach (var frame in frames)
            {
                var method = frame.GetMethod();
                var type = method?.DeclaringType;
                var ns = type?.Namespace ?? type?.DeclaringType?.Namespace;
                if (string.IsNullOrEmpty(ns) || !ns.StartsWith("POSSystem", StringComparison.Ordinal)) continue;

                result.Add(FormatFrame(type!, method!, frame.GetFileName(), frame.GetFileLineNumber()));
                if (result.Count == 3) break;
            }
            return result;
        }

        private static string RepoRelativePath(string path)
        {
            var norm = path.Replace('\\', '/');
            foreach (var marker in RepoMarkers)
            {
                var idx = norm.IndexOf(marker, StringComparison.OrdinalIgnoreCase);
                if (idx >= 0) return norm[(idx + 1)..];
            }
            if (norm.EndsWith("/Program.cs", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(norm, "Program.cs", StringComparison.OrdinalIgnoreCase))
                return "Program.cs";
            return Path.GetFileName(norm);
        }

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            if (!IsEnabled(logLevel)) return;
            var formatted = formatter(state, exception);
            string? extraLines = null;
            if (exception == null && string.Equals(_category, "BrowserErrors", StringComparison.Ordinal))
            {
                var nl = formatted.IndexOf('\n');
                if (nl >= 0)
                {
                    extraLines = formatted[(nl + 1)..];
                    formatted = formatted[..nl];
                }
            }
            var text = $"{logLevel} in {_category}: {formatted}";
            Exception? target = null;
            string? where = null;
            if (exception != null)
            {
                List<string> frames;
                (target, frames) = FindTarget(exception);
                text += $" | {target.GetType().Name}: {target.Message}";
                if (frames.Count > 0) where = string.Join(" < ", frames);
            }
            if (text.Length > 400) text = text[..400] + "...";

            if (!string.IsNullOrEmpty(extraLines)) text += "\n" + extraLines;
            if (where != null) text += "\n  where: " + where;
            if (exception != null && target != null && !ReferenceEquals(target, exception) && exception.GetType() != target.GetType())
                text += "\n  wrapped in: " + exception.GetType().Name;

            var req = FormatRequest(_http?.HttpContext, _version);
            if (req != null) text += "\n  " + req;

            _queue.Add(text);
        }
    }

    public class ErrorAlertSender : BackgroundService
    {
        // v2.4 RN2: Telegram error alerts start with this name unless Alerts:Name is set on the server.
        public const string DefaultName = "AllInOne POS";

        private readonly ErrorAlertQueue _queue;
        private readonly IHttpClientFactory _http;
        private readonly string _token;
        private readonly string _chat;
        private readonly string _name;

        public ErrorAlertSender(ErrorAlertQueue queue, IHttpClientFactory http, string token, string chat, string name)
        {
            _queue = queue;
            _http = http;
            _token = token;
            _chat = chat;
            _name = name;
        }

        public static string Compose(string name, IReadOnlyList<string> items, int dropped)
        {
            var text = $"⚠️ {name}: {items.Count + dropped} error(s) in the last minute\n\n" + string.Join("\n\n", items.Select(i => "• " + i));
            if (dropped > 0) text += $"\n\n…and {dropped} more. See the server log.";
            return text.Length > 3900 ? text[..3899] + "…" : text;
        }

        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            using var timer = new PeriodicTimer(TimeSpan.FromMinutes(1));
            while (await timer.WaitForNextTickAsync(stoppingToken))
            {
                var (items, dropped) = _queue.Take(10);
                if (items.Count == 0) continue;
                try
                {
                    var client = _http.CreateClient("telegram-alerts");
                    using var body = new FormUrlEncodedContent(new Dictionary<string, string>
                    {
                        ["chat_id"] = _chat,
                        ["text"] = Compose(_name, items, dropped)
                    });
                    await client.PostAsync($"https://api.telegram.org/bot{_token}/sendMessage", body, stoppingToken);
                }
                catch (Exception) when (!stoppingToken.IsCancellationRequested)
                {
                    // Alerts must never break the app; the errors are still in the normal log.
                }
            }
        }
    }
}
