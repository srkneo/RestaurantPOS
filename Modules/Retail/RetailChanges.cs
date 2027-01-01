using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using POSSystem.Data;
using POSSystem.Help;
using POSSystem.Models;
using POSSystem.Platform;

namespace POSSystem.Retail
{
    // HELP4: the grocery changes of the Help box: selling price, a product off and on, a stock count, a bill on hold taken off the
    // list. A bill on hold is not deleted but marked, so it can come back; the same manager PIN as at the counter is asked.
    public sealed class RetailChanges : IHelpChange
    {
        // A bill on hold that was taken off. No list and no report shows this status.
        public const string Removed = "removed";

        public sealed record PriceState(decimal Price);
        public sealed record ProductState(bool IsActive);
        public sealed record StockState(decimal OnHand);
        public sealed record HeldState(string Status, string? HoldName, decimal Total, IReadOnlyList<string> Lines);

        private readonly AppDbContext _db;
        private readonly UserManager<AppUser> _users;
        private readonly IMemoryCache _cache;

        public RetailChanges(AppDbContext db, UserManager<AppUser> users, IMemoryCache cache) => (_db, _users, _cache) = (db, users, cache);

        private static bool Mine(string kind) => kind is ChangeKinds.Price or ChangeKinds.Available or ChangeKinds.Remove or ChangeKinds.Stock or ChangeKinds.RemoveHeld;

        public async Task<LookFound?> FindAsync(ChangeAsk ask, CancellationToken ct)
        {
            if (!Mine(ask.Kind) || !ask.Look.Has(Capabilities.Retail)) return null;
            var look = new RetailLook(_db);
            if (!ask.May(ChangeKinds.RolesOf(ask.Kind))) return LookFound.NotYours;
            if (ask.Kind != ChangeKinds.RemoveHeld) return await look.FindAsync(ask.Look with { Kind = "product", Topic = "price" }, ct);
            var held = await look.FindAsync(ask.Look with { Kind = "held" }, ct);
            if (held is null || ask.Look.Id is not null || ask.Look.Words.Count == 0) return held;
            return LookNames.Best(held.Things.Where(t => ask.Look.Words.All(w => t.Name.Contains(w, StringComparison.OrdinalIgnoreCase))).ToList(), ask.Look);
        }

        public async Task<ChangePlan?> PlanAsync(LookThing thing, ChangeAsk ask, CancellationToken ct)
        {
            if (thing.Kind == "held" && ask.Kind == ChangeKinds.RemoveHeld)
            {
                var sale = await SaleAsync(thing.Id, ct);
                return sale is not { Status: RetailSale.Held } ? null : await PlanHeldAsync(sale, ask, RetailSale.Held, Removed, sale.HoldName);
            }
            if (thing.Kind != "product" || ask.Kind == ChangeKinds.RemoveHeld || !Mine(ask.Kind) || await ProductAsync(thing.Id, ct) is not { } product) return null;
            if (ask.Kind == ChangeKinds.Price) return Price(thing, product, ask.Value);
            if (ask.Kind == ChangeKinds.Stock) return await CountAsync(thing, product, ask.Value, ct);
            var on = ask.Kind == ChangeKinds.Available;
            return product.IsActive == on ? ChangePlan.No(thing, on ? "alreadyOn" : "alreadyOff", product.Name) : Switch(thing, product, on);
        }

