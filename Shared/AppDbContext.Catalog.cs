using Microsoft.EntityFrameworkCore;
using POSSystem.Retail;

namespace POSSystem.Data
{
    // RTL05b: the shared product catalog (docs/architecture.md). Platform-wide tables with no tenant filter, schema catalog.
    public partial class AppDbContext
    {
        public DbSet<RetailCatalogItem> RetailCatalogItems { get; set; }
        public DbSet<RetailCatalogSuggestion> RetailCatalogSuggestions { get; set; }

        private static void ConfigureCatalog(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<RetailCatalogItem>(b =>
            {
                b.ToTable("CatalogItems", "catalog");
                b.Property(x => x.GstRate).HasPrecision(5, 2);
                b.Property(x => x.LastMrp).HasPrecision(12, 2);
                b.HasIndex(x => x.Barcode).IsUnique();
                b.HasIndex(x => x.Name);
                // P6-06c: rows that were there before the column came from the platform owner or approved shops.
                b.Property(x => x.Source).HasMaxLength(10).HasDefaultValue(RetailCatalogRules.FromPlatform);
            });
            modelBuilder.Entity<RetailCatalogSuggestion>(b =>
            {
                b.ToTable("CatalogSuggestions", "catalog");
                b.Property(x => x.GstRate).HasPrecision(5, 2);
                b.Property(x => x.Mrp).HasPrecision(12, 2);
                b.HasIndex(x => new { x.Status, x.Barcode });
                b.HasIndex(x => new { x.FromTenantId, x.Barcode });
            });
        }
    }
}
