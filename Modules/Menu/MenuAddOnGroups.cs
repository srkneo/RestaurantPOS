using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Menu
{
    // ADD1a (Mahesh, 10 Dec, seen in Petpooja): add-on groups with rules for pizza and similar dishes. A group (Crust,
    // Toppings) is made once and attached to many dishes; editing it changes it for every dish. Old extras (ItemAddOn)
    // keep working without a group.
    public record AddOnSizePriceDto(string Size, decimal Price);
    public record AddOnChoiceDto(int Id, string Name, decimal Price, bool IsAvailable, List<AddOnSizePriceDto> SizePrices);
    public record AddOnGroupDto(int Id, string Name, int MinChoices, int MaxChoices, bool IsAvailable, List<AddOnChoiceDto> Choices,
        int UsedBy = 0, List<int>? MenuItemIds = null);

    public record AddOnSizePriceRequest(string? Size, decimal Price);
    public record AddOnChoiceRequest(int? Id, string? Name, decimal Price, bool IsAvailable = true, List<AddOnSizePriceRequest>? SizePrices = null);
    public record AddOnGroupRequest(string? Name, int MinChoices, int MaxChoices, bool IsAvailable = true, List<AddOnChoiceRequest>? Choices = null);
    public record ItemAddOnGroupsRequest(List<int>? GroupIds);

    // Cloud-to-shop menu sync of the groups (ids are cloud ids).
    public record SyncAddOnSizePrice(string Size, decimal Price);
    public record SyncAddOnChoice(int Id, string Name, decimal Price, int SortOrder, bool IsAvailable, List<SyncAddOnSizePrice>? SizePrices);
    public record SyncAddOnLink(int MenuItemId, int SortOrder);
    public record SyncAddOnGroup(int Id, string Name, int MinChoices, int MaxChoices, int SortOrder, bool IsAvailable,
        List<SyncAddOnChoice>? Choices, List<SyncAddOnLink>? Links);

    // What the choices of one order line add: their ids (group by group), their price and the text for the KOT and bill.
    public record AddOnGroupPick(List<int> Ids, decimal Price, string? Text);

    // The groups, choices, size prices and dish links needed for a set of dishes.
    public class AddOnGroupSet
    {
        public List<AddOnGroup> Groups { get; init; } = new();
        public List<AddOnChoice> Choices { get; init; } = new();
        public List<AddOnChoiceSizePrice> SizePrices { get; init; } = new();
        public List<MenuItemAddOnGroup> Links { get; init; } = new();

        // The switched-on groups of a dish, in the dish's order.
        public List<AddOnGroup> GroupsOf(int menuItemId)
        {
            var result = new List<AddOnGroup>();
            foreach (var link in Links.Where(x => x.MenuItemId == menuItemId).OrderBy(x => x.SortOrder).ThenBy(x => x.Id))
            {
                var group = Groups.FirstOrDefault(x => x.Id == link.AddOnGroupId);
                if (group != null && group.IsAvailable && !result.Contains(group)) result.Add(group);
            }
            return result;
        }

        // The price of a choice for the chosen size name; no size price (or no size) = the choice's own price.
        public decimal PriceOf(AddOnChoice choice, string? sizeName)
        {
            if (sizeName != null)
            {
                var sized = SizePrices.FirstOrDefault(x => x.AddOnChoiceId == choice.Id
                    && string.Equals(x.SizeName, sizeName, StringComparison.OrdinalIgnoreCase));
                if (sized != null) return sized.Price;
            }
            return choice.Price;
        }

        public AddOnGroupDto ToDto(AddOnGroup group, int usedBy = 0, List<int>? menuItemIds = null) =>
            new(group.Id, group.Name, group.MinChoices, group.MaxChoices, group.IsAvailable,
                Choices.Where(x => x.AddOnGroupId == group.Id).OrderBy(x => x.SortOrder).ThenBy(x => x.Id)
                    .Select(c => new AddOnChoiceDto(c.Id, c.Name, c.Price, c.IsAvailable,
                        SizePrices.Where(x => x.AddOnChoiceId == c.Id).OrderBy(x => x.Id)
                            .Select(x => new AddOnSizePriceDto(x.SizeName, x.Price)).ToList())).ToList(),
                usedBy, menuItemIds);

        // What the POS and QR menu get for one dish.
        public List<AddOnGroupDto> DtosFor(int menuItemId) => GroupsOf(menuItemId).Select(g => ToDto(g)).ToList();
    }

    public static class MenuAddOnGroups
    {
        public const int MaxGroupsPerDish = 10;
        public const int MaxChoicesPerGroup = 30;
        public const int MaxSizePrices = 10;
        public const int MaxPick = 20;
        public const int MaxChoicesPerLine = 40;

        public static async Task<AddOnGroupSet> ForItems(AppDbContext db, List<int> menuItemIds)
        {
            var links = await db.MenuItemAddOnGroups.Where(x => menuItemIds.Contains(x.MenuItemId)).ToListAsync();
            return await Fill(db, links, links.Select(x => x.AddOnGroupId).Distinct().ToList());
        }

        private static async Task<AddOnGroupSet> Fill(AppDbContext db, List<MenuItemAddOnGroup> links, List<int> groupIds)
        {
            if (groupIds.Count == 0) return new AddOnGroupSet { Links = links };
            var groups = await db.AddOnGroups.Where(x => groupIds.Contains(x.Id)).ToListAsync();
            var choices = await db.AddOnChoices.Where(x => groupIds.Contains(x.AddOnGroupId)).ToListAsync();
            var choiceIds = choices.Select(x => x.Id).ToList();
            var sizePrices = await db.AddOnChoiceSizePrices.Where(x => choiceIds.Contains(x.AddOnChoiceId)).ToListAsync();
            return new AddOnGroupSet { Groups = groups, Choices = choices, SizePrices = sizePrices, Links = links };
        }

        // The choices of one order line, checked against every group of the dish:
        // fewer than Min or more than Max is refused, a choice of another dish or a sold-out choice is refused.
        public static AddOnGroupPick Pick(List<int>? choiceIds, MenuItem item, ItemVariant? variant, AddOnGroupSet? set)
        {
            var chosen = (choiceIds ?? new List<int>()).Distinct().ToList();
            var groups = set == null ? new List<AddOnGroup>() : set.GroupsOf(item.Id);
            if (chosen.Count == 0 && groups.Count == 0) return new AddOnGroupPick(new List<int>(), 0m, null);
            if (chosen.Count > MaxChoicesPerLine) throw new ArgumentException($"Too many choices for {item.Name}.");

            var picked = new List<AddOnChoice>();
            foreach (var id in chosen)
            {
                var choice = set?.Choices.FirstOrDefault(x => x.Id == id && groups.Any(g => g.Id == x.AddOnGroupId));
                if (choice == null) throw new ArgumentException($"A choice made for {item.Name} is not on the menu.");
                if (!choice.IsAvailable) throw new ArgumentException($"{choice.Name} is not available now.");
                picked.Add(choice);
            }

            var ids = new List<int>();
            var price = 0m;
            var parts = new List<string>();
            foreach (var group in groups)
            {
                var inGroup = picked.Where(x => x.AddOnGroupId == group.Id).OrderBy(x => x.SortOrder).ThenBy(x => x.Id).ToList();
                if (inGroup.Count < group.MinChoices)
                    throw new ArgumentException(group.MinChoices == group.MaxChoices
                        ? $"Choose {group.MinChoices} {group.Name} for {item.Name}."
                        : $"Choose at least {group.MinChoices} {group.Name} for {item.Name}.");
                if (inGroup.Count > group.MaxChoices)
                    throw new ArgumentException($"Choose at most {group.MaxChoices} {group.Name} for {item.Name}.");
                if (inGroup.Count == 0) continue;
                ids.AddRange(inGroup.Select(x => x.Id));
                price += inGroup.Sum(x => set!.PriceOf(x, variant?.Name));
                parts.Add($"{group.Name}: {string.Join(" & ", inGroup.Select(x => x.Name))}");
            }
            return new AddOnGroupPick(ids, price, parts.Count > 0 ? string.Join(", ", parts) : null);
        }

        private static bool PriceOk(decimal price) => price >= 0 && price <= MenuOptions.MaxPrice && decimal.Round(price, 2) == price;

        public static async Task<Dictionary<string, string[]>> Validate(AppDbContext db, AddOnGroupRequest req, int? groupId)
        {
            var errors = new Dictionary<string, string[]>();
            var name = req.Name?.Trim() ?? "";
            if (name == "") errors["name"] = new[] { "Enter a group name." };
            else if (name.Length > 40) errors["name"] = new[] { "Keep the group name under 40 characters." };
            else
            {
                var lower = name.ToLower();
                if (await db.AddOnGroups.AnyAsync(x => x.Id != groupId && x.Name.ToLower() == lower))
                    errors["name"] = new[] { $"There is already a group called {name}." };
            }

            if (req.MinChoices < 0 || req.MinChoices > MaxPick) errors["minChoices"] = new[] { $"Min is 0 to {MaxPick}." };
            if (req.MaxChoices < 1 || req.MaxChoices > MaxPick) errors["maxChoices"] = new[] { $"Max is 1 to {MaxPick}." };
            else if (req.MaxChoices < req.MinChoices) errors["maxChoices"] = new[] { "Max must be at least Min." };

            var choices = req.Choices ?? new List<AddOnChoiceRequest>();
            var problems = new List<string>();
            if (choices.Count == 0 || choices.Count > MaxChoicesPerGroup) problems.Add($"Add 1 to {MaxChoicesPerGroup} choices.");
            else if (req.MinChoices > choices.Count) problems.Add($"Min {req.MinChoices} is more than the {choices.Count} choices.");
            var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            for (var i = 0; i < choices.Count; i++)
            {
                var row = i + 1;
                var choiceName = choices[i].Name?.Trim() ?? "";
                if (choiceName == "") problems.Add($"Row {row}: enter a name.");
                else if (choiceName.Length > 40) problems.Add($"Row {row}: keep the name under 40 characters.");
                else if (!names.Add(choiceName)) problems.Add($"Row {row}: {choiceName} is there twice.");
                if (!PriceOk(choices[i].Price)) problems.Add($"Row {row}: enter a price between 0 and {MenuOptions.MaxPrice:0} (at most 2 decimals).");

                var sizes = choices[i].SizePrices ?? new List<AddOnSizePriceRequest>();
                if (sizes.Count > MaxSizePrices) problems.Add($"Row {row}: at most {MaxSizePrices} size prices.");
                var sizeNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var sizePrice in sizes)
                {
                    var size = sizePrice.Size?.Trim() ?? "";
                    if (size == "" || size.Length > 40) problems.Add($"Row {row}: enter the size name (up to 40 characters).");
                    else if (!sizeNames.Add(size)) problems.Add($"Row {row}: size {size} is there twice.");
                    if (!PriceOk(sizePrice.Price)) problems.Add($"Row {row}: enter the {size} price between 0 and {MenuOptions.MaxPrice:0} (at most 2 decimals).");
                }
            }
            if (problems.Count > 0) errors["choices"] = problems.ToArray();
            return errors;
        }

        // Saves the group and replaces its choices with the list sent: rows with a known Id are changed, rows without one
        // are added, missing rows are removed. Size prices are rebuilt. Past orders keep the names and prices they were sold with.
        private static async Task<AddOnGroup> Save(AppDbContext db, AddOnGroup group, AddOnGroupRequest req)
        {
            group.Name = req.Name!.Trim();
            group.MinChoices = req.MinChoices;
            group.MaxChoices = req.MaxChoices;
            group.IsAvailable = req.IsAvailable;
            if (group.Id == 0) db.AddOnGroups.Add(group);
            await db.SaveChangesAsync();

            var existing = await db.AddOnChoices.Where(x => x.AddOnGroupId == group.Id).ToListAsync();
            var existingIds = existing.Select(x => x.Id).ToList();
            db.AddOnChoiceSizePrices.RemoveRange(await db.AddOnChoiceSizePrices.Where(x => existingIds.Contains(x.AddOnChoiceId)).ToListAsync());
            var wanted = req.Choices ?? new List<AddOnChoiceRequest>();
            db.AddOnChoices.RemoveRange(existing.Where(x => !wanted.Any(w => w.Id == x.Id)));

            var saved = new List<KeyValuePair<AddOnChoice, List<AddOnSizePriceRequest>>>();
            for (var i = 0; i < wanted.Count; i++)
            {
                var w = wanted[i];
                var row = existing.FirstOrDefault(x => x.Id == w.Id && saved.All(p => p.Key != x));
                if (row == null) { row = new AddOnChoice { AddOnGroupId = group.Id }; db.AddOnChoices.Add(row); }
                row.Name = w.Name!.Trim();
                row.Price = w.Price;
                row.IsAvailable = w.IsAvailable;
                row.SortOrder = i;
                saved.Add(new KeyValuePair<AddOnChoice, List<AddOnSizePriceRequest>>(row, w.SizePrices ?? new List<AddOnSizePriceRequest>()));
            }
            await db.SaveChangesAsync();

            foreach (var pair in saved)
                foreach (var sizePrice in pair.Value)
                    db.AddOnChoiceSizePrices.Add(new AddOnChoiceSizePrice { AddOnChoiceId = pair.Key.Id, SizeName = sizePrice.Size!.Trim(), Price = sizePrice.Price });
            await db.SaveChangesAsync();
            return group;
        }

        // All groups (or one) with their choices and the dishes (not deleted) they are attached to.
        private static async Task<List<AddOnGroupDto>> LoadAll(AppDbContext db, int? onlyId = null)
        {
            var groups = await db.AddOnGroups.Where(x => onlyId == null || x.Id == onlyId)
                .OrderBy(x => x.SortOrder).ThenBy(x => x.Id).ToListAsync();
            var groupIds = groups.Select(x => x.Id).ToList();
            var liveItems = await db.MenuItems.Where(m => !m.IsDeleted).Select(m => m.Id).ToListAsync();
            var links = (await db.MenuItemAddOnGroups.Where(x => groupIds.Contains(x.AddOnGroupId)).ToListAsync())
                .Where(x => liveItems.Contains(x.MenuItemId)).ToList();
            var set = await Fill(db, links, groupIds);
            return groups.Select(g =>
            {
                var itemIds = links.Where(x => x.AddOnGroupId == g.Id).Select(x => x.MenuItemId).Distinct().OrderBy(x => x).ToList();
                return set.ToDto(g, itemIds.Count, itemIds);
            }).ToList();
        }

        private static Task<List<int>> LinkedIds(AppDbContext db, int menuItemId) =>
            db.MenuItemAddOnGroups.Where(x => x.MenuItemId == menuItemId)
                .OrderBy(x => x.SortOrder).ThenBy(x => x.Id).Select(x => x.AddOnGroupId).ToListAsync();

        public static WebApplication MapAddOnGroupEndpoints(this WebApplication app)
        {
            var admin = app.MapGroup("/api/admin/menu/addon-groups")
                .RequireAuthorization(p => p.RequireRole("admin", "manager")).WithTags("Menu admin");

            admin.MapGet("/", async (AppDbContext db) => Results.Ok(await LoadAll(db)))
                .WithName("ListAddOnGroups").WithSummary("Add-on groups with their choices, size prices and dishes");

            admin.MapGet("/{groupId:int}", async (int groupId, AppDbContext db) =>
            {
                var found = await LoadAll(db, groupId);
                return found.Count == 0 ? Results.NotFound() : Results.Ok(found[0]);
            }).WithName("GetAddOnGroup").WithSummary("One add-on group");

            admin.MapPost("/", async (AddOnGroupRequest req, AppDbContext db) =>
            {
                var errors = await Validate(db, req, null);
                if (errors.Count > 0) return Results.ValidationProblem(errors);
                var sortOrder = await db.AddOnGroups.CountAsync();
                var group = await Save(db, new AddOnGroup { SortOrder = sortOrder }, req);
                return Results.Created($"/api/admin/menu/addon-groups/{group.Id}", (await LoadAll(db, group.Id))[0]);
            }).WithName("CreateAddOnGroup").WithSummary("Make an add-on group (Crust, Toppings ...)");

            admin.MapPut("/{groupId:int}", async (int groupId, AddOnGroupRequest req, AppDbContext db) =>
            {
                var group = await db.AddOnGroups.FirstOrDefaultAsync(x => x.Id == groupId);
                if (group == null) return Results.NotFound();
                var errors = await Validate(db, req, groupId);
                if (errors.Count > 0) return Results.ValidationProblem(errors);
                await Save(db, group, req);
                return Results.Ok((await LoadAll(db, groupId))[0]);
            }).WithName("SaveAddOnGroup").WithSummary("Change an add-on group for every dish it is attached to");

            admin.MapDelete("/{groupId:int}", async (int groupId, AppDbContext db) =>
            {
                var group = await db.AddOnGroups.FirstOrDefaultAsync(x => x.Id == groupId);
                if (group == null) return Results.NotFound();
                var choices = await db.AddOnChoices.Where(x => x.AddOnGroupId == groupId).ToListAsync();
                var choiceIds = choices.Select(x => x.Id).ToList();
                db.AddOnChoiceSizePrices.RemoveRange(await db.AddOnChoiceSizePrices.Where(x => choiceIds.Contains(x.AddOnChoiceId)).ToListAsync());
                db.AddOnChoices.RemoveRange(choices);
                db.MenuItemAddOnGroups.RemoveRange(await db.MenuItemAddOnGroups.Where(x => x.AddOnGroupId == groupId).ToListAsync());
                db.AddOnGroups.Remove(group);
                await db.SaveChangesAsync();
                return Results.NoContent();
            }).WithName("DeleteAddOnGroup").WithSummary("Delete an add-on group (past bills keep their text and prices)");

            var items = app.MapGroup("/api/admin/menu/items/{id:int}/addon-groups")
                .RequireAuthorization(p => p.RequireRole("admin", "manager")).WithTags("Menu admin");

            items.MapGet("/", async (int id, AppDbContext db) =>
            {
                if (!await db.MenuItems.AnyAsync(m => m.Id == id && !m.IsDeleted)) return Results.NotFound();
                return Results.Ok(new { groupIds = await LinkedIds(db, id) });
            }).WithName("GetItemAddOnGroups").WithSummary("The add-on groups attached to a dish");

            items.MapPut("/", async (int id, ItemAddOnGroupsRequest req, AppDbContext db) =>
            {
                if (!await db.MenuItems.AnyAsync(m => m.Id == id && !m.IsDeleted)) return Results.NotFound();
                var wanted = (req.GroupIds ?? new List<int>()).Distinct().ToList();
                if (wanted.Count > MaxGroupsPerDish)
                    return Results.ValidationProblem(new Dictionary<string, string[]>
                    {
                        ["groupIds"] = new[] { $"At most {MaxGroupsPerDish} add-on groups on a dish." }
                    });
                var known = await db.AddOnGroups.Where(x => wanted.Contains(x.Id)).Select(x => x.Id).ToListAsync();
                if (known.Count != wanted.Count) return Results.NotFound(new { message = "An add-on group is not on the menu." });
                db.MenuItemAddOnGroups.RemoveRange(await db.MenuItemAddOnGroups.Where(x => x.MenuItemId == id).ToListAsync());
                for (var i = 0; i < wanted.Count; i++)
                    db.MenuItemAddOnGroups.Add(new MenuItemAddOnGroup { MenuItemId = id, AddOnGroupId = wanted[i], SortOrder = i });
                await db.SaveChangesAsync();
                return Results.Ok(new { groupIds = await LinkedIds(db, id) });
            }).WithName("SaveItemAddOnGroups").WithSummary("Attach add-on groups to a dish (the list replaces the old one)");

            return app;
        }

        // Menu sync, cloud side: the restaurant's groups with their choices, size prices and links to dishes still on the menu.
        public static async Task<List<SyncAddOnGroup>> ForSync(AppDbContext db, int tenantId, HashSet<int> itemIds, CancellationToken ct)
        {
            var groups = await db.AddOnGroups.IgnoreQueryFilters().AsNoTracking().Where(x => x.TenantId == tenantId).OrderBy(x => x.Id).ToListAsync(ct);
            if (groups.Count == 0) return new List<SyncAddOnGroup>();
            var choices = await db.AddOnChoices.IgnoreQueryFilters().AsNoTracking().Where(x => x.TenantId == tenantId).OrderBy(x => x.Id).ToListAsync(ct);
            var sizes = await db.AddOnChoiceSizePrices.IgnoreQueryFilters().AsNoTracking().Where(x => x.TenantId == tenantId).OrderBy(x => x.Id).ToListAsync(ct);
            var links = await db.MenuItemAddOnGroups.IgnoreQueryFilters().AsNoTracking().Where(x => x.TenantId == tenantId).OrderBy(x => x.Id).ToListAsync(ct);
            return groups.Select(g => new SyncAddOnGroup(g.Id, g.Name, g.MinChoices, g.MaxChoices, g.SortOrder, g.IsAvailable,
                choices.Where(c => c.AddOnGroupId == g.Id)
                    .Select(c => new SyncAddOnChoice(c.Id, c.Name, c.Price, c.SortOrder, c.IsAvailable,
                        sizes.Where(p => p.AddOnChoiceId == c.Id).Select(p => new SyncAddOnSizePrice(p.SizeName, p.Price)).ToList())).ToList(),
                links.Where(l => l.AddOnGroupId == g.Id && itemIds.Contains(l.MenuItemId))
                    .Select(l => new SyncAddOnLink(l.MenuItemId, l.SortOrder)).ToList())).ToList();
        }

        // Menu sync, shop PC side: groups and choices are matched by cloud id (never duplicated); rows the cloud no longer has
        // are switched off, not removed. Size prices and dish links of cloud groups are only settings, so they are rebuilt.
        // itemIds maps cloud dish ids to this PC's dish ids.
        public static async Task ApplySync(AppDbContext db, int tenant, List<SyncAddOnGroup>? cloud, Dictionary<int, int> itemIds, CancellationToken ct)
        {
            var cloudGroups = cloud ?? new List<SyncAddOnGroup>();
            var groups = await db.AddOnGroups.IgnoreQueryFilters().Where(x => x.TenantId == tenant).ToListAsync(ct);
            if (cloudGroups.Count == 0 && groups.All(x => x.CloudId == null)) return;

            var keptGroups = new HashSet<AddOnGroup>();
            foreach (var c in cloudGroups)
            {
                var row = groups.FirstOrDefault(x => x.CloudId == c.Id);
                if (row is null) { row = new AddOnGroup { CloudId = c.Id }; db.AddOnGroups.Add(row); groups.Add(row); }
                row.Name = c.Name; row.MinChoices = c.MinChoices; row.MaxChoices = c.MaxChoices; row.SortOrder = c.SortOrder; row.IsAvailable = c.IsAvailable;
                keptGroups.Add(row);
            }
            foreach (var row in groups.Where(x => x.CloudId != null && !keptGroups.Contains(x))) row.IsAvailable = false;
            await db.SaveChangesAsync(ct);
            var groupIds = groups.Where(x => x.CloudId != null).ToDictionary(x => x.CloudId!.Value, x => x.Id);

            var choices = await db.AddOnChoices.IgnoreQueryFilters().Where(x => x.TenantId == tenant).ToListAsync(ct);
            var keptChoices = new HashSet<AddOnChoice>();
            foreach (var g in cloudGroups)
            {
                foreach (var c in g.Choices ?? new List<SyncAddOnChoice>())
                {
                    var row = choices.FirstOrDefault(x => x.CloudId == c.Id);
                    if (row is null) { row = new AddOnChoice { CloudId = c.Id }; db.AddOnChoices.Add(row); choices.Add(row); }
                    row.AddOnGroupId = groupIds[g.Id]; row.Name = c.Name; row.Price = c.Price; row.SortOrder = c.SortOrder; row.IsAvailable = c.IsAvailable;
                    keptChoices.Add(row);
                }
            }
            foreach (var row in choices.Where(x => x.CloudId != null && !keptChoices.Contains(x))) row.IsAvailable = false;
            await db.SaveChangesAsync(ct);
            var choiceIds = choices.Where(x => x.CloudId != null).ToDictionary(x => x.CloudId!.Value, x => x.Id);

            var localChoiceIds = choiceIds.Values.ToList();
            db.AddOnChoiceSizePrices.RemoveRange(await db.AddOnChoiceSizePrices.IgnoreQueryFilters()
                .Where(x => x.TenantId == tenant && localChoiceIds.Contains(x.AddOnChoiceId)).ToListAsync(ct));
            var localGroupIds = groupIds.Values.ToList();
            db.MenuItemAddOnGroups.RemoveRange(await db.MenuItemAddOnGroups.IgnoreQueryFilters()
                .Where(x => x.TenantId == tenant && localGroupIds.Contains(x.AddOnGroupId)).ToListAsync(ct));
            foreach (var g in cloudGroups)
            {
                foreach (var c in g.Choices ?? new List<SyncAddOnChoice>())
                    foreach (var p in c.SizePrices ?? new List<SyncAddOnSizePrice>())
                        db.AddOnChoiceSizePrices.Add(new AddOnChoiceSizePrice { AddOnChoiceId = choiceIds[c.Id], SizeName = p.Size, Price = p.Price });
                foreach (var link in (g.Links ?? new List<SyncAddOnLink>()).Where(x => itemIds.ContainsKey(x.MenuItemId)))
                    db.MenuItemAddOnGroups.Add(new MenuItemAddOnGroup { MenuItemId = itemIds[link.MenuItemId], AddOnGroupId = groupIds[g.Id], SortOrder = link.SortOrder });
            }
            await db.SaveChangesAsync(ct);
        }
    }
}
