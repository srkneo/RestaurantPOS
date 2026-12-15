using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Interfaces;
using POSSystem.Models;

namespace POSSystem.Menu
{
    public record CategoryDto(int Id, string Name, int SortOrder, bool IsActive, string? AvailableFrom = null, string? AvailableTo = null);
    public record CategoryRequest(string? Name, int SortOrder, bool IsActive = true, string? AvailableFrom = null, string? AvailableTo = null);
    public record MenuItemAdminDto(int Id, string Name, decimal Price, int? CategoryId, string Category, string? Description,
        bool IsVeg, bool IsAvailable, decimal TaxRate, int SortOrder, int? StationId = null, string SellUnit = "piece", bool IsFavorite = false, long? PhotoVersion = null,
        string? PhotoCredit = null, string? PhotoCreditUrl = null, string? ShortCode = null, bool OutsideGst = false, bool BuyOneGetOne = false);
    // ShortCode (SC1): left out or null = keep the saved code (older screens); empty = no code.
    public record MenuItemRequest(string? Name, decimal Price, int? CategoryId, string? Description, bool IsVeg, bool IsAvailable, decimal TaxRate, int SortOrder,
        int? StationId = null, string? SellUnit = null, string? ShortCode = null, bool? OutsideGst = null, bool? BuyOneGetOne = null);
    public record AvailabilityRequest(bool IsAvailable);
    public record FavoriteRequest(bool IsFavorite);

    public static class MenuEndpoints
    {
        private static readonly decimal[] GstRates = { 0m, 5m, 12m, 18m, 28m };

