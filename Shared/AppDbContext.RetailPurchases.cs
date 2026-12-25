using Microsoft.EntityFrameworkCore;
using POSSystem.Retail;

namespace POSSystem.Data
{
    // RTL07b: grocery purchase entry (schema retail). A supplier's bill number is entered once per business.
    public partial class AppDbContext
    {
        public DbSet<RetailPurchase> RetailPurchases { get; set; }
        public DbSet<RetailPurchaseLine> RetailPurchaseLines { get; set; }

        private void ConfigureRetailPurchases(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<RetailPurchase>(b =>
            {
                b.ToTable("RetailPurchases", "retail");
                b.Property(x => x.Total).HasPrecision(14, 2);
                // A cancelled bill (SUPFIX1) can be typed again with the same number.
                b.HasIndex(x => new { x.TenantId, x.SupplierKey, x.BillNo }).IsUnique().HasFilter("\"CancelledAt\" IS NULL");
                b.HasIndex(x => new { x.TenantId, x.OutletId, x.BillDate });
                b.HasMany(x => x.Lines).WithOne().HasForeignKey(x => x.RetailPurchaseId).OnDelete(DeleteBehavior.Cascade);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<RetailPurchaseLine>(b =>
            {
                b.ToTable("RetailPurchaseLines", "retail");
                b.Property(x => x.Quantity).HasPrecision(12, 3);
                b.Property(x => x.CostPrice).HasPrecision(12, 2);
                b.Property(x => x.Mrp).HasPrecision(12, 2);
                b.Property(x => x.LineTotal).HasPrecision(14, 2);
                b.HasOne<RetailProduct>().WithMany().HasForeignKey(x => x.RetailProductId).OnDelete(DeleteBehavior.Restrict);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<RetailStockMove>(b =>
            {
                b.HasIndex(x => x.RetailPurchaseId);
                b.HasOne(x => x.Purchase).WithMany().HasForeignKey(x => x.RetailPurchaseId).OnDelete(DeleteBehavior.Restrict);
            });
        }
    }
}
