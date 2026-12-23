using Microsoft.EntityFrameworkCore;
using POSSystem.Retail;

namespace POSSystem.Data
{
    // P7-04a: batches and expiry dates of grocery products (schema retail).
    public partial class AppDbContext
    {
        public DbSet<RetailBatch> RetailBatches { get; set; }

        private void ConfigureRetailBatches(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<RetailBatch>(b =>
            {
                b.ToTable("RetailBatches", "retail");
                b.Property(x => x.Quantity).HasPrecision(12, 3);
                b.Property(x => x.WrittenOff).HasPrecision(12, 3);
                b.HasIndex(x => new { x.TenantId, x.OutletId, x.RetailProductId, x.ExpiryDate });
                b.HasIndex(x => x.RetailPurchaseId);
                b.HasOne(x => x.Purchase).WithMany().HasForeignKey(x => x.RetailPurchaseId).OnDelete(DeleteBehavior.Restrict);
                b.HasOne<RetailProduct>().WithMany().HasForeignKey(x => x.RetailProductId).OnDelete(DeleteBehavior.Restrict);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
        }
    }
}
