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
