using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Dtos;
using POSSystem.Help;
using POSSystem.Hubs;
using POSSystem.Models;
using POSSystem.Services;

namespace POSSystem.Orders
{
    // HELP4: cancel an order, move it to another table, change the quantity of a dish; from the Help box and back again. The rules
    // are the ones of the Orders page: cancelling and changing dishes only before cooking starts and before the bill is made.
    public sealed class OrderChanges : IHelpChange
    {
        // The whole order as it was, with every field of its lines. Version: any other change since then shows.
        public sealed record OrderState(int Version, string Status, int? TableId, string? Table, string? CancelReason, IReadOnlyList<OrderItem> Items);
        public sealed record TableState(int? TableId, string? Table);

        private readonly AppDbContext _db;
        private readonly IHubContext<OrderHub> _hub;

        public OrderChanges(AppDbContext db, IHubContext<OrderHub> hub) => (_db, _hub) = (db, hub);

        private static bool Mine(string kind) => kind is ChangeKinds.CancelOrder or ChangeKinds.MoveOrder or ChangeKinds.Quantity;

        public async Task<LookFound?> FindAsync(ChangeAsk ask, CancellationToken ct)
        {
            if (!Mine(ask.Kind) || !ask.Look.Food || (ask.Kind == ChangeKinds.MoveOrder && !ask.Look.Has("tables"))) return null;
            if (!ask.May(ChangeKinds.RolesOf(ask.Kind))) return LookFound.NotYours;
            var look = new OrderLook(_db);
            // An order is meant by its number, or by its table. An order of another day is never changed here.
            var found = await look.FindAsync(ask.Look with { Kind = "order", Topic = "state", Day = ask.Look.Id is null ? ask.Look.Today : null }, ct);
            if (found is null || (found.Sure && found.Things.Count > 0)) return found;
            var ids = found.Things.Select(t => t.Id).ToList();
            var open = await Changeable(ask.Kind).Where(o => ids.Contains(o.Id)).Select(o => o.Id).ToListAsync(ct);
            var things = found.Things.Where(t => open.Contains(t.Id)).ToList();
            return found with { Things = things, Sure = ask.Look.Table is not null && things.Count == 1 };
        }

        private IQueryable<KitchenOrder> Changeable(string kind) => kind == ChangeKinds.MoveOrder
            ? _db.KitchenOrders.AsNoTracking().Where(o => TableBoard.Open.Contains(o.Status) && o.OrderType == OrderType.DineIn)
            : _db.KitchenOrders.AsNoTracking().Where(o => o.Status == OrderStatus.Received);

        public async Task<ChangePlan?> PlanAsync(LookThing thing, ChangeAsk ask, CancellationToken ct)
        {
            if (thing.Kind != "order" || !Mine(ask.Kind) || await LoadAsync(thing.Id, ct) is not { } order) return null;
            if (order.BusinessDate != ask.Look.Today) return ChangePlan.No(thing, "dayOver");
            if (order.Status is OrderStatus.Completed or OrderStatus.Cancelled) return ChangePlan.No(thing, order.Status == OrderStatus.Cancelled ? "alreadyCancelled" : "finished");
            if (ask.Kind == ChangeKinds.MoveOrder) return await PlanMoveAsync(thing, order, ask, ct);
            if (await BilledAsync(order.Id, ct)) return ChangePlan.No(thing, "billed", page: "/orders");
            if (order.Status != OrderStatus.Received) return ChangePlan.No(thing, "cooking", page: "/orders");
            return ask.Kind == ChangeKinds.CancelOrder ? PlanCancel(thing, order, ask) : await PlanQuantityAsync(thing, order, ask, ct);
        }

        public async Task<ChangePlan?> PlanUndoAsync(ChangeMade made, ChangeAsk ask, CancellationToken ct)
        {
            if (made.ThingKind != "order" || !Mine(made.Kind) || await LoadAsync(made.ThingId, ct) is not { } order) return null;
            var thing = new LookThing("order", order.Id, made.ThingName, order.Table?.TableNumber, order.CustomerName, At: order.CreatedAt, Day: order.BusinessDate);
            if (order.BusinessDate != ask.Look.Today) return ChangePlan.No(thing, "undoDayOver");
            if (made.Kind == ChangeKinds.MoveOrder) return await PlanMoveBackAsync(thing, order, made, ct);
            if (await BilledAsync(order.Id, ct)) return ChangePlan.No(thing, "undoBilled", page: "/orders");
            if (!ChangeState.Same(made.After, StateOf(order))) return ChangePlan.No(thing, "changedAgain", page: "/orders");
            return made.Kind == ChangeKinds.CancelOrder ? await PlanTakeBackAsync(thing, order, made, ask, ct) : PlanLinesBack(thing, order, made);
        }

