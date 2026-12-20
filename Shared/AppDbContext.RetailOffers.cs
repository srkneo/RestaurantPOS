using Microsoft.EntityFrameworkCore;
using POSSystem.Retail;

namespace POSSystem.Data
{
    // RTL11a: the grocery offers (schema retail), and the offer a bill line got.
    public partial class AppDbContext
    {
        public DbSet<RetailOffer> RetailOffers { get; set; }

        private void ConfigureRetailOffers(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<RetailOffer>(b =>
            {
                b.ToTable("RetailOffers", "retail");
                b.Property(x => x.Price).HasPrecision(12, 2);
                b.HasIndex(x => new { x.TenantId, x.RetailProductId, x.IsActive });
                b.HasOne<RetailProduct>().WithMany().HasForeignKey(x => x.RetailProductId).OnDelete(DeleteBehavior.Restrict);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<RetailSaleLine>(b => b.Property(x => x.OfferSaving).HasPrecision(12, 2));
        }
    }
}
