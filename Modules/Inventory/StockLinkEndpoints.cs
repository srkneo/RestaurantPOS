using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;

namespace POSSystem.Inventory
{
    public record StockLinkRequest(int? StockItemId);
    public record StockLinkDto(int? StockItemId, string? Name, string? Unit);

    public static class StockLinkEndpoints
    {
        private static readonly string[] Managers = { "manager", "admin" };

        public static string StockUnitFor(string sellUnit) => sellUnit switch { "kg" => "kg", "litre" => "l", _ => "pcs" };

        private static IResult Invalid(string message) => Results.ValidationProblem(new Dictionary<string, string[]> { ["stockItemId"] = new[] { message } });

        private static async Task<StockLinkDto> Load(AppDbContext db, int menuItemId) =>
            await (from l in db.StockLinks
                   where l.MenuItemId == menuItemId
                   join s in db.StockItems on l.StockItemId equals s.Id
                   select new StockLinkDto(s.Id, s.Name, s.Unit)).FirstOrDefaultAsync() ?? new StockLinkDto(null, null, null);

        public static WebApplication MapStockLinkEndpoints(this WebApplication app)
        {
            app.MapGet("/api/menu/{id:int}/stock-link", async (int id, AppDbContext db) =>
            {
                if (!await db.MenuItems.AnyAsync(m => m.Id == id && !m.IsDeleted)) return Results.NotFound();
                return Results.Ok(await Load(db, id));
            })
                .RequireAuthorization(p => p.RequireRole(Managers)).WithTags("Stock")
                .WithName("GetStockLink").WithSummary("The stock item this menu item is sold straight from").RequireCapability(Capabilities.Stock);

            app.MapPut("/api/menu/{id:int}/stock-link", async (int id, StockLinkRequest request, AppDbContext db) =>
            {
                var item = await db.MenuItems.FirstOrDefaultAsync(m => m.Id == id && !m.IsDeleted);
                if (item == null) return Results.NotFound();

                var old = await db.StockLinks.Where(l => l.MenuItemId == id).ToListAsync();
                if (request.StockItemId == null)
                {
                    db.StockLinks.RemoveRange(old);
                    await db.SaveChangesAsync();
                    return Results.Ok(new StockLinkDto(null, null, null));
                }

                if (await db.RecipeLines.AnyAsync(r => r.MenuItemId == id)) return Invalid("This item already has a recipe. Remove the recipe first.");

                var stock = await db.StockItems.FirstOrDefaultAsync(s => s.Id == request.StockItemId && s.OutletId == db.CurrentOutletId && !s.IsDeleted);
                if (stock == null) return Invalid("Choose a stock item from this outlet's stock list.");

                var unit = StockUnitFor(item.SellUnit);
                if (!string.Equals(stock.Unit, unit, StringComparison.OrdinalIgnoreCase)) return Invalid($"Choose a stock item counted in {unit}.");

                db.StockLinks.RemoveRange(old);
                db.StockLinks.Add(new StockLink { MenuItemId = id, StockItemId = stock.Id });
                await db.SaveChangesAsync();
                return Results.Ok(await Load(db, id));
            })
                .RequireAuthorization(p => p.RequireRole(Managers)).WithTags("Stock")
                .WithName("SaveStockLink").WithSummary("Link a menu item to the one stock item it is sold straight from (null removes the link)").RequireCapability(Capabilities.Stock);

            return app;
        }
    }
}
