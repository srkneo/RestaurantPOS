using Microsoft.EntityFrameworkCore;
using POSSystem.Models;

namespace POSSystem.Data
{
    // Menu item photos (IMG1a): stored per MenuItem with TenantId first in the index.
    public partial class AppDbContext
    {
        public DbSet<MenuItemPhoto> MenuItemPhotos { get; set; }

        private void ConfigureMenuPhotos(ModelBuilder modelBuilder)
        {
            // G4a: MenuItems.Kind is 'menu', 'product' or 'service'; rows from before the column are 'menu'.
            // Kept in this file because it already sets up MenuItems (no new core-to-Menu dependency for QA1).
            modelBuilder.Entity<MenuItem>(b =>
            {
                b.Property(x => x.Kind).HasMaxLength(10).HasDefaultValue("menu");
                b.ToTable(t => t.HasCheckConstraint("CK_MenuItems_Kind", "\"Kind\" IN ('menu', 'product', 'service')"));
            });
            modelBuilder.Entity<MenuItemPhoto>(b =>
            {
                b.HasKey(p => p.MenuItemId);
                b.Property(p => p.MenuItemId).ValueGeneratedNever();
                b.HasOne<MenuItem>()
                    .WithOne()
                    .HasForeignKey<MenuItemPhoto>(p => p.MenuItemId)
                    .OnDelete(DeleteBehavior.Restrict);
                b.HasIndex(p => new { p.TenantId, p.OutletId });
                b.HasQueryFilter(p => p.TenantId == CurrentTenantId);
            });
        }
    }
}
