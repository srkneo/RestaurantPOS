using Microsoft.EntityFrameworkCore;
using POSSystem.Models;

namespace POSSystem.Data
{
    // MENU2a: several menus in one outlet.
    public partial class AppDbContext
    {
        public DbSet<MenuCard> MenuCards { get; set; }
        public DbSet<MenuCardCategory> MenuCardCategories { get; set; }

        private void ConfigureMenuCards(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<MenuCard>(b =>
            {
                b.Property(x => x.TenantId).HasDefaultValue(1);
                b.Property(x => x.OutletId).HasDefaultValue(1);
                b.HasIndex(x => new { x.TenantId, x.OutletId, x.SortOrder });
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<MenuCardCategory>(b =>
            {
                b.HasKey(x => new { x.MenuCardId, x.CategoryId });
                b.Property(x => x.TenantId).HasDefaultValue(1);
                b.Property(x => x.OutletId).HasDefaultValue(1);
                b.HasIndex(x => x.CategoryId);
                b.HasOne<MenuCard>().WithMany().HasForeignKey(x => x.MenuCardId).OnDelete(DeleteBehavior.Cascade);
                b.HasOne<MenuCategory>().WithMany().HasForeignKey(x => x.CategoryId).OnDelete(DeleteBehavior.Cascade);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
        }
    }
}
