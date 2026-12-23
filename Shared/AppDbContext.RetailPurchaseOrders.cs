using Microsoft.EntityFrameworkCore;
using POSSystem.Retail;

namespace POSSystem.Data
{
    // P7-01a: grocery purchase orders (schema retail). An order number is unique per outlet; a supplier bill can point
    // to the order it delivered.
    public partial class AppDbContext
    {
        public DbSet<RetailPurchaseOrder> RetailPurchaseOrders { get; set; }
        public DbSet<RetailPurchaseOrderLine> RetailPurchaseOrderLines { get; set; }

        private void ConfigureRetailPurchaseOrders(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<RetailPurchaseOrder>(b =>
            {
                b.ToTable("RetailPurchaseOrders", "retail");
                b.Property(x => x.Total).HasPrecision(14, 2);
                b.HasIndex(x => new { x.TenantId, x.OutletId, x.Number }).IsUnique();
                b.HasIndex(x => new { x.TenantId, x.OutletId, x.Status });
                b.HasMany(x => x.Lines).WithOne().HasForeignKey(x => x.RetailPurchaseOrderId).OnDelete(DeleteBehavior.Cascade);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<RetailPurchaseOrderLine>(b =>
            {
                b.ToTable("RetailPurchaseOrderLines", "retail");
                b.Property(x => x.Quantity).HasPrecision(12, 3);
                b.Property(x => x.Received).HasPrecision(12, 3);
                b.Property(x => x.CostPrice).HasPrecision(12, 2);
                b.HasOne<RetailProduct>().WithMany().HasForeignKey(x => x.RetailProductId).OnDelete(DeleteBehavior.Restrict);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<RetailPurchase>(b =>
            {
                b.HasIndex(x => x.RetailPurchaseOrderId);
                b.HasOne<RetailPurchaseOrder>().WithMany().HasForeignKey(x => x.RetailPurchaseOrderId).OnDelete(DeleteBehavior.Restrict);
            });
        }
    }
}
