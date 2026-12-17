using Microsoft.EntityFrameworkCore;
using POSSystem.Billing;

namespace POSSystem.Data
{
    // Coupon codes and customer groups (CPN1a1), business level.
    public partial class AppDbContext
    {
        public DbSet<Coupon> Coupons { get; set; }
        public DbSet<CustomerGroup> CustomerGroups { get; set; }

        private void ConfigureOffers(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<Coupon>(b =>
            {
                b.Property(x => x.Kind).HasConversion<string>().HasMaxLength(10);
                b.Property(x => x.Value).HasPrecision(12, 2);
                b.Property(x => x.MinBill).HasPrecision(12, 2);
                b.Property(x => x.MaxDiscount).HasPrecision(12, 2);
                b.HasIndex(x => new { x.TenantId, x.Code }).IsUnique();
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<CustomerGroup>(b =>
            {
                b.Property(x => x.DiscountPercent).HasPrecision(5, 2);
                b.HasIndex(x => new { x.TenantId, x.Name });
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
        }
    }
}
