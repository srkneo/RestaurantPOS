using Microsoft.EntityFrameworkCore;
using POSSystem.Retail;

namespace POSSystem.Data
{
    // RTL08a: goods returned from paid grocery bills (schema retail).
    public partial class AppDbContext
    {
        public DbSet<RetailReturn> RetailReturns { get; set; }
        public DbSet<RetailReturnLine> RetailReturnLines { get; set; }

        private void ConfigureRetailReturns(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<RetailReturn>(b =>
            {
                b.ToTable("RetailReturns", "retail");
                b.Property(x => x.Amount).HasPrecision(14, 2);
                b.HasIndex(x => x.RetailSaleId);
                b.HasIndex(x => new { x.TenantId, x.OutletId, x.CreatedAt });
                // P7-05a: credit note numbers per outlet and financial year.
                b.HasIndex(x => new { x.TenantId, x.OutletId, x.FinancialYear, x.CreditNumber });
                b.HasOne<RetailSale>().WithMany().HasForeignKey(x => x.RetailSaleId).OnDelete(DeleteBehavior.Restrict);
                b.HasMany(x => x.Lines).WithOne().HasForeignKey(x => x.RetailReturnId).OnDelete(DeleteBehavior.Cascade);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<RetailReturnLine>(b =>
            {
                b.ToTable("RetailReturnLines", "retail");
                b.Property(x => x.Quantity).HasPrecision(12, 3);
                b.Property(x => x.Amount).HasPrecision(14, 2);
                b.HasOne<RetailProduct>().WithMany().HasForeignKey(x => x.RetailProductId).OnDelete(DeleteBehavior.Restrict);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
        }
    }
}
