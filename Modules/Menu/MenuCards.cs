using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Menu
{
    public record MenuCardDto(int Id, string Name, int SortOrder, bool IsActive, List<int> CategoryIds);
    public record MenuCardRequest(string? Name, int SortOrder, bool IsActive = true, List<int>? CategoryIds = null);
    public record PosMenuCardDto(int Id, string Name, List<int> CategoryIds);
    public record PosMenusDto(List<PosMenuCardDto> Menus, int? DefaultMenuId);
    public record DefaultMenuRequest(int? MenuId);

    // MENU2a (Mahesh, 13 Dec 2026): several menus in one outlet. The POS asks for one menu (GET /api/menuitems?menuId=);
    // QR guests see the default menu. Deleting a menu never deletes its categories or dishes.
    public static class MenuCards
    {
        public const int NameMax = 40;

        // Categories of an active menu of this outlet; null when there is no such menu (or it is turned off).
        public static async Task<HashSet<int>?> CategoryIdsFor(AppDbContext db, int menuId)
        {
            if (!await db.MenuCards.AnyAsync(m => m.Id == menuId && m.IsActive && m.OutletId == db.CurrentOutletId)) return null;
            return (await db.MenuCardCategories.Where(l => l.MenuCardId == menuId).Select(l => l.CategoryId).ToListAsync()).ToHashSet();
        }

        // QR guests: the default menu's categories, or null (every category) when there is none or it is off.
        public static async Task<HashSet<int>?> DefaultCategoryIds(AppDbContext db)
        {
            var outlet = await db.Outlets.AsNoTracking().FirstOrDefaultAsync(o => o.Id == db.CurrentOutletId);
            return outlet?.GetSettings().DefaultMenuId is int menuId ? await CategoryIdsFor(db, menuId) : null;
        }

        public static WebApplication MapMenuCardEndpoints(this WebApplication app)
        {
            // POS: active menus of this outlet, in order, and the default one.
            app.MapGet("/api/menus", async (AppDbContext db) =>
            {
                var active = await db.MenuCards.Where(m => m.OutletId == db.CurrentOutletId && m.IsActive)
                    .OrderBy(m => m.SortOrder).ThenBy(m => m.Name).ToListAsync();
                // The POS works from its saved menu when offline, so it filters by these categories itself.
                var links = await LinksFor(db, active.Select(m => m.Id).ToList());
                var menus = active.Select(m => new PosMenuCardDto(m.Id, m.Name, links.TryGetValue(m.Id, out var ids) ? ids : new List<int>())).ToList();
                var outlet = await db.Outlets.AsNoTracking().FirstOrDefaultAsync(o => o.Id == db.CurrentOutletId);
                var chosen = outlet?.GetSettings().DefaultMenuId;
                return Results.Ok(new PosMenusDto(menus, menus.Any(m => m.Id == chosen) ? chosen : null));
            }).WithName("GetMenus").WithSummary("Active menus of this outlet for the POS menu drop-down");

            var admin = app.MapGroup("/api/admin/menus").RequireAuthorization(p => p.RequireRole("admin", "manager")).WithTags("Menu admin");

            admin.MapGet("/", async (AppDbContext db) =>
            {
                var menus = await db.MenuCards.Where(m => m.OutletId == db.CurrentOutletId).OrderBy(m => m.SortOrder).ThenBy(m => m.Name).ToListAsync();
                var links = await LinksFor(db, menus.Select(m => m.Id).ToList());
                var outlet = await db.Outlets.AsNoTracking().FirstOrDefaultAsync(o => o.Id == db.CurrentOutletId);
                return Results.Ok(new { menus = menus.Select(m => ToDto(m, links)).ToList(), defaultMenuId = outlet?.GetSettings().DefaultMenuId });
            }).WithName("GetMenuCardsAdmin").WithSummary("All menus of this outlet with their categories, including turned off");

            admin.MapPost("/", async (MenuCardRequest req, AppDbContext db) =>
            {
                var errors = await Validate(db, req, null);
                if (errors.Count > 0) return Results.ValidationProblem(errors);
                var menu = new MenuCard { Name = req.Name!.Trim(), SortOrder = req.SortOrder, IsActive = req.IsActive };
                db.MenuCards.Add(menu);
                await db.SaveChangesAsync();
                SetCategories(db, menu.Id, req.CategoryIds);
                await db.SaveChangesAsync();
                return Results.Created($"/api/admin/menus/{menu.Id}", ToDto(menu, await LinksFor(db, new List<int> { menu.Id })));
            }).WithName("CreateMenuCard").WithSummary("Add a menu (a set of categories)");

            admin.MapPut("/{id:int}", async (int id, MenuCardRequest req, AppDbContext db) =>
            {
                var menu = await db.MenuCards.FirstOrDefaultAsync(m => m.Id == id && m.OutletId == db.CurrentOutletId);
                if (menu == null) return Results.NotFound();
                var errors = await Validate(db, req, id);
                if (errors.Count > 0) return Results.ValidationProblem(errors);
                menu.Name = req.Name!.Trim();
                menu.SortOrder = req.SortOrder;
                menu.IsActive = req.IsActive;
                // Left out by an older screen: keep the categories.
                if (req.CategoryIds != null)
                {
                    db.MenuCardCategories.RemoveRange(await db.MenuCardCategories.Where(l => l.MenuCardId == id).ToListAsync());
                    await db.SaveChangesAsync();
                    SetCategories(db, id, req.CategoryIds);
                }
                await db.SaveChangesAsync();
                return Results.Ok(ToDto(menu, await LinksFor(db, new List<int> { id })));
            }).WithName("UpdateMenuCard").WithSummary("Rename, reorder or turn off a menu, or change its categories");

            admin.MapDelete("/{id:int}", async (int id, AppDbContext db) =>
            {
                var menu = await db.MenuCards.FirstOrDefaultAsync(m => m.Id == id && m.OutletId == db.CurrentOutletId);
                if (menu == null) return Results.NotFound();
                db.MenuCardCategories.RemoveRange(await db.MenuCardCategories.Where(l => l.MenuCardId == id).ToListAsync());
                db.MenuCards.Remove(menu);
                var outlet = await db.Outlets.FirstOrDefaultAsync(o => o.Id == db.CurrentOutletId);
                if (outlet != null && outlet.GetSettings().DefaultMenuId == id)
                {
                    var settings = outlet.GetSettings();
                    settings.DefaultMenuId = null;
                    outlet.Settings = settings.ToJson();
                }
                await db.SaveChangesAsync();
                return Results.NoContent();
            }).WithName("DeleteMenuCard").WithSummary("Delete a menu (its categories and dishes stay)");

            admin.MapPut("/default", async (DefaultMenuRequest req, AppDbContext db) =>
            {
                if (req.MenuId is int menuId && !await db.MenuCards.AnyAsync(m => m.Id == menuId && m.IsActive && m.OutletId == db.CurrentOutletId))
                    return Results.ValidationProblem(new Dictionary<string, string[]> { ["menuId"] = new[] { "Choose a menu that is turned on." } });
                var outlet = await db.Outlets.FirstOrDefaultAsync(o => o.Id == db.CurrentOutletId);
                if (outlet == null) return Results.NotFound();
                var settings = outlet.GetSettings();
                settings.DefaultMenuId = req.MenuId;
                outlet.Settings = settings.ToJson();
                await db.SaveChangesAsync();
                return Results.Ok(new { defaultMenuId = req.MenuId });
            }).WithName("SetDefaultMenuCard").WithSummary("Choose the menu QR guests see (empty = every category)");

            return app;
        }

        private static async Task<Dictionary<string, string[]>> Validate(AppDbContext db, MenuCardRequest req, int? id)
        {
            var errors = new Dictionary<string, string[]>();
            var name = req.Name?.Trim() ?? string.Empty;
            if (name.Length == 0) errors["name"] = new[] { "Name is required." };
            else if (name.Length > NameMax) errors["name"] = new[] { $"Name can be at most {NameMax} characters." };
            else
            {
                var lower = name.ToLowerInvariant();
                var taken = await db.MenuCards.Where(m => m.OutletId == db.CurrentOutletId && m.Id != (id ?? 0)).Select(m => m.Name).ToListAsync();
                if (taken.Any(n => n.ToLowerInvariant() == lower)) errors["name"] = new[] { "A menu with this name already exists." };
            }
            var ids = req.CategoryIds ?? new List<int>();
            if (ids.Distinct().Count() != ids.Count) errors["categoryIds"] = new[] { "Each category can be ticked once." };
            else if (ids.Count > 0)
            {
                var known = await db.MenuCategories.Where(c => ids.Contains(c.Id) && c.OutletId == db.CurrentOutletId).CountAsync();
                if (known != ids.Count) errors["categoryIds"] = new[] { "A category is not on this menu any more. Open the page again." };
            }
            return errors;
        }

        private static void SetCategories(AppDbContext db, int menuId, List<int>? categoryIds)
        {
            foreach (var categoryId in categoryIds ?? new List<int>())
                db.MenuCardCategories.Add(new MenuCardCategory { MenuCardId = menuId, CategoryId = categoryId });
        }

        private static async Task<Dictionary<int, List<int>>> LinksFor(AppDbContext db, List<int> menuIds) =>
            (await db.MenuCardCategories.Where(l => menuIds.Contains(l.MenuCardId)).ToListAsync())
                .GroupBy(l => l.MenuCardId).ToDictionary(g => g.Key, g => g.Select(l => l.CategoryId).OrderBy(x => x).ToList());

        private static MenuCardDto ToDto(MenuCard m, Dictionary<int, List<int>> links) =>
            new(m.Id, m.Name, m.SortOrder, m.IsActive, links.TryGetValue(m.Id, out var ids) ? ids : new List<int>());
    }
}
