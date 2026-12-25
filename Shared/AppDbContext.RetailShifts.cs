using Microsoft.EntityFrameworkCore;
using POSSystem.Retail;

namespace POSSystem.Data
{
    // P6-01a (Mahesh, 15 Dec 2026): cashier shifts and the counter settings of a grocery shop (schema retail).
    public partial class AppDbContext
    {
        public DbSet<RetailShift> RetailShifts { get; set; }
        public DbSet<RetailSetting> RetailSettings { get; set; }
        // P6-02a (Mahesh, 15 Dec 2026): items and bills taken off at the counter.
        public DbSet<RetailVoid> RetailVoids { get; set; }
        // GCASH1 (owner, 24 Dec 2026): cash in and out of the drawer during a shift.
        public DbSet<RetailCashMove> RetailCashMoves { get; set; }

        private void ConfigureRetailShifts(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<RetailShift>(b =>
            {
                b.ToTable("RetailShifts", "retail");
                foreach (var money in new[] { nameof(RetailShift.OpeningCash), nameof(RetailShift.ExpectedCash), nameof(RetailShift.CountedCash), nameof(RetailShift.Difference) })
                    b.Property(money).HasPrecision(12, 2);
                // One open shift per cashier per outlet.
                b.HasIndex(x => new { x.TenantId, x.OutletId, x.UserId }).IsUnique().HasFilter("\"ClosedAt\" IS NULL");
                b.HasIndex(x => new { x.TenantId, x.OutletId, x.OpenedAt });
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<RetailSetting>(b =>
            {
                b.ToTable("RetailSettings", "retail");
                b.HasIndex(x => new { x.TenantId, x.OutletId }).IsUnique();
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<RetailVoid>(b =>
            {
                b.ToTable("RetailVoids", "retail");
                b.Property(x => x.Quantity).HasPrecision(12, 3);
                b.Property(x => x.Amount).HasPrecision(12, 2);
                b.HasIndex(x => new { x.TenantId, x.OutletId, x.CreatedAt });
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<RetailCashMove>(b =>
            {
                b.ToTable("RetailCashMoves", "retail");
                b.Property(x => x.Amount).HasPrecision(12, 2);
                b.HasIndex(x => x.RetailShiftId);
                b.HasOne<RetailShift>().WithMany().HasForeignKey(x => x.RetailShiftId).OnDelete(DeleteBehavior.Restrict);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<RetailSale>(b => b.HasIndex(x => new { x.TenantId, x.OutletId, x.PaidBy }));
            // The shift a bill was paid in, a cash refund was given in, or a khata payment was taken in.
            modelBuilder.Entity<RetailSale>(b => b.HasIndex(x => x.RetailShiftId));
            modelBuilder.Entity<RetailReturn>(b => b.HasIndex(x => x.RetailShiftId));
            modelBuilder.Entity<RetailKhataEntry>(b => b.HasIndex(x => x.RetailShiftId));
        }
    }
}
