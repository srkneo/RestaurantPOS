using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using POSSystem.Billing;
using POSSystem.Data;
using POSSystem.Interfaces;
using POSSystem.Models;

namespace POSSystem.Platform
{
    // Platform owner: fill an empty business with a sample menu that fits its outlet type (DemoMenus) and three orders of today
    // (two paid, one billed), so a demo shows the POS, kitchen, bills and reports with real numbers.
    // Never touches a business that has a menu or orders. Items sold by kg or litre get a measure on the order.
    public static class DemoData
    {
        public static WebApplication MapDemoDataEndpoints(this WebApplication app)
        {
            app.MapPost("/api/platform/tenants/{id:int}/demo", async (int id, AppDbContext db, IOrderService orders, BillService bills, IConfiguration config) =>
            {
                var tenant = await db.Tenants.FirstOrDefaultAsync(t => t.Id == id);
                var outlet = await db.Outlets.Where(o => o.TenantId == id).OrderBy(o => o.Id).FirstOrDefaultAsync();
                if (tenant == null || outlet == null) return Results.NotFound();
                // P6-06a (Mahesh, 15 Dec 2026): a grocery store sells products, not a menu; its demo data is the starter list at
                // sample prices (/api/platform/tenants/{id}/grocery-demo in the Retail module).
                if (tenant.OutletType == OutletTypes.Grocery)
                    return Results.BadRequest(new { message = "This is a grocery store. Use the grocery demo data, which adds the starter products at sample prices." });
                if (await db.KitchenOrders.IgnoreQueryFilters().AnyAsync(o => o.TenantId == id)
                    || await db.MenuItems.IgnoreQueryFilters().AnyAsync(m => m.TenantId == id))
                {
                    return Results.Conflict(new { message = "This business already has a menu or orders. Demo data is only for an empty business." });
                }

                var tenantBefore = db.CurrentTenantId;
                var outletBefore = db.CurrentOutletId;
                db.CurrentTenantId = id;
                db.CurrentOutletId = outlet.Id;
                try
                {
                    var menu = DemoMenus.For(tenant.OutletType);
                    var categories = menu.Select(m => m.Category).Distinct()
                        .Select((name, i) => new MenuCategory { Name = name, SortOrder = i + 1 }).ToList();
                    db.MenuCategories.AddRange(categories);
                    await db.SaveChangesAsync();
                    var items = menu.Select((m, i) =>
                    {
                        var category = categories.First(c => c.Name == m.Category);
                        return new MenuItem
                        {
                            Name = m.Name, Price = m.Price, Category = category.Name, CategoryId = category.Id, IsVeg = m.Veg,
                            IsAvailable = true, TaxRate = 5m, SortOrder = i + 1, SellUnit = m.SellUnit,
                            // SC1: demo dishes get short codes 1, 2, 3 ... so the demo shows the Short code box.
                            ShortCode = (i + 1).ToString(System.Globalization.CultureInfo.InvariantCulture)
                        };
                    }).ToList();
                    db.MenuItems.AddRange(items);

                    // Dine-in at a table only when this business has tables; counters, bakeries and dairies sell takeaway.
                    var withTables = PlanCapabilities.Has(tenant, config, Capabilities.Tables);
                    RestaurantTable? table = null;
                    if (withTables)
                    {
                        table = await db.RestaurantTables.Where(t => t.OutletId == outlet.Id && t.IsActive).OrderBy(t => t.SortOrder).FirstOrDefaultAsync();
                        if (table == null)
                        {
                            table = new RestaurantTable { TableNumber = "D1", QRCodeString = $"t{id}-demo-1", SortOrder = 101 };
                            db.RestaurantTables.Add(table);
                        }
                    }
                    await db.SaveChangesAsync();

                    // One line of an item; items sold by kg or litre get half a kg or litre.
                    OrderItemRequest Line(int index, int quantity)
                    {
                        var item = items[index % items.Count];
                        return item.SellUnit == "piece"
                            ? new OrderItemRequest { MenuItemId = item.Id, Quantity = quantity }
                            : new OrderItemRequest { MenuItemId = item.Id, Quantity = 1, Measure = 0.5m };
                    }

                    var first = await orders.CreateOrder(table != null
                        ? new OrderRequest
                        {
                            OrderType = OrderType.DineIn, Table = table.Id, ClientOrderId = Guid.NewGuid(), TakenBy = "Demo",
                            Items = new List<OrderItemRequest> { Line(0, 2), Line(1, 1) }
                        }
                        : new OrderRequest
                        {
                            OrderType = OrderType.Takeaway, CustomerName = "Demo guest 1", ClientOrderId = Guid.NewGuid(), TakenBy = "Demo",
                            Items = new List<OrderItemRequest> { Line(0, 2), Line(1, 1) }
                        });
                    var second = await orders.CreateOrder(new OrderRequest
                    {
                        OrderType = OrderType.Takeaway, CustomerName = "Demo guest 2", ClientOrderId = Guid.NewGuid(), TakenBy = "Demo",
                        Items = new List<OrderItemRequest> { Line(2, 1), Line(3, 2) }
                    });
                    var third = await orders.CreateOrder(new OrderRequest
                    {
                        OrderType = OrderType.Takeaway, CustomerName = "Demo guest 3", ClientOrderId = Guid.NewGuid(), TakenBy = "Demo",
                        Items = new List<OrderItemRequest> { Line(4, 1) }
                    });

                    var cashBill = await bills.CreateBill(first.Id, new CreateBillRequest(null, null));
                    await bills.AddPayment(cashBill.Id, new AddPaymentRequest("Cash", cashBill.Total, null, null, cashBill.Version));
                    var upiBill = await bills.CreateBill(second.Id, new CreateBillRequest(null, null));
                    await bills.AddPayment(upiBill.Id, new AddPaymentRequest("Upi", upiBill.Total, null, null, upiBill.Version));
                    await bills.CreateBill(third.Id, new CreateBillRequest(null, null));

                    return Results.Ok(new { categories = categories.Count, items = items.Count, orders = 3 });
                }
                finally
                {
                    db.CurrentTenantId = tenantBefore;
                    db.CurrentOutletId = outletBefore;
                }
            })
                .RequireAuthorization(p => p.RequireRole(AuthSetup.PlatformRole))
                .WithTags("Platform")
                .WithName("FillDemoData").WithSummary("Fill an empty business with a sample menu that fits its outlet type and three orders of today, for demos");

            return app;
        }
    }
}
