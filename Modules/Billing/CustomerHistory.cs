using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Loyalty;
using POSSystem.Models;
using POSSystem.Platform;

namespace POSSystem.Billing
{
    public record CustomerDishDto(int MenuItemId, string Name, int Quantity);
    public record CustomerOrderDto(int OrderId, int BillId, DateOnly Date, decimal Total, IReadOnlyList<string> Items);
    public record CustomerHistoryDto(int CustomerId, string Name, int Visits, decimal Spent, decimal AverageBill, DateTime CustomerSince,
        DateTime? LastVisitAt, IReadOnlyList<CustomerDishDto> TopDishes, IReadOnlyList<CustomerOrderDto> RecentOrders);
    public record ReorderLineDto(int MenuItemId, int? VariantId, IReadOnlyList<int> AddOnIds, IReadOnlyList<int> ChoiceIds, string Name, int Quantity,
        decimal? Measure, string? Note, decimal Price, bool Available, string? Problem);
    public record ReorderDto(int OrderId, IReadOnlyList<ReorderLineDto> Lines);

    // CUST1a (billing gaps, spec 27): a loyalty guest's visits, spend, favourite dishes and recent orders, and one of those
    // orders again at today's prices. Bills are found by the guest's mobile number (all outlets of the restaurant).
    // Only paid bills that were not cancelled by a credit note count; void and unpaid bills never do.
    public static class CustomerHistory
    {
        public const int TopDishCount = 5;
        public const int RecentDays = 30;
        public const string SoldOut = "sold-out";
        public const string Removed = "removed";
        public const string OpenItem = "open-item";
        private static readonly string[] Counter = { "cashier", "manager", "admin" };

        public static WebApplication MapCustomerHistory(this WebApplication app)
        {
            var group = app.MapGroup("/api/customers").WithTags("Customers")
                .RequireAuthorization(p => p.RequireRole(Counter)).RequireCapability(Capabilities.Loyalty);

            group.MapGet("/{id:int}/history", async (int id, AppDbContext db) =>
                await Build(db, id, DateTime.UtcNow) is { } history ? Results.Ok(history) : Results.NotFound())
                .WithName("GetCustomerHistory").WithSummary("A loyalty guest's visits, average bill, top dishes and last 30 days' orders");

            group.MapGet("/{id:int}/reorder", async (int id, int? orderId, AppDbContext db) =>
                orderId == null ? Results.BadRequest(new { message = "Choose the order to repeat." })
                : await Reorder(db, id, orderId.Value) is { } again ? Results.Ok(again) : Results.NotFound())
                .WithName("GetCustomerReorder").WithSummary("The lines of one of the guest's orders with today's prices and what is sold out");

            return app;
        }

        private static async Task<List<Bill>> PaidBillsOf(AppDbContext db, Customer customer)
        {
            var digits = customer.Phone;
            // The phone was typed in many ways (+91, spaces, 0), so a text search misses some: read only the numbers first,
            // keep the bills whose number is this guest's, then load those bills.
            var phones = await db.Bills.AsNoTracking()
                .Where(b => b.Status == BillStatus.Paid && b.CreditedAt == null && b.CustomerPhone != null)
                .Select(b => new { b.Id, b.CustomerPhone })
                .ToListAsync();
            var ids = phones.Where(p => LoyaltyRules.NormalizePhone(p.CustomerPhone) == digits).Select(p => p.Id).ToList();
            return await db.Bills.AsNoTracking().Where(b => ids.Contains(b.Id)).ToListAsync();
        }