        public static WebApplication MapMenuEndpoints(this WebApplication app)
        {
            // POS: items that can be sold right now.
            app.MapGet("/api/menuitems", async (int? menuId, IMenuItemService menuItemService, AppDbContext db) =>
            {
                // MENU2a: with menuId only that menu's categories; an unknown or turned-off menu is 404.
                HashSet<int>? inMenu = null;
                if (menuId is int chosen && (inMenu = await MenuCards.CategoryIdsFor(db, chosen)) == null) return Results.NotFound();
                // Time-based menu: items of a category outside its serving hours are not offered right now.
                var closed = await MenuHours.ClosedCategoryIds(db);
                var items = (await menuItemService.GetMenuItems()).Where(i => i.CategoryId == null || !closed.Contains(i.CategoryId.Value))
                    .Where(i => inMenu == null || (i.CategoryId != null && inMenu.Contains(i.CategoryId.Value))).ToList();
                var itemIds = items.Select(i => i.Id).ToList();
                var options = await MenuOptions.ForItems(db, itemIds);
                var includes = await Combos.IncludesFor(db, itemIds);
                var photoVersions = await MenuPhotos.VersionsFor(db, itemIds);
                return Results.Ok(items.Select(i => MenuOptions.ToPosDto(i, options, includes, photoVersions)).ToList());
            })
                .WithName("GetMenuItems").WithSummary("List menu items with their sizes and extras");

            // Owner and manager: full menu, including sold-out items.
            var admin = app.MapGroup("/api/admin/menu").RequireAuthorization(p => p.RequireRole("admin", "manager")).WithTags("Menu admin");

            admin.MapGet("/categories", async (AppDbContext db) =>
                Results.Ok(await db.MenuCategories.Where(c => c.OutletId == db.CurrentOutletId)
                    .OrderBy(c => c.SortOrder).ThenBy(c => c.Name)
                    .Select(c => new CategoryDto(c.Id, c.Name, c.SortOrder, c.IsActive, MenuHours.Text(c.AvailableFrom), MenuHours.Text(c.AvailableTo))).ToListAsync()))
                .WithName("GetMenuCategories").WithSummary("List menu categories");

            admin.MapPost("/categories", async (CategoryRequest req, AppDbContext db) =>
            {
                var errors = await ValidateCategory(db, req, null);
                if (errors.Count > 0) return Results.ValidationProblem(errors);
                var category = new MenuCategory
                {
                    Name = req.Name!.Trim(), SortOrder = req.SortOrder, IsActive = req.IsActive,
                    AvailableFrom = MenuHours.Parse(req.AvailableFrom), AvailableTo = MenuHours.Parse(req.AvailableTo)
                };
                db.MenuCategories.Add(category);
                await db.SaveChangesAsync();
                return Results.Created($"/api/admin/menu/categories/{category.Id}", CategoryToDto(category));
            }).WithName("CreateMenuCategory").WithSummary("Add a menu category");

            admin.MapPut("/categories/{id:int}", async (int id, CategoryRequest req, AppDbContext db) =>
            {
                var category = await db.MenuCategories.FirstOrDefaultAsync(c => c.Id == id);
                if (category == null) return Results.NotFound();
                var errors = await ValidateCategory(db, req, id);
                if (errors.Count > 0) return Results.ValidationProblem(errors);
                category.Name = req.Name!.Trim();
                category.SortOrder = req.SortOrder;
                category.IsActive = req.IsActive;
                category.AvailableFrom = MenuHours.Parse(req.AvailableFrom);
                category.AvailableTo = MenuHours.Parse(req.AvailableTo);
                // Keep the category name copied on items in step.
                foreach (var item in await db.MenuItems.Where(m => m.CategoryId == id).ToListAsync()) item.Category = category.Name;
                await db.SaveChangesAsync();
                return Results.Ok(CategoryToDto(category));
            }).WithName("UpdateMenuCategory").WithSummary("Rename or reorder a menu category, or set its serving hours");

            admin.MapGet("/items", async (AppDbContext db) =>
            {
                var categories = await db.MenuCategories.ToDictionaryAsync(c => c.Id);
                var items = await db.MenuItems.Where(m => m.OutletId == db.CurrentOutletId && !m.IsDeleted).ToListAsync();
                var photoMeta = await MenuPhotos.MetaFor(db, items.Select(m => m.Id).ToList());
                return Results.Ok(items
                    .OrderBy(m => m.CategoryId.HasValue && categories.TryGetValue(m.CategoryId.Value, out var c) ? c.SortOrder : int.MaxValue)
                    .ThenBy(m => m.SortOrder).ThenBy(m => m.Name)
                    .Select(m =>
                    {
                        photoMeta.TryGetValue(m.Id, out var meta);
                        return ToDto(m, meta?.Version, meta?.Credit, meta?.CreditUrl);
                    }));
            }).WithName("GetMenuAdminItems").WithSummary("List all menu items, including sold out");

            admin.MapPost("/items", async (MenuItemRequest req, AppDbContext db) =>
            {
                var (errors, category) = await ValidateItem(db, req, 0);
                if (errors.Count > 0) return Results.ValidationProblem(errors);
                var item = new MenuItem();
                Apply(item, req, category!);
                db.MenuItems.Add(item);
                await db.SaveChangesAsync();
                return Results.Created($"/api/admin/menu/items/{item.Id}", ToDto(item));
            }).WithName("CreateMenuItem").WithSummary("Add a menu item");

            admin.MapPut("/items/{id:int}", async (int id, MenuItemRequest req, AppDbContext db) =>
            {
                var item = await db.MenuItems.FirstOrDefaultAsync(m => m.Id == id && !m.IsDeleted);
                if (item == null) return Results.NotFound();
                var (errors, category) = await ValidateItem(db, req, id);
                if (errors.Count > 0) return Results.ValidationProblem(errors);
                Apply(item, req, category!);
                await db.SaveChangesAsync();
                return Results.Ok(ToDto(item));
            }).WithName("UpdateMenuItem").WithSummary("Change a menu item");

            admin.MapPut("/items/{id:int}/availability", async (int id, AvailabilityRequest req, AppDbContext db) =>
            {
                var item = await db.MenuItems.FirstOrDefaultAsync(m => m.Id == id && !m.IsDeleted);
                if (item == null) return Results.NotFound();
                item.IsAvailable = req.IsAvailable;
                await db.SaveChangesAsync();
                return Results.Ok(ToDto(item));
            }).WithName("SetMenuItemAvailability").WithSummary("Mark an item sold out or available again");

            admin.MapPut("/items/{id:int}/favorite", async (int id, FavoriteRequest req, AppDbContext db) =>
            {
                var item = await db.MenuItems.FirstOrDefaultAsync(m => m.Id == id && !m.IsDeleted);
                if (item == null) return Results.NotFound();
                if (req.IsFavorite && !item.IsFavorite)
                {
                    var count = await db.MenuItems.CountAsync(m => m.OutletId == db.CurrentOutletId && !m.IsDeleted && m.IsFavorite);
                    if (count >= 24)
                        return Results.BadRequest(new { message = "You can have up to 24 favourite dishes. Remove one first." });
                }
                item.IsFavorite = req.IsFavorite;
                await db.SaveChangesAsync();
                return Results.Ok(new { id = item.Id, isFavorite = item.IsFavorite });
            }).WithName("SetMenuItemFavorite").WithSummary("Mark or unmark a dish as a favourite (shown first on the POS)");

            admin.MapDelete("/items/{id:int}", async (int id, AppDbContext db) =>
            {
                var item = await db.MenuItems.FirstOrDefaultAsync(m => m.Id == id && !m.IsDeleted);
                if (item == null) return Results.NotFound();
                // Soft delete: past orders and bills keep pointing at the item.
                item.IsDeleted = true;
                item.IsAvailable = false;
                // SC1: a removed dish frees its short code.
                item.ShortCode = null;
                await db.SaveChangesAsync();
                return Results.NoContent();
            }).WithName("DeleteMenuItem").WithSummary("Remove an item from the menu");

            // SC1: number the dishes without a code 1, 2, 3 ... in menu order, skipping numbers in use; existing codes never change.
            admin.MapPost("/items/short-codes/number", async (AppDbContext db) =>
                Results.Ok(new { numbered = await MenuShortCodes.NumberMissing(db) }))
                .WithName("NumberMenuShortCodes").WithSummary("Give numbers to menu items without a short code");

            app.MapMenuOptionsEndpoints();
            app.MapStationEndpoints();
            app.MapComboEndpoints();
            app.MapMenuPhotoEndpoints();
            app.MapPixabayPhotoEndpoints();
            return app;
        }

