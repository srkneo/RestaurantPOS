using Microsoft.EntityFrameworkCore;
using POSSystem.Integrations;

namespace POSSystem.Data
{
    // QA4a: integration outbox (outgoing work for outside services, sent and retried by IntegrationDispatcher).
    public partial class AppDbContext
    {
        public DbSet<IntegrationMessage> IntegrationMessages { get; set; }

        private void ConfigureIntegrations(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<IntegrationMessage>(b =>
            {
                b.Property(x => x.Kind).HasMaxLength(30);
                b.Property(x => x.Action).HasMaxLength(50);
                b.Property(x => x.PayloadJson).HasColumnType("jsonb");
                b.Property(x => x.Status).HasConversion<string>().HasMaxLength(10);
                b.Property(x => x.LastError).HasMaxLength(300);
                b.Property(x => x.IdempotencyKey).HasMaxLength(100);
                b.HasIndex(x => new { x.TenantId, x.IdempotencyKey }).IsUnique();
                b.HasIndex(x => new { x.Status, x.NextTryUtc });
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
        }
    }
}
