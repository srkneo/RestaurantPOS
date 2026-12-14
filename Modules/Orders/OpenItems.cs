using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;

namespace POSSystem.Models
{
    // OPEN1a (Mahesh, 13 Dec 2026): an open item is a line with a typed name and price (a cake decoration, a special
    // request) instead of a menu dish. It is kept against one hidden "Open item" menu item per outlet, made on first use
    // and stored as deleted, so it never shows on the POS menu, the QR menu, menu lists, short codes, combos or stock.
    // Owner and manager add open items; a cashier needs a manager PIN; waiters and QR guests never.
    public static class OpenItems
    {
        public const string HiddenName = "Open item";
        public const string CategoryName = "Open items";
        public const int NameMax = 60;
        public const decimal DefaultMaxPrice = 2000m;
        public const decimal HighestMaxPrice = 100000m;
        public const string NeedsName = "Give the open item a name (1 to 60 characters).";
        public const string NotForGuests = "Open items can only be added by staff.";
        public const string NotAllowed = "Only a cashier, manager or the owner can add an open item.";

        public static string PriceRange(decimal max) => $"The open item price must be more than 0 and at most {max:0.##}.";

        public static bool IsOpen(OrderItemRequest line) => line.OpenName != null || line.OpenPrice != null;

        public static bool Any(IEnumerable<OrderItemRequest>? items) => items?.Any(IsOpen) == true;

        // Endpoint check before the order is touched: waiters 403; a cashier needs a manager PIN (403 pin-required or wrong-pin).
        public static async Task<IResult?> Allow(ClaimsPrincipal user, IEnumerable<OrderItemRequest>? items, string? pin,
            POSSystem.Billing.ApprovalService approvals)
        {
            if (!Any(items)) return null;
            if (!user.IsInRole("admin") && !user.IsInRole("manager") && !user.IsInRole("cashier"))
                return Results.Json(new { code = "not-allowed", message = NotAllowed }, statusCode: StatusCodes.Status403Forbidden);
            try
            {
                var approvedBy = await approvals.Approver(user, pin);
                if (!user.IsInRole("admin") && !user.IsInRole("manager")) approvals.Record("Order", "open-item", $"Open item allowed by {approvedBy}");
                return null;
            }
            catch (POSSystem.Billing.ApprovalException ex)
            {
                return Results.Json(new { code = ex.Code, message = ex.Message }, statusCode: ex.Status);
            }
        }

        public static (string Name, decimal Price) Check(OrderItemRequest line, OutletSettings settings)
        {
            var name = line.OpenName?.Trim();
            if (string.IsNullOrEmpty(name) || name.Length > NameMax) throw new System.ArgumentException(NeedsName);
            var max = settings.OpenItemMaxPrice is > 0m ? settings.OpenItemMaxPrice : DefaultMaxPrice;
            if (line.OpenPrice is not decimal price || price <= 0m || price > max) throw new System.ArgumentException(PriceRange(max));
            return (name, System.Math.Round(price, 2, System.MidpointRounding.AwayFromZero));
        }

        public static async Task<MenuItem> HiddenItem(AppDbContext db)
        {
            var item = await db.MenuItems.FirstOrDefaultAsync(m => m.IsOpenItem && m.OutletId == db.CurrentOutletId);
            if (item != null) return item;
            item = new MenuItem
            {
                Name = HiddenName, Category = CategoryName, Price = 0m, TaxRate = 5m,
                IsOpenItem = true, IsDeleted = true, IsAvailable = true
            };
            db.MenuItems.Add(item);
            await db.SaveChangesAsync();
            return item;
        }

        public static OrderItem Line(OrderItemRequest line, MenuItem hidden, OutletSettings settings)
        {
            var (name, price) = Check(line, settings);
            return new OrderItem
            {
                MenuItemId = hidden.Id, ItemName = name, UnitPrice = price, Quantity = line.Quantity,
                Note = string.IsNullOrWhiteSpace(line.Note) ? null : line.Note.Trim(), IsOpenItem = true
            };
        }
    }
}
