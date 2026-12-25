using Microsoft.EntityFrameworkCore;
using POSSystem.Models;

namespace POSSystem.Data
{
    // PAYFIX1: Cash made UPI or UPI made Cash on a paid bill.
    public partial class AppDbContext
    {
        public DbSet<PaymentChange> PaymentChanges { get; set; }

        private void ConfigurePaymentChanges(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<PaymentChange>(b =>
            {
                b.Property(x => x.TenantId).HasDefaultValue(1);
                b.Property(x => x.OutletId).HasDefaultValue(1);
                b.Property(x => x.Amount).HasPrecision(12, 2);
                b.HasIndex(x => new { x.TenantId, x.Kind, x.DocumentId });
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
        }
    }
}