        private static MenuItemAdminDto ToDto(MenuItem m, long? photoVersion = null, string? photoCredit = null, string? photoCreditUrl = null) =>
            new(m.Id, m.Name, m.Price, m.CategoryId, m.Category, m.Description, m.IsVeg, m.IsAvailable, m.TaxRate, m.SortOrder, m.StationId, m.SellUnit, m.IsFavorite, photoVersion, photoCredit, photoCreditUrl, m.ShortCode,
                m.OutsideGst, m.BuyOneGetOne);

        private static void Apply(MenuItem item, MenuItemRequest req, MenuCategory category)
        {
            item.Name = req.Name!.Trim();
            item.Price = Math.Round(req.Price, 2);
            item.CategoryId = category.Id;
            item.Category = category.Name;
            item.Description = string.IsNullOrWhiteSpace(req.Description) ? null : req.Description.Trim();
            item.IsVeg = req.IsVeg;
            item.IsAvailable = req.IsAvailable;
            item.TaxRate = req.TaxRate;
            item.SortOrder = req.SortOrder;
            item.StationId = req.StationId is > 0 ? req.StationId : null;
            // Left out by older screens: keep what is saved. Anything unknown means by the piece.
            if (req.SellUnit != null) item.SellUnit = req.SellUnit is "kg" or "litre" ? req.SellUnit : "piece";
            // SC1: left out = keep the saved code; ValidateItem has checked it already.
            if (req.ShortCode != null && MenuShortCodes.TryNormalize(req.ShortCode, out var shortCode)) item.ShortCode = shortCode;
            // GST1a3a: left out = keep; outside GST = alcohol and other items under state VAT, billed on their own bill.
            if (req.OutsideGst is { } outsideGst) item.OutsideGst = outsideGst;
            // BOGO1a: left out = keep.
            if (req.BuyOneGetOne is { } bogo) item.BuyOneGetOne = bogo;
        }

        private static CategoryDto CategoryToDto(MenuCategory c) =>
            new(c.Id, c.Name, c.SortOrder, c.IsActive, MenuHours.Text(c.AvailableFrom), MenuHours.Text(c.AvailableTo));

        private static async Task<Dictionary<string, string[]>> ValidateCategory(AppDbContext db, CategoryRequest req, int? id)
        {
            var errors = new Dictionary<string, string[]>();
            if (!MenuHours.TryParse(req.AvailableFrom, out _) || !MenuHours.TryParse(req.AvailableTo, out _))
                errors["availablefrom"] = new[] { "Enter times like 07:00 or 22:30." };
            else if (string.IsNullOrWhiteSpace(req.AvailableFrom) != string.IsNullOrWhiteSpace(req.AvailableTo))
                errors["availablefrom"] = new[] { "Enter both times, or leave both empty to serve all day." };
            var name = req.Name?.Trim();
            if (string.IsNullOrEmpty(name) || name.Length > 100)
                errors["name"] = new[] { "Enter a name of up to 100 characters." };
            else if (await db.MenuCategories.AnyAsync(c => c.OutletId == db.CurrentOutletId && c.Name == name && c.Id != id))
                errors["name"] = new[] { "A category with this name already exists." };
            return errors;
        }

        private static async Task<(Dictionary<string, string[]> Errors, MenuCategory? Category)> ValidateItem(AppDbContext db, MenuItemRequest req, int id)
        {
            var errors = new Dictionary<string, string[]>();
            if (string.IsNullOrWhiteSpace(req.Name) || req.Name.Trim().Length > 100)
                errors["name"] = new[] { "Enter a name of up to 100 characters." };
            if (req.Price < 0 || req.Price > 100000)
                errors["price"] = new[] { "Enter a price between 0 and 100000." };
            if (!GstRates.Contains(req.TaxRate))
                errors["taxrate"] = new[] { "GST rate must be 0, 5, 12, 18 or 28." };
            if (req.Description is { Length: > 500 })
                errors["description"] = new[] { "The description can be at most 500 characters." };
            if (!MenuShortCodes.TryNormalize(req.ShortCode, out var shortCode))
                errors["shortcode"] = new[] { MenuShortCodes.BadCodeMessage };
            else if (shortCode != null)
            {
                var usedBy = await db.MenuItems
                    .Where(m => m.OutletId == db.CurrentOutletId && !m.IsDeleted && m.ShortCode == shortCode && m.Id != id)
                    .Select(m => m.Name).FirstOrDefaultAsync();
                if (usedBy != null) errors["shortcode"] = new[] { MenuShortCodes.TakenMessage(shortCode, usedBy) };
            }

            MenuCategory? category = null;
            if (req.CategoryId is not > 0 || (category = await db.MenuCategories.FirstOrDefaultAsync(c => c.Id == req.CategoryId)) == null)
                errors["categoryid"] = new[] { "Choose a category." };
            if (req.StationId is > 0 && !await db.KitchenStations.AnyAsync(s => s.Id == req.StationId && s.OutletId == db.CurrentOutletId))
                errors["stationid"] = new[] { "Choose a kitchen station from the list." };
            return (errors, category);
        }
    }
}
