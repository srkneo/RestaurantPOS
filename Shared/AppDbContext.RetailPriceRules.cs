using Microsoft.EntityFrameworkCore;
using POSSystem.Retail;

namespace POSSystem.Data
{
    // P6-05a: the owner's grocery price rules (schema retail).
    public partial class AppDbContext
    {
        public DbSet<RetailPriceRule> RetailPriceRules { get; set; }

        private void ConfigureRetailPriceRules(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<RetailPriceRule>(b =>
            {
                b.ToTable("RetailPriceRules", "retail");
                b.Property(x => x.Price).HasPrecision(12, 2);
                b.Property(x => x.PercentOff).HasPrecision(5, 2);
                b.HasIndex(x => new { x.TenantId, x.IsActive });
                b.HasOne<RetailProduct>().WithMany().HasForeignKey(x => x.RetailProductId).OnDelete(DeleteBehavior.Restrict);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            // P6-05a: products are grouped by category and brand.
            modelBuilder.Entity<RetailProduct>(b =>
            {
                b.HasIndex(x => new { x.TenantId, x.Category });
                b.HasIndex(x => new { x.TenantId, x.Brand });
            });
        }
    }
}
