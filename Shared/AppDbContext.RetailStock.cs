using Microsoft.EntityFrameworkCore;
using POSSystem.Retail;

namespace POSSystem.Data
{
    // RTL07a: the grocery stock ledger (schema retail) and the reorder level on each product.
    public partial class AppDbContext
    {
        public DbSet<RetailStockMove> RetailStockMoves { get; set; }

        private void ConfigureRetailStock(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<RetailProduct>().Property(x => x.ReorderLevel).HasPrecision(12, 3);
            modelBuilder.Entity<RetailStockMove>(b =>
            {
                b.ToTable("RetailStockMoves", "retail");
                b.Property(x => x.Quantity).HasPrecision(12, 3);
                b.Property(x => x.CostValue).HasPrecision(14, 2);
                b.HasIndex(x => new { x.TenantId, x.OutletId, x.RetailProductId });
                b.HasIndex(x => x.RetailSaleId);
                b.HasOne(x => x.Sale).WithMany().HasForeignKey(x => x.RetailSaleId).OnDelete(DeleteBehavior.Restrict);
                b.HasOne<RetailProduct>().WithMany().HasForeignKey(x => x.RetailProductId).OnDelete(DeleteBehavior.Restrict);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
        }
    }
}
