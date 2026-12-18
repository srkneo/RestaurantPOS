using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using POSSystem.Inventory;
using POSSystem.Models;
using POSSystem.Platform;

namespace POSSystem.Data
{
    // Recipes (v2.1): every save that completes an order takes its recipe ingredients from the outlet's stock, once.
    // Stock may go below zero here (sales are never blocked); the next stock count corrects it.
    // C7c2: only for businesses that have recipes (and so stock) by the C6 rule: own list (C3) AND plan (C4) AND, on a shop PC, the signed lease (C5).
    public partial class AppDbContext
    {
        public DbSet<RecipeLine> RecipeLines { get; set; }

        private void ConfigureRecipes(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<RecipeLine>(b =>
            {
                b.Property(x => x.Quantity).HasPrecision(12, 3);
                b.HasOne<StockItem>().WithMany().HasForeignKey(x => x.StockItemId).OnDelete(DeleteBehavior.Restrict);
                b.HasIndex(x => new { x.TenantId, x.MenuItemId });
                b.HasQueryFilter(x => x.TenantId == CurrentTenantId);
            });
        }

        // FIX5: Measure is the amount in kg or litres of one unit of Quantity (items sold by weight or volume), empty for pieces.
        private record OrderLineUse(int OrderId, int MenuItemId, int Quantity, decimal? Measure);

        private List<KitchenOrder> NewlyCompletedOrders() =>
            ChangeTracker.Entries<KitchenOrder>()
                .Where(e => e.State == EntityState.Modified
                    && e.Property(o => o.Status).IsModified
                    && e.Entity.Status == OrderStatus.Completed
                    && e.Property(o => o.Status).OriginalValue != OrderStatus.Completed)
                .Select(e => e.Entity)
                .ToList();

        // C7c2: the order's own business (not the signed-in one) must have recipes. No business row or no app services (design time) = allowed.
        // ST5a: the order's own business must have stock (C6 rule, and on a shop PC the signed lease) for stock links to be taken.
        private List<KitchenOrder> OrdersOfBusinessesWithStock(List<KitchenOrder> orders, IReadOnlyList<string>? lease)
        {
            if (lease != null && !lease.Contains(Capabilities.Stock)) return new List<KitchenOrder>();
            var config = AppServices()?.GetService<IConfiguration>();
            if (config == null) return orders;
            var tenantIds = orders.Select(o => o.TenantId).Distinct().ToList();
            var tenants = Tenants.IgnoreQueryFilters().AsNoTracking().Where(t => tenantIds.Contains(t.Id)).ToList();
            return orders.Where(o =>
            {
                var tenant = tenants.FirstOrDefault(t => t.Id == o.TenantId);
                return tenant == null || PlanCapabilities.Has(tenant, config, Capabilities.Stock);
            }).ToList();
        }

        private List<KitchenOrder> OrdersOfBusinessesWithRecipes(List<KitchenOrder> orders, IReadOnlyList<string>? lease)
        {
            if (lease != null && !(lease.Contains(Capabilities.Recipes) && lease.Contains(Capabilities.Stock))) return new List<KitchenOrder>();
            var config = AppServices()?.GetService<IConfiguration>();
            if (config == null) return orders;
            var tenantIds = orders.Select(o => o.TenantId).Distinct().ToList();
            var tenants = Tenants.IgnoreQueryFilters().AsNoTracking().Where(t => tenantIds.Contains(t.Id)).ToList();
            return orders.Where(o =>
            {
                var tenant = tenants.FirstOrDefault(t => t.Id == o.TenantId);
                return tenant == null || PlanCapabilities.Has(tenant, config, Capabilities.Recipes);
            }).ToList();
        }

        private IServiceProvider? AppServices() =>
            this.GetService<IDbContextOptions>()?.FindExtension<CoreOptionsExtension>()?.ApplicationServiceProvider;

        private async Task<IReadOnlyList<string>?> LeaseCapabilitiesAsync(CancellationToken ct)
        {
            var licence = AppServices()?.GetService<LicenceService>();
            return licence == null ? null : await licence.LeaseCapabilities(ct);
        }

        private void UseStockForCompletedOrders()
        {
            var orders = NewlyCompletedOrders();
            if (orders.Count == 0) return;
            var lease = LeaseCapabilitiesAsync(CancellationToken.None).GetAwaiter().GetResult();
            orders = OrdersOfBusinessesWithStock(orders, lease);
            if (orders.Count == 0) return;
            var recipeOrderIds = OrdersOfBusinessesWithRecipes(orders, lease).Select(o => o.Id).ToHashSet();
            var ids = orders.Select(o => o.Id).ToList();
            var lines = OrderItems.IgnoreQueryFilters().AsNoTracking().Where(i => ids.Contains(i.KitchenOrderId))
                .Select(i => new OrderLineUse(i.KitchenOrderId, i.MenuItemId, i.Quantity, i.Measure)).ToList();
            var menuIds = lines.Select(l => l.MenuItemId).Distinct().ToList();
            var recipes = RecipeLines.IgnoreQueryFilters().AsNoTracking().Where(r => menuIds.Contains(r.MenuItemId)).ToList();
            var links = StockLinks.IgnoreQueryFilters().AsNoTracking().Where(k => menuIds.Contains(k.MenuItemId)).ToList();
            if (recipes.Count == 0 && links.Count == 0) return;
            var stockIds = recipes.Select(r => r.StockItemId).Concat(links.Select(k => k.StockItemId)).Distinct().ToList();
            var stock = StockItems.IgnoreQueryFilters().Where(s => stockIds.Contains(s.Id) && !s.IsDeleted).ToList();
            var batches = StockMoves.IgnoreQueryFilters().Where(m => stockIds.Contains(m.StockItemId) && m.ExpiresOn != null && m.Remaining > 0).ToList();
            ApplyStockUse(orders, recipeOrderIds, lines, recipes, links, stock, batches);
        }