        private ChangePlan PlanCancel(LookThing thing, KitchenOrder order, ChangeAsk ask)
        {
            var before = StateOf(order);
            var reason = ChangeState.Cut(ask.Reason, 200);
            var also = new List<string>();
            if (ask.Look.Has("kitchen-screen")) also.Add("kitchenCancel");
            if (order.TableId is not null) also.Add("tableFree");
            also.Add("stockNotTaken");
            return new ChangePlan
            {
                Thing = thing, Needs = new[] { "reason" }, Also = also,
                Lines = new[] { ChangeLine.Word("status", "open", "cancelled"), ChangeLine.Money("total", TotalOf(order.Items), 0m) },
                // The reason is typed after the card is shown, so it is not part of the state that the stamp compares.
                Before = ChangeState.Write(before), After = ChangeState.Write(before with { Version = order.Version + 1, Status = nameof(OrderStatus.Cancelled), CancelReason = reason }),
                Make = () => (order.Status, order.CancelledAt, order.CancelReason, order.Version) = (OrderStatus.Cancelled, DateTime.UtcNow, reason, order.Version + 1),
                Tell = () => SendAsync(order, "OrderStatusChanged", new { orderId = order.Id, tokenNumber = order.TokenNumber, status = order.Status.ToString(), version = order.Version })
            };
        }

        // The dishes go to the kitchen again, on the old table or on another one when somebody sits there now.
        private async Task<ChangePlan> PlanTakeBackAsync(LookThing thing, KitchenOrder order, ChangeMade made, ChangeAsk ask, CancellationToken ct)
        {
            var before = ChangeState.Read<OrderState>(made.Before);
            var (table, options, needs) = (order.Table, new List<ChangeOption>(), new List<string>());
            if (order.TableId is not null && await TakenAsync(order.TableId.Value, order, ct))
            {
                needs.Add("table");
                options = (await FreeTablesAsync(order, ct)).Select(t => new ChangeOption(t.Id.ToString(), t.TableNumber)).ToList();
                if (options.Count == 0) return ChangePlan.No(thing, "noFreeTable");
                table = options.Any(o => o.Id == ask.To) ? await _db.RestaurantTables.FirstAsync(t => t.Id == int.Parse(ask.To!), ct) : null;
            }
            var lines = new List<ChangeLine> { ChangeLine.Word("status", "cancelled", "open"), ChangeLine.Money("total", 0m, TotalOf(order.Items)) };
            if (table is not null && table.Id != before.TableId) lines.Add(new ChangeLine("table", "text", before.Table, table.TableNumber));
            return new ChangePlan
            {
                Thing = thing, Lines = lines, Needs = needs, Options = options, Also = ask.Look.Has("kitchen-screen") ? new[] { "kitchenAgain", "stockNotTaken" } : new[] { "stockNotTaken" },
                Before = ChangeState.Write(StateOf(order)),
                After = ChangeState.Write(before with { Version = order.Version + 1, TableId = table?.Id ?? before.TableId, Table = table?.TableNumber ?? before.Table }),
                Make = () =>
                {
                    (order.Status, order.CancelledAt, order.CancelReason, order.Version) = (OrderStatus.Received, null, null, order.Version + 1);
                    if (table is not null) (order.TableId, order.Table) = (table.Id, table);
                },
                Tell = () => SendAsync(order, "ReceiveNewOrder", order.ToDto())
            };
        }

