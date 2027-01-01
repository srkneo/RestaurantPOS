using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Help;
using POSSystem.Models;

namespace POSSystem.Menu
{
    // HELP4: the price of a dish, sold out and back, off the menu and back; from the Help box. The same people and limits as on the
    // Menu page. A dish is never deleted: orders and bills keep pointing at it, so it can come back as it was.
    public sealed class DishChanges : IHelpChange
    {
        public sealed record PriceState(decimal Price);
        public sealed record DishState(bool IsAvailable, bool IsDeleted, string? ShortCode);

        private readonly AppDbContext _db;

        public DishChanges(AppDbContext db) => _db = db;

        private static bool Mine(string kind) => kind is ChangeKinds.Price or ChangeKinds.SoldOut or ChangeKinds.Available or ChangeKinds.Remove;

        public async Task<LookFound?> FindAsync(ChangeAsk ask, CancellationToken ct)
        {
            if (!Mine(ask.Kind) || !ask.Look.Food) return null;
            if (!ask.May(ChangeKinds.RolesOf(ask.Kind))) return LookFound.NotYours;
            return await new DishLook(_db).FindAsync(ask.Look with { Kind = "dish", Topic = "price" }, ct);
        }

        public async Task<ChangePlan?> PlanAsync(LookThing thing, ChangeAsk ask, CancellationToken ct)
        {
            if (thing.Kind != "dish" || !Mine(ask.Kind) || await LoadAsync(thing.Id, ct) is not { IsDeleted: false } dish) return null;
            thing = thing with { Total = dish.Price };
            if (ask.Kind == ChangeKinds.Price)
            {
                if (await _db.ItemVariants.AnyAsync(v => v.MenuItemId == dish.Id, ct)) return ChangePlan.No(thing, "hasSizes", dish.Name, page: "/admin/menu");
                if (ask.Value is not { } value || value < 0 || value > 100000) return ChangePlan.No(thing, "priceRange", amount: 100000);
                return Price(thing, dish, Math.Round(value, 2));
            }
            if (ask.Kind == ChangeKinds.Remove) return Switch(thing, dish, new DishState(false, true, null), ChangeLine.Word("menu", "onMenu", "offMenu"), "oldBillsKeep");
            var on = ask.Kind == ChangeKinds.Available;
            if (dish.IsAvailable == on) return ChangePlan.No(thing, on ? "alreadyOn" : "alreadySoldOut", dish.Name);
            return Switch(thing, dish, StateOf(dish) with { IsAvailable = on }, ChangeLine.Word("state", on ? "soldOut" : "available", on ? "available" : "soldOut"), "openOrdersKeep");
        }

        public async Task<ChangePlan?> PlanUndoAsync(ChangeMade made, ChangeAsk ask, CancellationToken ct)
        {
            if (made.ThingKind != "dish" || !Mine(made.Kind) || await LoadAsync(made.ThingId, ct) is not { } dish) return null;
            var thing = new LookThing("dish", dish.Id, dish.Name, Total: dish.Price);
            if (made.Kind == ChangeKinds.Price)
                return dish.IsDeleted || !ChangeState.Same(made.After, new PriceState(dish.Price)) ? ChangePlan.No(thing, "changedAgain", page: "/admin/menu") : Price(thing, dish, ChangeState.Read<PriceState>(made.Before).Price);
            if (!ChangeState.Same(made.After, StateOf(dish))) return ChangePlan.No(thing, "changedAgain", page: "/admin/menu");
            var before = ChangeState.Read<DishState>(made.Before);
            var free = before.ShortCode is null || !await _db.MenuItems.AnyAsync(m => m.OutletId == dish.OutletId && !m.IsDeleted && m.Id != dish.Id && m.ShortCode == before.ShortCode, ct);
            var line = made.Kind == ChangeKinds.Remove ? ChangeLine.Word("menu", "offMenu", "onMenu") : ChangeLine.Word("state", before.IsAvailable ? "soldOut" : "available", before.IsAvailable ? "available" : "soldOut");
            return Switch(thing, dish, before with { ShortCode = free ? before.ShortCode : null }, line, free ? null : "codeTaken");
        }

        private static ChangePlan Price(LookThing thing, MenuItem dish, decimal price)
        {
            if (price == dish.Price) return ChangePlan.No(thing, "same", dish.Name);
            return new ChangePlan
            {
                Thing = thing, Lines = new[] { ChangeLine.Money("price", dish.Price, price) }, Also = PriceRules.Also(dish.Price, price, "openOrdersKeep"),
                Before = ChangeState.Write(new PriceState(dish.Price)), After = ChangeState.Write(new PriceState(price)), Make = () => dish.Price = price
            };
        }

        private static ChangePlan Switch(LookThing thing, MenuItem dish, DishState to, ChangeLine line, string? also) => new()
        {
            Thing = thing, Lines = new[] { line }, Also = also is null ? Array.Empty<string>() : new[] { also }, Before = ChangeState.Write(StateOf(dish)), After = ChangeState.Write(to),
            Make = () => (dish.IsAvailable, dish.IsDeleted, dish.ShortCode) = (to.IsAvailable, to.IsDeleted, to.ShortCode)
        };

        private static DishState StateOf(MenuItem m) => new(m.IsAvailable, m.IsDeleted, m.ShortCode);

        private async Task<MenuItem?> LoadAsync(int id, CancellationToken ct)
        {
            await ChangeState.HoldAsync<MenuItem>(_db, id, ct);
            return await _db.MenuItems.FirstOrDefaultAsync(m => m.Id == id && m.OutletId == _db.CurrentOutletId && !m.IsOpenItem, ct);
        }
    }
}
