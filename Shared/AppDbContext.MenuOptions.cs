using Microsoft.EntityFrameworkCore;
using POSSystem.Models;

namespace POSSystem.Data
{
    // Sizes and extras of menu items (v1.8), add-on groups (ADD1).
    public partial class AppDbContext
    {
        public DbSet<ItemVariant> ItemVariants { get; set; }
        public DbSet<ItemAddOn> ItemAddOns { get; set; }

        // ADD1: add-on groups with rules, their choices, prices by size and the dishes they are attached to.
        public DbSet<AddOnGroup> AddOnGroups { get; set; }
        public DbSet<AddOnChoice> AddOnChoices { get; set; }
        public DbSet<AddOnChoiceSizePrice> AddOnChoiceSizePrices { get; set; }
        public DbSet<MenuItemAddOnGroup> MenuItemAddOnGroups { get; set; }

        private void ConfigureMenuOptions(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<ItemVariant>(b =>
            {
                b.Property(x => x.Price).HasPrecision(12, 2);
                b.Property(x => x.TenantId).HasDefaultValue(1);
                b.Property(x => x.OutletId).HasDefaultValue(1);
                b.HasIndex(x => new { x.TenantId, x.MenuItemId });
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<ItemAddOn>(b =>
            {
                b.Property(x => x.Price).HasPrecision(12, 2);
                b.Property(x => x.TenantId).HasDefaultValue(1);
                b.Property(x => x.OutletId).HasDefaultValue(1);
                b.HasIndex(x => new { x.TenantId, x.MenuItemId });
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<AddOnGroup>(b =>
            {
                b.Property(x => x.TenantId).HasDefaultValue(1);
                b.Property(x => x.OutletId).HasDefaultValue(1);
                b.HasIndex(x => x.TenantId);
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<AddOnChoice>(b =>
            {
                b.Property(x => x.Price).HasPrecision(12, 2);
                b.Property(x => x.TenantId).HasDefaultValue(1);
                b.Property(x => x.OutletId).HasDefaultValue(1);
                b.HasIndex(x => new { x.TenantId, x.AddOnGroupId });
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<AddOnChoiceSizePrice>(b =>
            {
                b.Property(x => x.Price).HasPrecision(12, 2);
                b.Property(x => x.TenantId).HasDefaultValue(1);
                b.Property(x => x.OutletId).HasDefaultValue(1);
                b.HasIndex(x => new { x.TenantId, x.AddOnChoiceId });
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<MenuItemAddOnGroup>(b =>
            {
                b.Property(x => x.TenantId).HasDefaultValue(1);
                b.Property(x => x.OutletId).HasDefaultValue(1);
                b.HasIndex(x => new { x.TenantId, x.MenuItemId });
                b.HasIndex(x => new { x.TenantId, x.AddOnGroupId });
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
            modelBuilder.Entity<OrderItem>(b =>
            {
                b.Property(x => x.AddOnIds).HasMaxLength(200);
                b.Property(x => x.Options).HasMaxLength(500);
                // ADD1: ids of the add-on group choices of the line (at most 40 ids).
                b.Property(x => x.ChoiceIds).HasMaxLength(400);
            });
        }
    }
}
