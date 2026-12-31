using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Help;
using POSSystem.Models;

namespace POSSystem.Inventory
{
    // HELP3: how much is left of a stock item, for the Help box. The same people as on the Stock page; a waiter does not see stock.
    public sealed class StockLook : IHelpLook
    {
        private readonly AppDbContext _db;

        public StockLook(AppDbContext db) => _db = db;

        private IQueryable<StockItem> Items => _db.StockItems.AsNoTracking().Where(s => s.OutletId == _db.CurrentOutletId && !s.IsDeleted);

        public async Task<LookFound?> FindAsync(LookAsk ask, CancellationToken ct)
        {
            if (!ask.Has("stock") || !(ask.Kind == "ingredient" || (ask.Kind == "item" && ask.Topic == "stock"))) return null;
            if (!ask.May("cashier", "kitchen", "manager", "admin")) return LookFound.NotYours;
            var items = ask.Id is { } id ? Items.Where(s => s.Id == id) : Items;
            if (ask.Id is null && ask.Words.Count == 0) return LookFound.Nothing;
            if (ask.Id is null) foreach (var word in ask.Words) items = items.Where(s => s.Name.ToLower().Contains(word));
            var found = (await items.OrderBy(s => s.Name.Length).ThenBy(s => s.Name).Take(LookKinds.Most + 1).Select(s => new { s.Id, s.Name }).ToListAsync(ct))
                .Select(s => new LookThing("ingredient", s.Id, s.Name)).ToList();
            return ask.Id is null ? LookNames.Best(found, ask) : new LookFound(found, Sure: true);
        }

        public async Task<LookTold?> TellAsync(LookThing thing, LookAsk ask, CancellationToken ct)
        {
            if (thing.Kind != "ingredient") return null;
            var item = await Items.FirstOrDefaultAsync(s => s.Id == thing.Id, ct);
            return item is null ? null : new LookTold(new[]
            {
                new LookFact(item.LowLevel > 0 && item.Quantity <= item.LowLevel ? "stock.low" : "stock.left", "stock state", Count: item.Quantity, Text: item.Unit)
            });
        }
    }
}
