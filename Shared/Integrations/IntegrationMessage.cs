using System;
using POSSystem.Models;

namespace POSSystem.Integrations
{
    public enum IntegrationStatus { Pending, Sent, Failed }

    // QA4a: one piece of outgoing work for an outside service (WhatsApp, Telegram, Tally, delivery apps ...).
    // Business code only adds rows (IntegrationOutbox.Enqueue); the dispatcher sends them later, so a service that is down never stops billing.
    public class IntegrationMessage : TenantEntity
    {
        public long Id { get; set; }
        public string Kind { get; set; } = string.Empty;
        public string Action { get; set; } = string.Empty;
        public string PayloadJson { get; set; } = "{}";
        public IntegrationStatus Status { get; set; } = IntegrationStatus.Pending;
        public int Tries { get; set; }
        public DateTime NextTryUtc { get; set; } = DateTime.UtcNow;
        public DateTime? SentUtc { get; set; }
        public string? LastError { get; set; }
        public string IdempotencyKey { get; set; } = string.Empty;
    }
}