        public async Task<ChangePlan?> PlanUndoAsync(ChangeMade made, ChangeAsk ask, CancellationToken ct)
        {
            if (made.ThingKind == "held")
            {
                if (await SaleAsync(made.ThingId, ct) is not { } sale) return null;
                var bill = ThingOf(sale);
                if (sale.Status != Removed) return ChangePlan.No(bill, "changedAgain", page: "/retail/billing");
                var others = await _db.RetailSales.Where(s => s.OutletId == _db.CurrentOutletId && s.Status == RetailSale.Held).Select(s => s.HoldName).ToListAsync(ct);
                if (others.Count >= RetailSaleEndpoints.MaxHeld) return ChangePlan.No(bill, "heldFull", amount: RetailSaleEndpoints.MaxHeld, page: "/retail/billing");
                return await PlanHeldAsync(sale, ask, Removed, RetailSale.Held, FreeName(sale.HoldName, others));
            }
            if (made.ThingKind != "product" || await ProductAsync(made.ThingId, ct) is not { } product) return null;
            var thing = new LookThing("product", product.Id, product.Name, Who: product.LocalName, Total: product.SellingPrice);
            switch (made.Kind)
            {
                case ChangeKinds.Price:
                    if (!ChangeState.Same(made.After, new PriceState(product.SellingPrice))) return ChangePlan.No(thing, "changedAgain", page: "/retail/products");
                    return Price(thing, product, ChangeState.Read<PriceState>(made.Before).Price);
                case ChangeKinds.Stock:
                    // Sales since then stay: only the difference of the count is taken back. A newer count is worth more than this one.
                    if (await _db.RetailStockMoves.AnyAsync(m => m.OutletId == _db.CurrentOutletId && m.RetailProductId == product.Id && m.Kind == RetailStockMove.Count && m.CreatedAt > made.At, ct))
                        return ChangePlan.No(thing, "countedAgain", page: "/retail/stock");
                    var change = ChangeState.Read<StockState>(made.After).OnHand - ChangeState.Read<StockState>(made.Before).OnHand;
                    return await MoveStockAsync(thing, product, -change, ct);
                default:
                    if (!ChangeState.Same(made.After, new ProductState(product.IsActive))) return ChangePlan.No(thing, "changedAgain", page: "/retail/products");
                    return Switch(thing, product, ChangeState.Read<ProductState>(made.Before).IsActive);
            }
        }

        private static ChangePlan Price(LookThing thing, RetailProduct product, decimal? wanted)
        {
            if (wanted is not { } value || value <= 0 || value > 1_000_000m) return ChangePlan.No(thing, "priceRange", amount: product.Mrp);
            var price = RetailPricing.Money(value);
            if (price == product.SellingPrice) return ChangePlan.No(thing, "same", product.Name);
            if (price > product.Mrp) return ChangePlan.No(thing, "overMrp", product.Name, product.Mrp, "/retail/products");
            var also = PriceRules.Also(product.SellingPrice, price, "heldNewPrice").ToList();
            if (product.CostPrice is { } cost && price < cost) also.Insert(0, "belowCost");
            return new ChangePlan
            {
                Thing = thing, Lines = new[] { ChangeLine.Money("price", product.SellingPrice, price) }, Also = also,
                Before = ChangeState.Write(new PriceState(product.SellingPrice)), After = ChangeState.Write(new PriceState(price)),
                Make = () => (product.SellingPrice, product.UpdatedAt) = (price, DateTime.UtcNow)
            };
        }

        private static ChangePlan Switch(LookThing thing, RetailProduct product, bool on) => new()
        {
            Thing = thing, Lines = new[] { ChangeLine.Word("counter", on ? "off" : "on", on ? "on" : "off") }, Also = new[] { on ? "sellAgain" : "stockStays" },
            Before = ChangeState.Write(new ProductState(product.IsActive)), After = ChangeState.Write(new ProductState(on)),
            Make = () => (product.IsActive, product.UpdatedAt) = (on, DateTime.UtcNow)
        };

        private async Task<ChangePlan> CountAsync(LookThing thing, RetailProduct product, decimal? counted, CancellationToken ct)
        {
            if (counted is not { } value || RetailStock.CheckQuantity(value, product.Unit, allowZero: true) is not null) return ChangePlan.No(thing, "countRange", product.Unit);
            var left = (await RetailStock.OnHandAsync(_db, new[] { product.Id })).GetValueOrDefault(product.Id);
            return value == left ? ChangePlan.No(thing, "same", product.Name) : await MoveStockAsync(thing, product, value - left, ct);
        }

