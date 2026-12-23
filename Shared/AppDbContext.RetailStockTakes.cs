using Microsoft.EntityFrameworkCore;
using POSSystem.Retail;

namespace POSSystem.Data
{
    // P7-02a: grocery stock takes (schema retail). A take's number is unique per outlet and only one take is open per
    // outlet; its counts are the scans and typed counts of each product.
    public partial class AppDbContext
    {
        public DbSet<RetailStockTake> RetailStockTakes { get; set; }
        public DbSet<RetailStockTakeCount> RetailStockTakeCounts { get; set; }

        private void ConfigureRetailStockTakes(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<RetailStockTake>(b =>
            {
                b.ToTable("RetailStockTakes", "retail");
                b.Property(x => x.ShortValue).HasPrecision(14, 2);
                b.Property(x => x.ExtraValue).HasPrecision(14, 2);
                b.HasIndex(x => new { x.TenantId, x.OutletId, x.Number }).IsUnique();
                b.HasIndex(x => new { x.TenantId, x.OutletId }).IsUnique().HasFilter("\"Status\" = 'open'").HasDatabaseName("IX_RetailStockTakes_OneOpen");
                b.HasMany(x => x.Counts).WithOne().HasForeignKey(x => x.RetailStockTakeId).OnDelete(DeleteBehavior.Cascade);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<RetailStockTakeCount>(b =>
            {
                b.ToTable("RetailStockTakeCounts", "retail");
                b.Property(x => x.Quantity).HasPrecision(12, 3);
                b.Property(x => x.Before).HasPrecision(12, 3);
                b.HasIndex(x => new { x.RetailStockTakeId, x.RetailProductId });
                b.HasOne<RetailProduct>().WithMany().HasForeignKey(x => x.RetailProductId).OnDelete(DeleteBehavior.Restrict);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
        }
    }
}
