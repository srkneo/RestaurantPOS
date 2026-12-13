using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;

namespace POSSystem.Integrations
{
    // QA4a: business code adds outgoing work here and saves it with its own SaveChanges; it never calls an adapter.
    public class IntegrationOutbox
    {
        private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);
        private readonly AppDbContext _db;

        public IntegrationOutbox(AppDbContext db) => _db = db;

        // The same idempotency key twice gives back the first message (nothing is sent twice).
        public async Task<IntegrationMessage> Enqueue(string kind, string action, object payload, string idempotencyKey, CancellationToken ct = default)
        {
            if (string.IsNullOrWhiteSpace(kind) || kind.Length > 30) throw new ArgumentException("Kind must be 1 to 30 characters.");
            if (string.IsNullOrWhiteSpace(action) || action.Length > 50) throw new ArgumentException("Action must be 1 to 50 characters.");
            if (string.IsNullOrWhiteSpace(idempotencyKey) || idempotencyKey.Length > 100) throw new ArgumentException("Idempotency key must be 1 to 100 characters.");
            if (payload == null) throw new ArgumentException("Payload is missing.");

            var local = _db.IntegrationMessages.Local.FirstOrDefault(m => m.TenantId == _db.CurrentTenantId && m.IdempotencyKey == idempotencyKey);
            if (local != null) return local;
            var stored = await _db.IntegrationMessages.FirstOrDefaultAsync(m => m.IdempotencyKey == idempotencyKey, ct);
            if (stored != null) return stored;

            var message = new IntegrationMessage
            {
                Kind = kind.Trim(),
                Action = action.Trim(),
                PayloadJson = JsonSerializer.Serialize(payload, Web),
                IdempotencyKey = idempotencyKey,
                TenantId = _db.CurrentTenantId,
                Status = IntegrationStatus.Pending,
                NextTryUtc = DateTime.UtcNow
            };
            _db.IntegrationMessages.Add(message);
            return message;
        }
    }

    // QA4a: sends due messages of every business through their adapter, with the policy's timeout and retries.
    public class IntegrationDispatcher
    {
        public const int ErrorLength = 300;
        private readonly AppDbContext _db;
        private readonly IReadOnlyList<IIntegrationAdapter> _adapters;
        private readonly AdapterPolicy _policy;

        public IntegrationDispatcher(AppDbContext db, IEnumerable<IIntegrationAdapter> adapters, AdapterPolicy policy)
        {
            _db = db;
            _adapters = adapters.ToList();
            _policy = policy;
        }

        public async Task<int> RunOnce(DateTime nowUtc, int take = 50, CancellationToken ct = default)
        {
            var due = await _db.IntegrationMessages.IgnoreQueryFilters()
                .Where(m => m.Status == IntegrationStatus.Pending && m.NextTryUtc <= nowUtc)
                .OrderBy(m => m.NextTryUtc).ThenBy(m => m.Id)
                .Take(Math.Clamp(take, 1, 500))
                .ToListAsync(ct);

            foreach (var message in due)
            {
                var adapter = _adapters.FirstOrDefault(a => a.Kind == message.Kind);
                if (adapter == null)
                {
                    message.Status = IntegrationStatus.Failed;
                    message.LastError = Short($"No adapter for {message.Kind}.");
                    continue;
                }
                message.Tries++;
                Apply(message, await TryOnce(adapter, message, ct), nowUtc);
            }
            await _db.SaveChangesAsync(ct);
            return due.Count;
        }

        private async Task<AdapterResult> TryOnce(IIntegrationAdapter adapter, IntegrationMessage message, CancellationToken ct)
        {
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            cts.CancelAfter(_policy.Timeout);
            try
            {
                return await adapter.Send(message.Action, message.PayloadJson, cts.Token).WaitAsync(_policy.Timeout, ct);
            }
            catch (TimeoutException)
            {
                return AdapterResult.Retry("Timed out.");
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                return AdapterResult.Retry("Timed out.");
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                // Only the error type is kept: an exception message can hold a token or an address.
                return AdapterResult.Retry($"{ex.GetType().Name} in the adapter.");
            }
        }

        private void Apply(IntegrationMessage message, AdapterResult result, DateTime nowUtc)
        {
            if (result.Ok)
            {
                message.Status = IntegrationStatus.Sent;
                message.SentUtc = nowUtc;
                message.LastError = null;
                return;
            }
            message.LastError = Short(result.Error ?? "Failed.");
            if (result.CanRetry && message.Tries < _policy.MaxTries)
            {
                message.Status = IntegrationStatus.Pending;
                message.NextTryUtc = nowUtc + _policy.DelayAfter(message.Tries);
            }
            else
            {
                message.Status = IntegrationStatus.Failed;
            }
        }

        private static string Short(string text) => text.Length <= ErrorLength ? text : text[..ErrorLength];
    }
}
