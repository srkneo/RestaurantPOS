using Microsoft.EntityFrameworkCore;
using POSSystem.Inventory;

namespace POSSystem.Data
{
    // ST5a: menu items sold straight from stock (one stock item per menu item, per business).
    public partial class AppDbContext
    {
        public DbSet<StockLink> StockLinks { get; set; }

        private void ConfigureStockLinks(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<StockLink>(b =>
            {
                b.HasOne<StockItem>().WithMany().HasForeignKey(x => x.StockItemId).OnDelete(DeleteBehavior.Restrict);
                b.HasIndex(x => new { x.TenantId, x.MenuItemId }).IsUnique();
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
        }
    }
}
