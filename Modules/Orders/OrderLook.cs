using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Help;
using POSSystem.Models;

namespace POSSystem.Orders
{
    // HELP3: orders and tables for the Help box. Every member of staff sees the orders of the day, as on the Orders page.
    public sealed class OrderLook : IHelpLook
    {
        private const int DaysBack = 7;
        private readonly AppDbContext _db;

        public OrderLook(AppDbContext db) => _db = db;

        public async Task<LookFound?> FindAsync(LookAsk ask, CancellationToken ct)
        {
            if (!ask.Food) return null;
            if (ask.Kind == "table") return ask.Has("tables") ? await TablesAsync(ask, ct) : null;
            if (ask.Kind is not ("order" or "open")) return null;
            var orders = _db.KitchenOrders.AsNoTracking().Include(o => o.Table).Where(o => o.OutletId == _db.CurrentOutletId);
            if (ask.Id is { } id) return new LookFound(await ListAsync(orders.Where(o => o.Id == id), ct), Sure: true);
            var day = ask.Day ?? ask.Today;
            var today = orders.Where(o => o.BusinessDate == day);
            if (ask.Kind == "open") return new LookFound(await ListAsync(today.Where(o => TableBoard.Open.Contains(o.Status)).OrderBy(o => o.Id), ct));
            var last = await today.MaxAsync(o => (int?)o.TokenNumber, ct);
            if (ask.Count is { } token)
            {
                var hit = await ListAsync(today.Where(o => o.TokenNumber == token), ct);
                if (hit.Count > 0 || ask.Day is not null) return new LookFound(hit, Sure: true, last?.ToString());
                // Tokens start again every day: the same number of an earlier day is only a question ("Do you mean this one?").
                var from = ask.Today.AddDays(-DaysBack);
                return new LookFound(await ListAsync(orders.Where(o => o.TokenNumber == token && o.BusinessDate >= from && o.BusinessDate < ask.Today).OrderByDescending(o => o.BusinessDate), ct), Last: last?.ToString());
            }
            if (ask.Table is { } table)
            {
                var ids = (await _db.RestaurantTables.AsNoTracking().Where(t => t.OutletId == _db.CurrentOutletId).Select(t => new { t.Id, t.TableNumber }).ToListAsync(ct))
                    .Where(t => SameTable(t.TableNumber, table)).Select(t => (int?)t.Id).ToList();
                today = today.Where(o => ids.Contains(o.TableId));
            }
            if (ask.Topic == "why") today = today.Where(o => o.Status == OrderStatus.Cancelled);
            return new LookFound(await ListAsync(today.OrderByDescending(o => o.Id), ct), Last: last?.ToString());
        }

        public async Task<LookTold?> TellAsync(LookThing thing, LookAsk ask, CancellationToken ct)
        {
            if (thing.Kind == "table") return await TellTableAsync(thing, ct);
            if (thing.Kind != "order") return null;
            var order = await _db.KitchenOrders.AsNoTracking().Include(o => o.Items).FirstOrDefaultAsync(o => o.Id == thing.Id && o.OutletId == _db.CurrentOutletId, ct);
            if (order is null) return null;
            var facts = new List<LookFact> { State(order) };
            facts.Add(order.TakenBy == QrOrdering.TakenBy ? new LookFact("order.takenQr", "who", At: order.CreatedAt)
                : new LookFact(order.TakenBy is null ? "order.placed" : "order.taken", "who", At: order.CreatedAt, By: order.TakenBy));
            if (order.Status == OrderStatus.Cancelled) facts.Add(await WhoCancelledAsync(order, ask, ct));
            var lines = order.Items.OrderBy(i => i.Id).ToList();
            facts.Add(new LookFact("items", "items", Count: lines.Sum(i => i.Quantity), Text: LookNames.Few(lines.Select(i => $"{i.Quantity} x {i.ItemName}"))));
            return new LookTold(facts);
        }