        // Stock is a ledger: a count and its undo are two lines in it, none is changed or removed.
        private async Task<ChangePlan> MoveStockAsync(LookThing thing, RetailProduct product, decimal change, CancellationToken ct)
        {
            var left = (await RetailStock.OnHandAsync(_db, new[] { product.Id })).GetValueOrDefault(product.Id);
            return new ChangePlan
            {
                Thing = thing, Lines = new[] { ChangeLine.Count("stock", left, left + change, product.Unit) }, Also = new[] { "stockLedger" },
                Before = ChangeState.Write(new StockState(left)), After = ChangeState.Write(new StockState(left + change)),
                Make = () => _db.RetailStockMoves.Add(new RetailStockMove { RetailProductId = product.Id, Kind = RetailStockMove.Count, Quantity = change, Note = "Help box" })
            };
        }

        private async Task<ChangePlan> PlanHeldAsync(RetailSale sale, ChangeAsk ask, string from, string to, string? name)
        {
            var off = to == Removed;
            var pin = (await RetailSettingsStore.GetAsync(_db)).VoidPinRequired && !RetailApprovals.IsKeeper(ask.User);
            var before = new HeldState(from, sale.HoldName, sale.Total, sale.Lines.OrderBy(l => l.Position).Select(l => $"{l.Quantity:0.###} x {l.Name}").ToList());
            // The report "taken off" and the report by cashier know about it, as from the counter.
            var note = off ? await RetailVoids.RecordAsync(_db, ask.User, RetailVoid.HeldBill, sale.HoldName, 0m, sale.Total, sale.Lines.Count, "Help box", null, saleId: sale.Id) : null;
            if (note is not null) _db.Entry(note).State = EntityState.Detached;
            return new ChangePlan
            {
                Thing = ThingOf(sale), NeedsPin = pin, Also = off ? new[] { "heldReport" } : name == sale.HoldName ? Array.Empty<string>() : new[] { "newName" },
                Lines = name == sale.HoldName ? new[] { ChangeLine.Word("hold", off ? "onHold" : "takenOff", off ? "takenOff" : "onHold") }
                    : new[] { ChangeLine.Word("hold", "takenOff", "onHold"), new ChangeLine("name", "text", sale.HoldName, name) },
                Before = ChangeState.Write(before), After = ChangeState.Write(before with { Status = to, HoldName = name }),
                Make = () =>
                {
                    (sale.Status, sale.HoldName, sale.UpdatedAt) = (to, name, DateTime.UtcNow);
                    if (note is not null) _db.RetailVoids.Add(note);
                },
                Approve = async typed =>
                {
                    var (by, problem) = await RetailVoids.AllowAsync(_db, _users, _cache, ask.User, typed);
                    if (note is not null) note.ApprovedBy = by;
                    return (by, problem);
                }
            };
        }

        private static string? FreeName(string? name, IReadOnlyCollection<string?> others)
        {
            bool Taken(string? n) => others.Any(o => string.Equals(o?.Trim(), n, StringComparison.OrdinalIgnoreCase));
            if (string.IsNullOrWhiteSpace(name) || !Taken(name)) return name;
            var number = 2;
            while (Taken($"{name[..Math.Min(name.Length, 36)]} {number}")) number++;
            return $"{name[..Math.Min(name.Length, 36)]} {number}";
        }

        private static LookThing ThingOf(RetailSale sale) => new("held", sale.Id, sale.HoldName ?? "", Total: sale.Total, At: sale.CreatedAt);

        private async Task<RetailSale?> SaleAsync(int id, CancellationToken ct)
        {
            await ChangeState.HoldAsync<RetailSale>(_db, id, ct);
            return await _db.RetailSales.Include(s => s.Lines).FirstOrDefaultAsync(s => s.Id == id && s.OutletId == _db.CurrentOutletId, ct);
        }

        private async Task<RetailProduct?> ProductAsync(int id, CancellationToken ct)
        {
            await ChangeState.HoldAsync<RetailProduct>(_db, id, ct);
            return await _db.RetailProducts.FirstOrDefaultAsync(p => p.Id == id, ct);
        }
    }
}