        private async Task<ChangePlan> PlanQuantityAsync(LookThing thing, KitchenOrder order, ChangeAsk ask, CancellationToken ct)
        {
            var fits = order.Items.Where(i => ask.Line is { } id ? i.Id == id : ask.Look.Words.All(w => i.ItemName.Contains(w, StringComparison.OrdinalIgnoreCase))).OrderBy(i => i.Id).ToList();
            if (fits.Count == 0) return ChangePlan.No(thing, "noSuchLine", ask.Look.Name);
            if (fits.Count > 1) return new ChangePlan { Thing = thing, Choices = fits.Select(i => new LookThing("line", i.Id, $"{i.Quantity} x {i.ItemName}", Total: i.Quantity * i.UnitPrice)).ToList() };
            var line = fits[0];
            var settings = (await _db.Outlets.AsNoTracking().FirstOrDefaultAsync(o => o.Id == _db.CurrentOutletId, ct))?.GetSettings() ?? new OutletSettings();
            if (ask.Value is not { } value || value < 0 || value != decimal.Truncate(value) || value > settings.MaxItemQuantity) return ChangePlan.No(thing, "quantityRange", amount: settings.MaxItemQuantity);
            var quantity = (int)value;
            if (quantity == line.Quantity) return ChangePlan.No(thing, "same", line.ItemName);
            if (quantity == 0 && order.Items.Count == 1) return ChangePlan.No(thing, "lastLine");
            if (quantity > line.Quantity && !await OrderService.OnSaleAsync(_db, line.MenuItemId, ct)) return ChangePlan.No(thing, "soldOut", line.ItemName);
            var before = StateOf(order);
            var after = before.Items.Where(i => i.Id != line.Id || quantity > 0).Select(i => i.Id == line.Id ? Copy(i, quantity, i.Id) : i).ToList();
            return new ChangePlan
            {
                Thing = thing, Also = ask.Look.Has("kitchen-screen") ? new[] { "kitchenChange" } : Array.Empty<string>(),
                Lines = new[] { ChangeLine.Count("quantity", line.Quantity, quantity, line.ItemName), ChangeLine.Money("total", TotalOf(before.Items), TotalOf(after)) },
                Before = ChangeState.Write(before), After = ChangeState.Write(before with { Version = order.Version + 1, Items = after }),
                Make = () =>
                {
                    if (quantity == 0)
                    {
                        order.Items.Remove(line);
                        _db.OrderItems.Remove(line);
                    }
                    else line.Quantity = quantity;
                    order.Version++;
                },
                Tell = () => SendAsync(order, "OrderUpdated", order.ToDto())
            };
        }

        // Every line as it was, also one that was taken off: with its price of that time, its size, extras and note.
        private ChangePlan PlanLinesBack(LookThing thing, KitchenOrder order, ChangeMade made)
        {
            var (now, before) = (StateOf(order), ChangeState.Read<OrderState>(made.Before));
            var ids = now.Items.Select(i => i.Id).ToHashSet();
            var lines = before.Items.Select(i => (Was: i, Is: now.Items.FirstOrDefault(n => n.Id == i.Id)?.Quantity ?? 0)).Where(x => x.Is != x.Was.Quantity)
                .Select(x => ChangeLine.Count("quantity", x.Is, x.Was.Quantity, x.Was.ItemName)).Append(ChangeLine.Money("total", TotalOf(now.Items), TotalOf(before.Items))).ToList();
            return new ChangePlan
            {
                Thing = thing, Lines = lines, Also = new[] { "kitchenChange" }, Before = ChangeState.Write(now), After = ChangeState.Write(before with { Version = order.Version + 1 }),
                Make = () =>
                {
                    foreach (var item in order.Items) item.Quantity = before.Items.First(i => i.Id == item.Id).Quantity;
                    foreach (var gone in before.Items.Where(i => !ids.Contains(i.Id))) order.Items.Add(Copy(gone, gone.Quantity));
                    order.Version++;
                },
                Tell = () => SendAsync(order, "OrderUpdated", order.ToDto())
            };
        }

        private async Task<ChangePlan> PlanMoveAsync(LookThing thing, KitchenOrder order, ChangeAsk ask, CancellationToken ct)
        {
            if (order.OrderType != OrderType.DineIn || order.TableId is null) return ChangePlan.No(thing, "noTable");
            var tables = await _db.RestaurantTables.Where(t => t.IsActive && t.OutletId == _db.CurrentOutletId).ToListAsync(ct);
            var hits = tables.Where(t => ask.To is not null && OrderLook.SameTable(t.TableNumber, ask.To)).ToList();
            if (hits.Count != 1) return ChangePlan.No(thing, "noSuchTable", ask.To);
            if (hits[0].Id == order.TableId) return ChangePlan.No(thing, "sameTable", hits[0].TableNumber);
            if (await TakenAsync(hits[0].Id, order, ct)) return ChangePlan.No(thing, "tableTaken", hits[0].TableNumber);
            return Move(thing, order, hits[0]);
        }