        // "5" finds "5", "T5" and "Table 5"; "A5" is another table.
        public static bool SameTable(string number, string asked)
        {
            static string Bare(string s) => new string(s.Where(char.IsLetterOrDigit).ToArray()).ToUpperInvariant();
            var (a, b) = (Bare(number), Bare(asked));
            static string Plain(string s) => s.StartsWith("TABLE", StringComparison.Ordinal) ? s[5..] : s.Length > 1 && s[0] == 'T' && s.Skip(1).All(char.IsDigit) ? s[1..] : s;
            return b.Length > 0 && (a == b || Plain(a) == Plain(b));
        }

        private static LookFact State(KitchenOrder o) => o.Status switch
        {
            OrderStatus.Cancelled => new LookFact("order.cancelled", "state why", At: o.CancelledAt, Reason: o.CancelReason),
            OrderStatus.Preparing => new LookFact("order.preparing", "state why", At: o.PreparingAt),
            OrderStatus.Ready => new LookFact("order.ready", "state why", At: o.ReadyAt),
            OrderStatus.Served => new LookFact("order.served", "state why", At: o.CreatedAt),
            OrderStatus.Completed => new LookFact("order.done", "state why", At: o.CompletedAt),
            _ => new LookFact("order.waiting", "state why", At: o.CreatedAt)
        };

        // The activity log is for the owner, so only the owner gets the name.
        private async Task<LookFact> WhoCancelledAsync(KitchenOrder order, LookAsk ask, CancellationToken ct)
        {
            if (!ask.May("admin")) return new LookFact("order.cancelledAskOwner", "who");
            var key = order.Id.ToString();
            var by = await _db.AuditLogs.AsNoTracking().Where(l => l.EntityType == nameof(KitchenOrder) && l.EntityId == key && l.Action == "Cancelled")
                .OrderByDescending(l => l.Id).Select(l => l.CreatedBy).FirstOrDefaultAsync(ct);
            return await HelpPeople.NameAsync(_db, by, ct) is { } name ? new LookFact("order.cancelledBy", "who why", At: order.CancelledAt, By: name) : new LookFact("order.cancelledNoName", "who");
        }

        private async Task<LookFound> TablesAsync(LookAsk ask, CancellationToken ct)
        {
            var tables = await _db.RestaurantTables.AsNoTracking().Where(t => t.IsActive && t.OutletId == _db.CurrentOutletId)
                .OrderBy(t => t.SortOrder).ThenBy(t => t.Id).Select(t => new { t.Id, t.TableNumber }).ToListAsync(ct);
            var hits = tables.Where(t => ask.Id is { } id ? t.Id == id : ask.Table is { } asked && SameTable(t.TableNumber, asked)).ToList();
            return new LookFound((hits.Count > 0 ? hits : ask.Table is null ? tables.Take(24) : hits).Select(t => new LookThing("table", t.Id, t.TableNumber)).ToList(), Sure: hits.Count > 0);
        }

        private async Task<LookTold?> TellTableAsync(LookThing thing, CancellationToken ct)
        {
            var table = (await TableBoard.Load(_db)).FirstOrDefault(t => t.Id == thing.Id);
            if (table is null) return null;
            var order = table.OrderId is { } id ? (await ListAsync(_db.KitchenOrders.AsNoTracking().Include(o => o.Table).Where(o => o.Id == id), ct)).FirstOrDefault() : null;
            var fact = table.Status switch
            {
                "Free" => new LookFact("table.free", "state why"),
                "Billed" => new LookFact("table.billed", "state why", At: table.Since),
                "Paid" => new LookFact("table.paid", "state why", At: table.Since),
                _ => new LookFact("table.busy", "state why", At: table.Since)
            };
            return new LookTold(new[] { fact }, order);
        }

        private static async Task<List<LookThing>> ListAsync(IQueryable<KitchenOrder> orders, CancellationToken ct) =>
            (await orders.Take(LookKinds.Most + 1).Select(o => new { o.Id, o.TokenNumber, Table = o.Table == null ? null : o.Table.TableNumber, o.CustomerName, o.OrderType, o.CreatedAt, o.BusinessDate }).ToListAsync(ct))
                .Select(o => new LookThing("order", o.Id, o.TokenNumber.ToString(), o.Table, o.CustomerName ?? (o.Table is null ? o.OrderType.ToString() : null), At: o.CreatedAt, Day: o.BusinessDate)).ToList();
    }
}