        private async Task UseStockForCompletedOrdersAsync(CancellationToken ct)
        {
            var orders = NewlyCompletedOrders();
            if (orders.Count == 0) return;
            var lease = await LeaseCapabilitiesAsync(ct);
            orders = OrdersOfBusinessesWithStock(orders, lease);
            if (orders.Count == 0) return;
            var recipeOrderIds = OrdersOfBusinessesWithRecipes(orders, lease).Select(o => o.Id).ToHashSet();
            var ids = orders.Select(o => o.Id).ToList();
            var lines = await OrderItems.IgnoreQueryFilters().AsNoTracking().Where(i => ids.Contains(i.KitchenOrderId))
                .Select(i => new OrderLineUse(i.KitchenOrderId, i.MenuItemId, i.Quantity, i.Measure)).ToListAsync(ct);
            var menuIds = lines.Select(l => l.MenuItemId).Distinct().ToList();
            var recipes = await RecipeLines.IgnoreQueryFilters().AsNoTracking().Where(r => menuIds.Contains(r.MenuItemId)).ToListAsync(ct);
            var links = await StockLinks.IgnoreQueryFilters().AsNoTracking().Where(k => menuIds.Contains(k.MenuItemId)).ToListAsync(ct);
            if (recipes.Count == 0 && links.Count == 0) return;
            var stockIds = recipes.Select(r => r.StockItemId).Concat(links.Select(k => k.StockItemId)).Distinct().ToList();
            var stock = await StockItems.IgnoreQueryFilters().Where(s => stockIds.Contains(s.Id) && !s.IsDeleted).ToListAsync(ct);
            var batches = await StockMoves.IgnoreQueryFilters().Where(m => stockIds.Contains(m.StockItemId) && m.ExpiresOn != null && m.Remaining > 0).ToListAsync(ct);
            ApplyStockUse(orders, recipeOrderIds, lines, recipes, links, stock, batches);
        }

        private void ApplyStockUse(List<KitchenOrder> orders, HashSet<int> recipeOrderIds, List<OrderLineUse> lines, List<RecipeLine> recipes,
            List<StockLink> links, List<StockItem> stock, List<StockMove> batches)
        {
            var now = DateTime.UtcNow;
            foreach (var order in orders)
            {
                var use = new Dictionary<int, decimal>();
                foreach (var line in lines.Where(l => l.OrderId == order.Id))
                {
                    if (recipeOrderIds.Contains(order.Id))
                        foreach (var r in recipes.Where(r => r.MenuItemId == line.MenuItemId && r.TenantId == order.TenantId))
                            // A recipe of an item sold by kg or litre is what 1 kg / 1 litre sold uses: 250 g takes a quarter of it.
                            use[r.StockItemId] = use.GetValueOrDefault(r.StockItemId) + r.Quantity * line.Quantity * (line.Measure ?? 1m);
                    // ST5a: an item sold straight from stock takes exactly the amount sold (100 g -> 0.1 kg, 2 pieces -> 2).
                    foreach (var k in links.Where(k => k.MenuItemId == line.MenuItemId && k.TenantId == order.TenantId))
                        use[k.StockItemId] = use.GetValueOrDefault(k.StockItemId) + line.Quantity * (line.Measure ?? 1m);
                }

                foreach (var (stockId, amount) in use)
                {
                    var item = stock.FirstOrDefault(s => s.Id == stockId && s.TenantId == order.TenantId && s.OutletId == order.OutletId);
                    if (item == null || amount <= 0) continue;
                    var change = -Math.Round(amount, 3, MidpointRounding.AwayFromZero);
                    item.Quantity += change;
                    item.UpdatedAt = now;
                    // EXP1a: a sale takes from the batch of this outlet that expires first.
                    ExpiryRules.Take(batches.Where(b => b.StockItemId == item.Id && b.TenantId == item.TenantId && b.OutletId == item.OutletId), -change);
                    StockMoves.Add(new StockMove
                    {
                        TenantId = order.TenantId, OutletId = order.OutletId, StockItemId = item.Id, Kind = StockMoveKind.Used,
                        Change = change, QuantityAfter = item.Quantity, Note = $"Token {order.TokenNumber}", At = now, By = CurrentUserId, KitchenOrderId = order.Id
                    });
                }
            }
        }
    }
}
