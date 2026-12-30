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
    // HELP3: prices of the menu for the Help box, and why a dish can not be ordered now.
    public sealed class DishLook : IHelpLook
    {
        private readonly AppDbContext _db;

        public DishLook(AppDbContext db) => _db = db;

        private IQueryable<MenuItem> Dishes => _db.MenuItems.AsNoTracking().Where(m => m.OutletId == _db.CurrentOutletId && !m.IsDeleted);

        public async Task<LookFound?> FindAsync(LookAsk ask, CancellationToken ct)
        {
            if (!ask.Food || ask.Kind is not ("item" or "dish") || ask.Topic == "stock") return null;
            if (ask.Id is { } id) return new LookFound(await ListAsync(Dishes.Where(m => m.Id == id), ct), Sure: true);
            if (ask.Words.Count == 0) return LookFound.Nothing;
            var hits = Dishes;
            foreach (var word in ask.Words) hits = hits.Where(m => m.Name.ToLower().Contains(word));
            var found = await ListAsync(hits.OrderBy(m => m.Name.Length).ThenBy(m => m.Name), ct);
            return LookNames.Best(found, ask);
        }

        public async Task<LookTold?> TellAsync(LookThing thing, LookAsk ask, CancellationToken ct)
        {
            if (thing.Kind != "dish") return null;
            var dish = await Dishes.FirstOrDefaultAsync(m => m.Id == thing.Id, ct);
            if (dish is null) return null;
            var facts = new List<LookFact>();
            var sizes = await _db.ItemVariants.AsNoTracking().Where(v => v.MenuItemId == dish.Id).OrderBy(v => v.SortOrder).ThenBy(v => v.Id).ToListAsync(ct);
            if (sizes.Count == 0) facts.Add(new LookFact($"price.{dish.SellUnit}", "price", Amount: dish.Price));
            foreach (var size in sizes) facts.Add(new LookFact(size.IsAvailable ? "price.size" : "price.sizeSoldOut", "price", Amount: size.Price, Text: size.Name));
            var hours = dish.CategoryId is null ? null : await _db.MenuCategories.AsNoTracking().Where(c => c.Id == dish.CategoryId).Select(c => new { c.Name, c.IsActive, c.AvailableFrom, c.AvailableTo }).FirstOrDefaultAsync(ct);
            if (!dish.IsAvailable) facts.Add(new LookFact("dish.soldOut", "state why"));
            else if (hours is { IsActive: false }) facts.Add(new LookFact("dish.categoryOff", "state why", Text: hours.Name));
            else if (hours is not null && (await MenuHours.ClosedCategoryIds(_db)).Contains(dish.CategoryId!.Value))
                facts.Add(new LookFact("dish.notNow", "state why", Text: $"{MenuHours.Text(hours.AvailableFrom)} - {MenuHours.Text(hours.AvailableTo)}"));
            else facts.Add(new LookFact("dish.available", "state why"));
            return new LookTold(facts);
        }

        private static async Task<List<LookThing>> ListAsync(IQueryable<MenuItem> dishes, CancellationToken ct) =>
            (await dishes.Take(LookKinds.Most + 1).Select(m => new { m.Id, m.Name, m.Price }).ToListAsync(ct)).Select(m => new LookThing("dish", m.Id, m.Name, Total: m.Price)).ToList();
    }
}
