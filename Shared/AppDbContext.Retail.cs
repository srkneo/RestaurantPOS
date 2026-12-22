using Microsoft.EntityFrameworkCore;
using POSSystem.Retail;

namespace POSSystem.Data
{
    // RTL01: the grocery billing module's tables, in their own schema (docs/schema-plan.md).
    public partial class AppDbContext
    {
        public DbSet<RetailProduct> RetailProducts { get; set; }
        public DbSet<RetailBarcode> RetailBarcodes { get; set; }
        public DbSet<RetailSale> RetailSales { get; set; }
        public DbSet<RetailSaleLine> RetailSaleLines { get; set; }
        public DbSet<RetailDiscount> RetailDiscounts { get; set; }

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
                // P6-04a: one product per PLU in a business.
                b.HasIndex(x => new { x.TenantId, x.Plu }).IsUnique().HasFilter("\"Plu\" IS NOT NULL");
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
            // RTL03: grocery bills, their lines and the owner's discount list.
            modelBuilder.Entity<RetailSale>(b =>
            {
                b.ToTable("RetailSales", "retail");
                foreach (var money in new[] { nameof(RetailSale.MrpTotal), nameof(RetailSale.Gross), nameof(RetailSale.Discount), nameof(RetailSale.RoundOff),
                    nameof(RetailSale.Total), nameof(RetailSale.Saving), nameof(RetailSale.Cash), nameof(RetailSale.Upi), nameof(RetailSale.Change) })
                    b.Property(money).HasPrecision(12, 2);
                // GAP02a: a bill number is unique within one outlet and one financial year.
                b.HasIndex(x => new { x.TenantId, x.OutletId, x.FinancialYear, x.Number }).IsUnique().HasFilter("\"Number\" IS NOT NULL");
                b.HasIndex(x => new { x.TenantId, x.Status });
                b.HasMany(x => x.Lines).WithOne().HasForeignKey(x => x.RetailSaleId).OnDelete(DeleteBehavior.Cascade);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<RetailSaleLine>(b =>
            {
                b.ToTable("RetailSaleLines", "retail");
                b.Property(x => x.GstRate).HasPrecision(5, 2);
                b.Property(x => x.Quantity).HasPrecision(12, 3);
                foreach (var money in new[] { nameof(RetailSaleLine.Mrp), nameof(RetailSaleLine.Price), nameof(RetailSaleLine.Total),
                    nameof(RetailSaleLine.Taxable), nameof(RetailSaleLine.Tax) })
                    b.Property(money).HasPrecision(12, 2);
                b.HasIndex(x => x.RetailSaleId);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<RetailDiscount>(b =>
            {
                b.ToTable("RetailDiscounts", "retail");
                b.Property(x => x.Percent).HasPrecision(5, 2);
                b.Property(x => x.MaxAmount).HasPrecision(12, 2);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
        }
    }
}
