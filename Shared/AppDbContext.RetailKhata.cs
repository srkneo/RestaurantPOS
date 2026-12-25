using Microsoft.EntityFrameworkCore;
using POSSystem.Retail;

namespace POSSystem.Data
{
    // RTL08b: the grocery khata (schema retail). A customer's phone is unique per business.
    public partial class AppDbContext
    {
        public DbSet<RetailCustomer> RetailCustomers { get; set; }
        public DbSet<RetailKhataEntry> RetailKhataEntries { get; set; }

        private void ConfigureRetailKhata(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<RetailCustomer>(b =>
            {
                b.ToTable("RetailCustomers", "retail");
                b.Property(x => x.CreditLimit).HasPrecision(12, 2);
                b.HasIndex(x => new { x.TenantId, x.Phone }).IsUnique().HasFilter("\"Phone\" IS NOT NULL");
                b.HasIndex(x => new { x.TenantId, x.Name });
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<RetailKhataEntry>(b =>
            {
                b.ToTable("RetailKhataEntries", "retail");
                b.Property(x => x.Amount).HasPrecision(12, 2);
                b.HasIndex(x => x.RetailCustomerId);
                b.HasIndex(x => x.RetailSaleId);
                // A payment is taken back once.
                b.HasIndex(x => x.CorrectsId).IsUnique();
                b.HasOne<RetailCustomer>().WithMany().HasForeignKey(x => x.RetailCustomerId).OnDelete(DeleteBehavior.Restrict);
                b.HasOne(x => x.Sale).WithMany().HasForeignKey(x => x.RetailSaleId).OnDelete(DeleteBehavior.Restrict);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<RetailSale>(b =>
            {
                b.Property(x => x.Khata).HasPrecision(12, 2);
                b.HasOne<RetailCustomer>().WithMany().HasForeignKey(x => x.RetailCustomerId).OnDelete(DeleteBehavior.Restrict);
            });
        }
    }
}
