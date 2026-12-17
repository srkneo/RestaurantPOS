using Microsoft.EntityFrameworkCore;
using POSSystem.Billing;

namespace POSSystem.Data
{
    // ADV1a: advance orders and the advance money taken on them, per outlet.
    public partial class AppDbContext
    {
        public DbSet<AdvanceOrder> AdvanceOrders { get; set; }
        public DbSet<AdvancePayment> AdvancePayments { get; set; }

        private void ConfigureAdvance(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<AdvanceOrder>(b =>
            {
                b.Property(x => x.OrderType).HasConversion<string>().HasMaxLength(10);
                b.Property(x => x.Status).HasConversion<string>().HasMaxLength(10);
                b.Property(x => x.OrderValue).HasPrecision(12, 2);
                b.Property(x => x.Version).IsConcurrencyToken();
                b.HasIndex(x => new { x.TenantId, x.OutletId, x.ScheduledFor });
                b.HasIndex(x => new { x.Status, x.ScheduledFor });
                b.HasIndex(x => new { x.TenantId, x.ClientOrderId }).IsUnique();
                b.HasIndex(x => x.KitchenOrderId);
                b.HasMany(x => x.Payments).WithOne().HasForeignKey(p => p.AdvanceOrderId).OnDelete(DeleteBehavior.Cascade);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<AdvancePayment>(b =>
            {
                b.Property(x => x.Method).HasConversion<string>().HasMaxLength(10);
                b.Property(x => x.Amount).HasPrecision(12, 2);
                b.Property(x => x.Used).HasPrecision(12, 2);
                b.HasIndex(x => x.AdvanceOrderId);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
        }
    }
}
