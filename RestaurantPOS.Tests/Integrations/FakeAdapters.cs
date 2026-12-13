using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using POSSystem.Integrations;

namespace RestaurantPOS.Tests.Integrations
{
    // QA4a: a fake outside service. Answers come from Results in order (Success when empty); Delay makes a try slow; Throw makes it fail.
    public sealed class FakeAdapter : IIntegrationAdapter
    {
        public FakeAdapter(string kind = "fake") => Kind = kind;

        public string Kind { get; }
        public List<(string Action, string PayloadJson)> Calls { get; } = new();
        public Queue<AdapterResult> Results { get; } = new();
        public TimeSpan Delay { get; set; } = TimeSpan.Zero;
        public Exception? Throw { get; set; }

        public async Task<AdapterResult> Send(string action, string payloadJson, CancellationToken ct)
        {
            Calls.Add((action, payloadJson));
            if (Delay > TimeSpan.Zero) await Task.Delay(Delay, ct);
            if (Throw != null) throw Throw;
            return Results.Count > 0 ? Results.Dequeue() : AdapterResult.Success();
        }
    }
}