        public static async Task<CustomerHistoryDto?> Build(AppDbContext db, int customerId, DateTime now)
        {
            var customer = await db.Customers.AsNoTracking().FirstOrDefaultAsync(c => c.Id == customerId);
            if (customer == null) return null;
            var bills = await PaidBillsOf(db, customer);
            var orderIds = bills.Select(b => b.KitchenOrderId).ToList();
            var items = await db.OrderItems.AsNoTracking().Where(i => orderIds.Contains(i.KitchenOrderId)).ToListAsync();

            var spent = bills.Sum(b => b.Total);
            var average = bills.Count == 0 ? 0m : Math.Round(spent / bills.Count, 2, MidpointRounding.AwayFromZero);
            var top = items.Where(i => !i.IsOpenItem)
                .GroupBy(i => i.MenuItemId)
                .Select(g => new CustomerDishDto(g.Key, g.OrderByDescending(i => i.Id).First().ItemName, g.Sum(i => i.Quantity)))
                .OrderByDescending(d => d.Quantity).ThenBy(d => d.Name, StringComparer.OrdinalIgnoreCase)
                .Take(TopDishCount).ToList();

            var since = now.AddDays(-RecentDays);
            var recent = bills.Where(b => (b.PaidAt ?? b.CreatedAt) >= since)
                .OrderByDescending(b => b.PaidAt ?? b.CreatedAt)
                .Select(b => new CustomerOrderDto(b.KitchenOrderId, b.Id, b.BusinessDate, b.Total,
                    items.Where(i => i.KitchenOrderId == b.KitchenOrderId).OrderBy(i => i.Id).Select(i => $"{i.Quantity} x {i.ItemName}").ToList()))
                .ToList();
            var last = bills.Count == 0 ? customer.LastVisitAt : bills.Max(b => b.PaidAt ?? b.CreatedAt);
            return new CustomerHistoryDto(customer.Id, customer.Name, bills.Count, spent, average, customer.ConsentAt, last, top, recent);
        }

        // The order must be one of this guest's paid orders. Each line comes back with today's price from this outlet's menu,
        // or flagged when the dish (or its size or an extra) is sold out, no longer on this outlet's menu, or was an open item typed by hand.
        public static async Task<ReorderDto?> Reorder(AppDbContext db, int customerId, int orderId)
        {
            var customer = await db.Customers.AsNoTracking().FirstOrDefaultAsync(c => c.Id == customerId);
            if (customer == null) return null;
            if (!(await PaidBillsOf(db, customer)).Any(b => b.KitchenOrderId == orderId)) return null;
            var lines = await db.OrderItems.AsNoTracking().Where(i => i.KitchenOrderId == orderId).OrderBy(i => i.Id).ToListAsync();
            var ids = lines.Select(l => l.MenuItemId).Distinct().ToList();
            var menu = await db.MenuItems.AsNoTracking()
                .Where(m => ids.Contains(m.Id) && m.OutletId == db.CurrentOutletId).ToDictionaryAsync(m => m.Id);
            var variantIds = lines.Where(l => l.VariantId != null).Select(l => l.VariantId!.Value).Distinct().ToList();
            var variants = await db.ItemVariants.AsNoTracking().Where(v => variantIds.Contains(v.Id)).ToDictionaryAsync(v => v.Id);
            var addOnIds = lines.SelectMany(l => POSSystem.Menu.MenuOptions.AddOnIdList(l.AddOnIds)).Distinct().ToList();
            var addOns = await db.ItemAddOns.AsNoTracking().Where(a => addOnIds.Contains(a.Id)).ToDictionaryAsync(a => a.Id);

            var result = new List<ReorderLineDto>();
            foreach (var l in lines)
            {
                string? problem = null;
                var price = 0m;
                var name = l.ItemName;
                if (l.IsOpenItem) problem = OpenItem;
                else if (!menu.TryGetValue(l.MenuItemId, out var item) || item.IsDeleted) problem = Removed;
                else
                {
                    price = item.Price;
                    if (l.VariantId is { } vid)
                    {
                        if (!variants.TryGetValue(vid, out var variant) || variant.MenuItemId != item.Id) problem = Removed;
                        else if (!variant.IsAvailable) problem = SoldOut;
                        else price = variant.Price;
                    }
                    foreach (var aid in POSSystem.Menu.MenuOptions.AddOnIdList(l.AddOnIds))
                    {
                        if (!addOns.TryGetValue(aid, out var addOn) || addOn.MenuItemId != item.Id) problem ??= Removed;
                        else if (!addOn.IsAvailable) problem ??= SoldOut;
                        else price += addOn.Price;
                    }
                    if (problem == null && !item.IsAvailable) problem = SoldOut;
                }
                // Today's price of the dish, its size and extras; add-on group choices are priced by the server when the order is placed.
                result.Add(new ReorderLineDto(l.MenuItemId, l.VariantId, POSSystem.Menu.MenuOptions.AddOnIdList(l.AddOnIds),
                    POSSystem.Menu.MenuOptions.AddOnIdList(l.ChoiceIds), name, l.Quantity, l.Measure, l.Note,
                    problem == null ? price : 0m, problem == null, problem));
            }
            return new ReorderDto(orderId, result);
        }
    }
}
