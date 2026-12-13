using System;
using System.Threading;
using System.Threading.Tasks;

namespace POSSystem.Integrations
{
    // QA4a: what an adapter answers. Error is a short plain text written by the adapter itself: never a token, key, password or raw response.
    public sealed record AdapterResult(bool Ok, bool CanRetry, string? Error)
    {
        public static AdapterResult Success() => new(true, false, null);
        public static AdapterResult Retry(string error) => new(false, true, error);
        public static AdapterResult Fail(string error) => new(false, false, error);
    }

    // QA4a: every outside service sits behind one adapter per Kind (for example "telegram"). Fakes live in the test project only.
    public interface IIntegrationAdapter
    {
        string Kind { get; }
        Task<AdapterResult> Send(string action, string payloadJson, CancellationToken ct);
    }

    // QA4a: how long one try may take and how often a message is tried again (30 s, 1 min, 2 min ... at most 1 hour apart).
    public sealed class AdapterPolicy
    {
        public TimeSpan Timeout { get; init; } = TimeSpan.FromSeconds(10);
        public int MaxTries { get; init; } = 5;
        public TimeSpan FirstDelay { get; init; } = TimeSpan.FromSeconds(30);
        public TimeSpan MaxDelay { get; init; } = TimeSpan.FromHours(1);

        public TimeSpan DelayAfter(int tries)
        {
            if (tries < 1) tries = 1;
            var seconds = FirstDelay.TotalSeconds * Math.Pow(2, Math.Min(tries - 1, 20));
            return TimeSpan.FromSeconds(Math.Min(seconds, MaxDelay.TotalSeconds));
        }
    }
}
