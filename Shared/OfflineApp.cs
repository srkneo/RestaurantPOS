using System;
using System.Linq;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.DependencyInjection;

namespace POSSystem.Data
{
    // The gate for the offline Android app at our server. Its shop is only in the phone, so nobody signs in: the app sends a number that it made
    // for itself. Because everybody can reach these addresses, each one has a limit for a phone, for a network address and for the whole day.
    public static class OfflineApp
    {
        // Its pages have this address, which exists only inside the app (LocalPages.kt).
        public const string Origin = "https://appassets.androidplatform.net";
        public const string Cors = "offline-app";
        private static readonly Regex PhoneId = new("^[0-9a-f]{32}$", RegexOptions.Compiled);
        private static readonly object Counting = new();

        public static IServiceCollection AddOfflineApp(this IServiceCollection services) =>
            services.AddCors(o => o.AddPolicy(Cors, p => p.WithOrigins(Origin).WithMethods("GET", "POST").WithHeaders("Content-Type")));

        public static bool IsPhone(string? number) => PhoneId.IsMatch(number ?? "");

        // The name of a counter: it starts again every day.
        public static string Today(string what) => $"offline-app:{DateTime.UtcNow:yyyyMMdd}:{what}";

        // All counts or none.
        public static bool Take(IMemoryCache cache, params (string Key, int Most)[] limits)
        {
            lock (Counting)
            {
                if (limits.Any(l => cache.Get<int>(l.Key) >= l.Most)) return false;
                foreach (var l in limits) cache.Set(l.Key, cache.Get<int>(l.Key) + 1, TimeSpan.FromDays(1));
                return true;
            }
        }

        public static void GiveBack(IMemoryCache cache, params (string Key, int Most)[] limits)
        {
            lock (Counting)
            {
                foreach (var l in limits) cache.Set(l.Key, Math.Max(0, cache.Get<int>(l.Key) - 1), TimeSpan.FromDays(1));
            }
        }
    }
}
