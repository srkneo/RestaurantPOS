using Microsoft.EntityFrameworkCore;
using POSSystem.Billing;

namespace POSSystem.Data
{
    // OFFA20c: bills of the offline Android app that their guests may open.
    public partial class AppDbContext
    {
        public DbSet<PhoneBill> PhoneBills { get; set; }

        private void ConfigurePhoneBills(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<PhoneBill>(b =>
            {
                b.HasIndex(x => x.Token).IsUnique();
                b.HasIndex(x => new { x.LicenceId, x.RatedAt });
                b.HasIndex(x => x.CreatedAt);
            });
        }
    }
}
