using Microsoft.EntityFrameworkCore;
using POSSystem.Retail;

namespace POSSystem.Data
{
    // RTL01: the grocery billing module's tables, in their own schema (docs/schema-plan.md).
    public partial class AppDbContext
    {
        public DbSet<RetailProduct> RetailProducts { get; set; }
        public DbSet<RetailBarcode> RetailBarcodes { get; set; }

        private void ConfigureRetail(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<RetailProduct>(b =>
            {
                b.ToTable("RetailProducts", "retail");
                b.Property(x => x.GstRate).HasPrecision(5, 2);
                b.Property(x => x.Mrp).HasPrecision(12, 2);
                b.Property(x => x.SellingPrice).HasPrecision(12, 2);
                b.Property(x => x.CostPrice).HasPrecision(12, 2);
                b.HasIndex(x => new { x.TenantId, x.Name });
                b.HasIndex(x => new { x.TenantId, x.ShortCode }).IsUnique().HasFilter("\"ShortCode\" IS NOT NULL");
                b.HasMany(x => x.Barcodes).WithOne().HasForeignKey(x => x.RetailProductId).OnDelete(DeleteBehavior.Cascade);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<RetailBarcode>(b =>
            {
                b.ToTable("RetailBarcodes", "retail");
                b.HasIndex(x => new { x.TenantId, x.Code }).IsUnique();
                b.HasIndex(x => x.RetailProductId);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
        }
    }
}