        private async Task<ChangePlan> PlanMoveBackAsync(LookThing thing, KitchenOrder order, ChangeMade made, CancellationToken ct)
        {
            var before = ChangeState.Read<TableState>(made.Before);
            if (order.Status is OrderStatus.Completed or OrderStatus.Cancelled) return ChangePlan.No(thing, "finished");
            if (!ChangeState.Same(made.After, new TableState(order.TableId, order.Table?.TableNumber))) return ChangePlan.No(thing, "changedAgain", page: "/orders");
            var table = await _db.RestaurantTables.FirstOrDefaultAsync(t => t.Id == before.TableId && t.IsActive, ct);
            if (table is null || await TakenAsync(table.Id, order, ct)) return ChangePlan.No(thing, "tableTaken", before.Table);
            return Move(thing, order, table);
        }

        private ChangePlan Move(LookThing thing, KitchenOrder order, RestaurantTable to) => new()
        {
            Thing = thing, Lines = new[] { new ChangeLine("table", "text", order.Table?.TableNumber, to.TableNumber) }, Also = new[] { "oldTableFree", "sameBill" },
            Before = ChangeState.Write(new TableState(order.TableId, order.Table?.TableNumber)), After = ChangeState.Write(new TableState(to.Id, to.TableNumber)),
            Make = () => (order.TableId, order.Table, order.Version) = (to.Id, to, order.Version + 1),
            Tell = () => SendAsync(order, "OrderUpdated", order.ToDto())
        };

        private async Task<KitchenOrder?> LoadAsync(int id, CancellationToken ct)
        {
            await ChangeState.HoldAsync<KitchenOrder>(_db, id, ct);
            return await _db.KitchenOrders.Include(o => o.Items).Include(o => o.Table).FirstOrDefaultAsync(o => o.Id == id && o.OutletId == _db.CurrentOutletId, ct);
        }

        private Task<bool> BilledAsync(int id, CancellationToken ct) => OrderService.BilledAsync(_db, id, ct);

        // As in OrderService.MoveTable: today's open order, or guests that paid and have not left.
        private Task<bool> TakenAsync(int tableId, KitchenOrder but, CancellationToken ct) => _db.KitchenOrders.AnyAsync(o => o.TableId == tableId && o.Id != but.Id && o.BusinessDate == but.BusinessDate
            && (TableBoard.Open.Contains(o.Status) || (o.Status == OrderStatus.Completed && o.TableFreedAt == null)), ct);

        private async Task<List<RestaurantTable>> FreeTablesAsync(KitchenOrder order, CancellationToken ct)
        {
            var taken = await _db.KitchenOrders.Where(o => o.TableId != null && o.BusinessDate == order.BusinessDate && (TableBoard.Open.Contains(o.Status) || (o.Status == OrderStatus.Completed && o.TableFreedAt == null)))
                .Select(o => o.TableId!.Value).ToListAsync(ct);
            return await _db.RestaurantTables.AsNoTracking().Where(t => t.IsActive && t.OutletId == _db.CurrentOutletId && !taken.Contains(t.Id)).OrderBy(t => t.SortOrder).ThenBy(t => t.Id).ToListAsync(ct);
        }

        private static OrderState StateOf(KitchenOrder o) => new(o.Version, o.Status.ToString(), o.TableId, o.Table?.TableNumber, o.CancelReason, o.Items.OrderBy(i => i.Id).Select(i => Copy(i, i.Quantity, i.Id)).ToList());

        private static OrderItem Copy(OrderItem i, int quantity) => Copy(i, quantity, 0);
        private static OrderItem Copy(OrderItem i, int quantity, int id) => new()
        {
            Id = id, TenantId = i.TenantId, MenuItemId = i.MenuItemId, ItemName = i.ItemName, UnitPrice = i.UnitPrice, Quantity = quantity, Measure = i.Measure, Note = i.Note, VariantId = i.VariantId,
            AddOnIds = i.AddOnIds, Options = i.Options, ChoiceIds = i.ChoiceIds, StationId = i.StationId, StationName = i.StationName, IsOpenItem = i.IsOpenItem, Complimentary = i.Complimentary, Round = i.Round, Includes = i.Includes
        };

        // Before tax, as on the Tables screen. A dish on the house counts 0.
        private static decimal TotalOf(IEnumerable<OrderItem> items) => items.Sum(i => i.Complimentary ? 0m : Math.Round(i.Quantity * i.UnitPrice, 2, MidpointRounding.AwayFromZero));

        private Task SendAsync(KitchenOrder order, string message, object data) => _hub.Clients.Group($"tenant-{order.TenantId}").SendAsync(message, data);
    }
}
