using Microsoft.EntityFrameworkCore;
using POSSystem.Platform;

namespace POSSystem.Data
{
    // Payments businesses made for their cloud subscription (recorded by the platform owner, or claimed by the business: SUB1).
    public partial class AppDbContext
    {
        public DbSet<TenantPayment> TenantPayments { get; set; }

        private void ConfigureSubscriptions(ModelBuilder modelBuilder)
        {
            // Payments from before SUB1 were all recorded by hand, so they count as confirmed.
            modelBuilder.Entity<TenantPayment>().Property(p => p.Status).HasDefaultValue("confirmed");
        }
    }
}
