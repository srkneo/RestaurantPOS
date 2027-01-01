using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Dtos;
using POSSystem.Hubs;
using POSSystem.Interfaces;
using POSSystem.Models;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace POSSystem.Services
{
    public class OrderService : IOrderService
    {
        private readonly IOrderRepository _orderRepository;
        private readonly AppDbContext _context;
        private readonly IHubContext<OrderHub> _hubContext;

        // Cancelling goes through CancelOrder (it needs a reason), not through a status change.
        private static readonly Dictionary<OrderStatus, OrderStatus[]> AllowedTransitions = new()
        {
            // Served / Completed straight away: the food went out without the kitchen screen marking it ready.
            [OrderStatus.Received] = new[] { OrderStatus.Preparing, OrderStatus.Ready, OrderStatus.Served, OrderStatus.Completed },
            [OrderStatus.Preparing] = new[] { OrderStatus.Ready, OrderStatus.Served, OrderStatus.Completed },
            // KBACK1 (owner, 24 Dec 2026): Ready pressed by mistake: back to Preparing, so the ticket is on the kitchen screen again.
            [OrderStatus.Ready] = new[] { OrderStatus.Preparing, OrderStatus.Served, OrderStatus.Completed },
            [OrderStatus.Served] = new[] { OrderStatus.Completed },
            [OrderStatus.Completed] = Array.Empty<OrderStatus>(),
            [OrderStatus.Cancelled] = Array.Empty<OrderStatus>()
        };

        // Digits with spaces or dashes as people type them (98250 12345, 98250-12345, +91 98250 12345); at least 6 digits.
        private static readonly Regex PhonePattern = new(@"^\+?(?=(?:\D*\d){6})[0-9 -]{6,20}$");

        // An order with a bill that is not void: nothing on it changes any more (also asked by the Help box, OrderChanges).
        public static Task<bool> BilledAsync(AppDbContext db, int orderId, CancellationToken ct) =>
            db.Bills.AnyAsync(b => b.KitchenOrderId == orderId && b.Status != BillStatus.Void, ct);

        // Can more of this dish be sold now? An open item has no stock and no switch.
        public static Task<bool> OnSaleAsync(AppDbContext db, int menuItemId, CancellationToken ct) =>
            db.MenuItems.AnyAsync(m => m.Id == menuItemId && (m.IsOpenItem || (!m.IsDeleted && m.IsAvailable)), ct);

        public OrderService(IOrderRepository orderRepository, AppDbContext context, IHubContext<OrderHub> hubContext)
        {
            _orderRepository = orderRepository;
            _context = context;
            _hubContext = hubContext;
        }

        private async Task<Outlet?> CurrentOutlet() =>
            await _context.Outlets.AsNoTracking().FirstOrDefaultAsync(o => o.Id == _context.CurrentOutletId && o.TenantId == _context.CurrentTenantId);

        private static DateOnly TodayFor(Outlet? outlet) =>
            BusinessClock.BusinessDate(DateTime.UtcNow, outlet?.TimeZone, outlet?.BusinessDayStartHour ?? BusinessClock.DefaultDayStartHour);

        // Orders of one business day for the signed-in outlet; today when no date is given.
        public async Task<List<KitchenOrder>> GetOrders(DateOnly? businessDate = null)
        {
            var date = businessDate ?? TodayFor(await CurrentOutlet());
            return await _orderRepository.GetOrders(date);
        }

        public async Task<KitchenOrder?> GetOrder(int id) => await _orderRepository.GetOrder(id);

        public async Task<List<OrderItem>> PriceItems(List<OrderItemRequest>? items)
        {
            var outlet = await CurrentOutlet();
            return await BuildItems(items, outlet?.GetSettings() ?? new OutletSettings(), later: true);
        }

        public async Task<KitchenOrder> CreateOrder(OrderRequest orderRequest)
        {
            if (orderRequest.ClientOrderId.HasValue)
            {
                var existing = await _context.KitchenOrders.Include(o => o.Items).Include(o => o.Table)
                    .FirstOrDefaultAsync(o => o.ClientOrderId == orderRequest.ClientOrderId.Value);
                if (existing != null) return existing;
            }

            var outlet = await CurrentOutlet();
            var settings = outlet?.GetSettings() ?? new OutletSettings();
            var orderType = orderRequest.OrderType ?? settings.DefaultOrderType;
            if (orderType == OrderType.DineIn && !settings.DineInEnabled) throw new ArgumentException("Dine-in orders are turned off for this outlet.");
            if (orderType == OrderType.Takeaway && !settings.TakeawayEnabled) throw new ArgumentException("Takeaway orders are turned off for this outlet.");
            if (orderType == OrderType.Delivery && !settings.DeliveryEnabled) throw new ArgumentException(DeliveryRules.TurnedOff);

            int? tableId = null;
            string? customerName = string.IsNullOrWhiteSpace(orderRequest.CustomerName) ? null : orderRequest.CustomerName.Trim();
            string? customerPhone = string.IsNullOrWhiteSpace(orderRequest.CustomerPhone) ? null : orderRequest.CustomerPhone.Trim();
            if (customerName is { Length: > 100 }) throw new ArgumentException("Customer name can be at most 100 characters.");
            if (customerPhone != null && !PhonePattern.IsMatch(customerPhone)) throw new ArgumentException("Enter a valid phone number.");

            string? deliveryAddress = null;
            if (orderType == OrderType.Delivery)
            {
                // DLV1a: name, a 10-digit mobile (kept as 10 digits) and an address; never a table.
                if (orderRequest.Table is > 0) throw new ArgumentException(DeliveryRules.NoTable);
                if (customerName == null) throw new ArgumentException(DeliveryRules.NeedsName);
                customerPhone = DeliveryRules.Mobile(customerPhone) ?? throw new ArgumentException(DeliveryRules.NeedsMobile);
                deliveryAddress = DeliveryRules.Address(orderRequest.DeliveryAddress) ?? throw new ArgumentException(DeliveryRules.NeedsAddress);
            }
            else if (orderType == OrderType.DineIn)
            {
                // A simple counter (bakery) serves dine-in guests without table numbers.
                if (orderRequest.Table is not > 0)
                {
                    if (!settings.SimpleCounter) throw new ArgumentException("Choose a table for a dine-in order.");
                }
                else
                {
                    var tableExists = await _context.RestaurantTables.AnyAsync(t => t.Id == orderRequest.Table.Value && t.IsActive);
                    if (!tableExists) throw new ArgumentException("That table does not exist or is not in use.");
                    tableId = orderRequest.Table.Value;
                }
            }
            else if (settings.TakeawayNeedsName && !settings.SimpleCounter && customerName == null)
            {
                throw new ArgumentException("Enter the customer's name for a takeaway order.");
            }

            // GUEST1a: number of guests (dine-in only); the owner may make it required. QR orders from a guest's phone are not refused for it.
            var guests = POSSystem.Orders.GuestRules.Check(orderType, orderRequest.Guests, settings,
                fromQr: orderRequest.TakenBy == POSSystem.Orders.QrOrdering.TakenBy);

            var orderItems = await BuildItems(orderRequest.Items, settings);
            var businessDate = TodayFor(outlet);

            var order = new KitchenOrder
            {
                OrderType = orderType,
                TableId = tableId,
                CustomerName = customerName,
                CustomerPhone = customerPhone,
                DeliveryAddress = deliveryAddress,
                Guests = guests,
                Status = OrderStatus.Received,
                Items = orderItems,
                BusinessDate = businessDate,
                ClientOrderId = orderRequest.ClientOrderId ?? Guid.NewGuid(),
                TakenBy = orderRequest.TakenBy,
                Version = 1
            };
            order.TokenNumber = await NextToken(businessDate, settings.FirstToken);

            try
            {
                await _orderRepository.CreateOrder(order);
            }
            catch (DbUpdateException) when (orderRequest.ClientOrderId.HasValue)
            {
                // The same order arrived twice at the same moment (two open tabs, or a retry racing the first try):
                // the unique index let only one through. Answer with that one instead of an error.
                _context.ChangeTracker.Clear();
                var first = await _context.KitchenOrders.Include(o => o.Items).Include(o => o.Table)
                    .FirstOrDefaultAsync(o => o.ClientOrderId == orderRequest.ClientOrderId.Value);
                if (first == null) throw;
                return first;
            }
            if (order.TableId.HasValue && order.Table == null) order.Table = await _context.RestaurantTables.FindAsync(order.TableId.Value);

            await _hubContext.Clients.Group($"tenant-{order.TenantId}").SendAsync("ReceiveNewOrder", order.ToDto());
            return order;
        }

        // Checks the lines against the live menu and copies name and price, so later menu changes never alter this order.
        private async Task<List<OrderItem>> BuildItems(List<OrderItemRequest>? requested, OutletSettings settings, bool later = false)
        {
            if (requested == null || requested.Count == 0) throw new ArgumentException("Order must contain at least one item.");
            foreach (var line in requested)
            {
                if (line.Quantity < 1 || line.Quantity > settings.MaxItemQuantity)
                    throw new ArgumentException($"Quantity must be between 1 and {settings.MaxItemQuantity}.");
                if (line.Note is { Length: > 200 }) throw new ArgumentException("A note can be at most 200 characters.");
            }

            // OPEN1a: open items use the outlet's hidden "Open item"; only the other lines are checked against the menu.
            var openItem = requested.Any(POSSystem.Models.OpenItems.IsOpen) ? await POSSystem.Models.OpenItems.HiddenItem(_context) : null;
            var ids = requested.Where(i => !POSSystem.Models.OpenItems.IsOpen(i)).Select(i => i.MenuItemId).Distinct().ToList();
            var menu = await _context.MenuItems.Where(m => ids.Contains(m.Id) && !m.IsDeleted).ToDictionaryAsync(m => m.Id);
            foreach (var id in ids)
            {
                if (!menu.TryGetValue(id, out var item)) throw new ArgumentException("An item in the order is not on the menu.");
                if (!item.IsAvailable && !later) throw new ArgumentException($"{item.Name} is sold out.");
            }

            // Time-based menu: a category served only at certain hours cannot be ordered outside them.
            var categoryIds = menu.Values.Where(m => m.CategoryId != null).Select(m => m.CategoryId!.Value).Distinct().ToList();
            var timed = await _context.MenuCategories
                .Where(c => categoryIds.Contains(c.Id) && c.AvailableFrom != null && c.AvailableTo != null).ToListAsync();
            if (timed.Count > 0 && !later)
            {
                var now = POSSystem.Menu.MenuHours.LocalNow((await CurrentOutlet())?.TimeZone);
                foreach (var item in menu.Values)
                {
                    var hours = timed.FirstOrDefault(c => c.Id == item.CategoryId);
                    if (hours != null && !POSSystem.Menu.MenuHours.IsOpen(hours.AvailableFrom, hours.AvailableTo, now))
                        throw new ArgumentException(
                            $"{item.Name} is served only {POSSystem.Menu.MenuHours.Text(hours.AvailableFrom)}-{POSSystem.Menu.MenuHours.Text(hours.AvailableTo)}.");
                }
            }

            // Sizes and extras of these items: the price comes from them when the item has any.
            var variants = await _context.ItemVariants.Where(v => ids.Contains(v.MenuItemId)).ToListAsync();
            var addOns = await _context.ItemAddOns.Where(a => ids.Contains(a.MenuItemId)).ToListAsync();
            // ADD1: add-on groups of these items, with their rules and prices by size.
            var addOnGroups = await POSSystem.Menu.MenuAddOnGroups.ForItems(_context, ids);
            // Kitchen stations of these items, copied onto each line.
            var stationIds = menu.Values.Where(m => m.StationId != null).Select(m => m.StationId!.Value).Distinct().ToList();
            var stations = await _context.KitchenStations.Where(s => stationIds.Contains(s.Id)).ToDictionaryAsync(s => s.Id, s => s.Name);
            // Combos list their parts for the kitchen.
            var includes = await POSSystem.Menu.Combos.IncludesFor(_context, ids);
            return requested.Select(i =>
            {
                if (POSSystem.Models.OpenItems.IsOpen(i)) return POSSystem.Models.OpenItems.Line(i, openItem!, settings);
                var line = POSSystem.Menu.MenuOptions.PriceLine(i, menu[i.MenuItemId], variants, addOns, addOnGroups);
                if (includes.TryGetValue(i.MenuItemId, out var parts)) line.Includes = parts;
                var stationId = menu[i.MenuItemId].StationId;
                if (stationId != null && stations.TryGetValue(stationId.Value, out var stationName))
                {
                    line.StationId = stationId;
                    line.StationName = stationName;
                }
                return line;
            }).ToList();
        }

        // Next token for this outlet and business day. On Postgres one statement adds 1, so two tills
        // ordering at the same moment always get different tokens.
        private async Task<int> NextToken(DateOnly businessDate, int firstToken)
        {
            var tenantId = _context.CurrentTenantId;
            var outletId = _context.CurrentOutletId;
            if (_context.Database.IsRelational())
            {
                var tokens = await _context.Database.SqlQuery<int>($@"
                    INSERT INTO restaurant.""OrderCounters"" (""TenantId"", ""OutletId"", ""BusinessDate"", ""LastToken"")
                    VALUES ({tenantId}, {outletId}, {businessDate}, {firstToken})
                    ON CONFLICT (""TenantId"", ""OutletId"", ""BusinessDate"")
                    DO UPDATE SET ""LastToken"" = ""OrderCounters"".""LastToken"" + 1
                    RETURNING ""LastToken"" AS ""Value""").ToListAsync();
                return tokens.Single();
            }

            var max = await _context.KitchenOrders
                .Where(o => o.OutletId == outletId && o.BusinessDate == businessDate)
                .Select(o => (int?)o.TokenNumber)
                .MaxAsync();
            return max.HasValue ? max.Value + 1 : firstToken;
        }

        public async Task CompleteOrder(int id)
        {
            await _orderRepository.CompleteOrder(id);
        }

        public Task UpdateOrderStatus(int id, OrderStatus status) => UpdateOrderStatus(id, status, null);

        public async Task UpdateOrderStatus(int id, OrderStatus status, int? version)
        {
            var order = await _context.KitchenOrders.FirstOrDefaultAsync(o => o.Id == id);
            if (order == null) return;
            if (version.HasValue && version.Value != order.Version)
                throw new OrderConflictException("This order was changed on another screen.");
            if (!AllowedTransitions[order.Status].Contains(status))
                throw new InvalidOperationException($"Cannot change status from {order.Status} to {status}");

            // Food served at a table whose bill is already paid or on due (pay later): the guests are done, so the order closes.
            if (status == OrderStatus.Served && await _context.Bills.AnyAsync(b => b.KitchenOrderId == id
                && (b.Status == BillStatus.Paid || (b.Status == BillStatus.Unpaid && b.DueCustomerId != null))))
                status = OrderStatus.Completed;

            var now = DateTime.UtcNow;
            if (status == OrderStatus.Preparing && order.Status == OrderStatus.Ready) order.ReadyAt = null;
            else if (status == OrderStatus.Preparing) order.PreparingAt = now;
            order.Status = status;
            if (status == OrderStatus.Ready) order.ReadyAt = now;
            if (status == OrderStatus.Completed) order.CompletedAt = now;
            order.Version++;
            await SaveChecked();

            await _hubContext.Clients.Group($"tenant-{order.TenantId}").SendAsync("OrderStatusChanged",
                new { orderId = order.Id, tokenNumber = order.TokenNumber, status = status.ToString(), version = order.Version });
        }

        // Allowed only before the kitchen starts cooking. The order is kept, never deleted.
        public async Task<KitchenOrder> CancelOrder(int id, string? reason, int version)
        {
            var order = await LoadForChange(id, version);
            var text = reason?.Trim();
            if (string.IsNullOrEmpty(text)) throw new ArgumentException("Give a reason for cancelling.");
            if (text.Length > 200) throw new ArgumentException("The reason can be at most 200 characters.");

            order.Status = OrderStatus.Cancelled;
            order.CancelledAt = DateTime.UtcNow;
            order.CancelReason = text;
            order.Version++;
            await SaveChecked();

            await _hubContext.Clients.Group($"tenant-{order.TenantId}").SendAsync("OrderStatusChanged",
                new { orderId = order.Id, tokenNumber = order.TokenNumber, status = order.Status.ToString(), version = order.Version });
            return order;
        }

        // Replaces the lines of an order before the kitchen starts cooking.
        public async Task<KitchenOrder> UpdateOrderItems(int id, List<OrderItemRequest> items, int version)
        {
            var order = await LoadForChange(id, version);
            var outlet = await CurrentOutlet();
            var newItems = await BuildItems(items, outlet?.GetSettings() ?? new OutletSettings());

            _context.OrderItems.RemoveRange(order.Items);
            order.Items = newItems;
            order.Version++;
            await SaveChecked();

            await _hubContext.Clients.Group($"tenant-{order.TenantId}").SendAsync("OrderUpdated", order.ToDto());
            return order;
        }

        // Running tab: a new round of items on a table's open order, also after cooking started.
        // A Ready order goes back to the kitchen (Received) so the new round shows up there.
        public async Task<KitchenOrder> AddItems(int id, List<OrderItemRequest> items, int version)
        {
            var order = await _context.KitchenOrders.Include(o => o.Items).Include(o => o.Table).FirstOrDefaultAsync(o => o.Id == id)
                ?? throw new KeyNotFoundException("Order not found.");
            if (order.Version != version) throw new OrderConflictException("This order was changed on another screen.");
            if (order.Status is OrderStatus.Completed or OrderStatus.Cancelled)
                throw new OrderStateException("This order is closed. Place a new order instead.");
            // A printed bill that is not paid yet takes the new round too: same token, same bill number, new total.
            // Once any money is received the bill is fixed; more items then need a new order.
            var bill = await _context.Bills.Include(b => b.Lines).Include(b => b.Payments)
                .FirstOrDefaultAsync(b => b.KitchenOrderId == id && b.Status != BillStatus.Void);
            if (bill != null && (bill.Status != BillStatus.Unpaid || bill.Payments.Count > 0))
                throw new POSSystem.Billing.BilledOrderException();

            var outlet = await CurrentOutlet();
            var newItems = await BuildItems(items, outlet?.GetSettings() ?? new OutletSettings());
            var round = order.Items.Count == 0 ? 1 : order.Items.Max(i => i.Round) + 1;
            foreach (var item in newItems)
            {
                item.Round = round;
                order.Items.Add(item);
            }
            if (order.Status is OrderStatus.Ready or OrderStatus.Served)
            {
                order.Status = OrderStatus.Received;
                order.ReadyAt = null;
                order.CalledAt = null;
            }
            if (bill != null) await POSSystem.Billing.BillService.RefreshUnpaid(_context, bill, order);
            order.Version++;
            await SaveChecked();

            await _hubContext.Clients.Group($"tenant-{order.TenantId}").SendAsync("OrderUpdated", order.ToDto());
            return order;
        }

        // Guests changed tables: the open order (and its printed bill, if any) moves to a free table.
        public async Task<KitchenOrder> MoveTable(int id, int tableId, int version)
        {
            var order = await _context.KitchenOrders.Include(o => o.Items).Include(o => o.Table).FirstOrDefaultAsync(o => o.Id == id)
                ?? throw new KeyNotFoundException("Order not found.");
            if (order.Version != version) throw new OrderConflictException("This order was changed on another screen.");
            if (order.OrderType != OrderType.DineIn) throw new ArgumentException("Only dine-in orders have a table.");
            if (order.Status is OrderStatus.Completed or OrderStatus.Cancelled) throw new OrderStateException("This order is closed.");
            if (order.TableId == tableId) throw new ArgumentException("The order is already on this table.");
            var table = await _context.RestaurantTables.FirstOrDefaultAsync(t => t.Id == tableId && t.IsActive && t.OutletId == _context.CurrentOutletId)
                ?? throw new ArgumentException("Choose a table that is in use.");
            var open = POSSystem.Orders.TableBoard.Open;
            var today = TodayFor(await CurrentOutlet());
            if (await _context.KitchenOrders.AnyAsync(o => o.TableId == tableId && o.Id != id && o.BusinessDate == today
                && (open.Contains(o.Status) || (o.Status == OrderStatus.Completed && o.TableFreedAt == null))))
                throw new ArgumentException($"Table {table.TableNumber} already has an open order.");

            order.TableId = table.Id;
            order.Table = table;
            order.Version++;
            await SaveChecked();

            await _hubContext.Clients.Group($"tenant-{order.TenantId}").SendAsync("OrderUpdated", order.ToDto());
            return order;
        }

        // MOVE1a: one KOT round or some items go to another table. They join that table's open order as a new round,
        // or start a new order (new token) on a free table. The kitchen sees the change live; nothing is printed again.
        // When nothing is left, the source order is closed with "Moved to table X" and its table is free.
        public async Task<(KitchenOrder Source, KitchenOrder Target)> MoveItems(int id, POSSystem.Orders.MoveItemsRequest request)
        {
            var source = await _context.KitchenOrders.Include(o => o.Items).Include(o => o.Table).FirstOrDefaultAsync(o => o.Id == id)
                ?? throw new KeyNotFoundException("Order not found.");
            if (source.Version != request.Version) throw new OrderConflictException("This order was changed on another screen.");
            if (source.OrderType != OrderType.DineIn || source.TableId == null) throw new ArgumentException("Only dine-in orders on a table can move items.");
            if (source.Status is OrderStatus.Completed or OrderStatus.Cancelled) throw new OrderStateException("This order is closed.");
            if (await _context.Bills.AnyAsync(b => b.KitchenOrderId == id && b.Status != BillStatus.Void))
                throw new POSSystem.Billing.BilledOrderException("Bill printed: void the bill first to move items.");
            if (source.TableId == request.TargetTableId) throw new ArgumentException("Choose another table.");
            var table = await _context.RestaurantTables.FirstOrDefaultAsync(t => t.Id == request.TargetTableId && t.IsActive && t.OutletId == _context.CurrentOutletId)
                ?? throw new ArgumentException("Choose a table that is in use.");

            // What moves: a whole round, or the chosen quantities.
            var hasLines = request.Lines is { Count: > 0 };
            if (request.Round.HasValue == hasLines) throw new ArgumentException("Choose a KOT round or the items to move.");
            var moving = new List<(OrderItem Item, int Quantity)>();
            if (request.Round is int round)
            {
                moving = source.Items.Where(i => i.Round == round).Select(i => (i, i.Quantity)).ToList();
                if (moving.Count == 0) throw new ArgumentException($"This order has no KOT round {round}.");
            }
            else
            {
                var lines = request.Lines!;
                if (lines.Any(l => l.Quantity <= 0)) throw new ArgumentException("Each quantity must be at least 1.");
                if (lines.Select(l => l.OrderItemId).Distinct().Count() != lines.Count) throw new ArgumentException("Each item can be chosen once.");
                foreach (var line in lines)
                {
                    var item = source.Items.FirstOrDefault(i => i.Id == line.OrderItemId)
                        ?? throw new ArgumentException("An item is not on this order any more. Open the order again.");
                    if (line.Quantity > item.Quantity) throw new ArgumentException($"Only {item.Quantity} x {item.ItemName} on this order.");
                    moving.Add((item, line.Quantity));
                }
            }

            // Where it goes: the table's open order today, or a new order.
            var outlet = await CurrentOutlet();
            var settings = outlet?.GetSettings() ?? new OutletSettings();
            var today = TodayFor(outlet);
            var open = POSSystem.Orders.TableBoard.Open;
            var target = await _context.KitchenOrders.Include(o => o.Items)
                .Where(o => o.TableId == table.Id && o.BusinessDate == today && open.Contains(o.Status))
                .OrderBy(o => o.Id).FirstOrDefaultAsync();
            if (target == null && await _context.KitchenOrders.AnyAsync(o => o.TableId == table.Id && o.BusinessDate == today
                && o.Status == OrderStatus.Completed && o.TableFreedAt == null))
                throw new ArgumentException($"Table {table.TableNumber} is not free yet. Mark the guests as left first.");
            if (target != null && await _context.Bills.AnyAsync(b => b.KitchenOrderId == target.Id && b.Status != BillStatus.Void))
                throw new POSSystem.Billing.BilledOrderException($"Bill printed on table {table.TableNumber}: choose another table.");

            var isNew = target == null;
            int newRound;
            if (target == null)
            {
                target = new KitchenOrder
                {
                    OrderType = OrderType.DineIn,
                    TableId = table.Id,
                    CustomerName = source.CustomerName,
                    CustomerPhone = source.CustomerPhone,
                    TakenBy = source.TakenBy,
                    Status = source.Status,
                    PreparingAt = source.PreparingAt,
                    ReadyAt = source.ReadyAt,
                    CalledAt = source.CalledAt,
                    BusinessDate = today,
                    ClientOrderId = Guid.NewGuid(),
                    Version = 1,
                };
                newRound = 1;
            }
            else
            {
                newRound = target.Items.Count == 0 ? 1 : target.Items.Max(i => i.Round) + 1;
                // The kitchen still has to finish what moved over.
                if (Stage(source.Status) < Stage(target.Status))
                {
                    target.Status = source.Status;
                    if (target.Status != OrderStatus.Ready)
                    {
                        target.ReadyAt = null;
                        target.CalledAt = null;
                    }
                }
                target.Version++;
            }

            foreach (var (item, quantity) in moving)
            {
                target.Items.Add(CopyLine(item, quantity, newRound));
                if (quantity == item.Quantity)
                {
                    _context.OrderItems.Remove(item);
                    source.Items.Remove(item);
                }
                else
                {
                    item.Quantity -= quantity;
                }
            }
            if (isNew)
            {
                target.TokenNumber = await NextToken(today, settings.FirstToken);
                _context.KitchenOrders.Add(target);
            }

            var closed = source.Items.Count == 0;
            if (closed)
            {
                source.Status = OrderStatus.Cancelled;
                source.CancelledAt = DateTime.UtcNow;
                source.CancelReason = $"Moved to table {table.TableNumber}";
            }
            source.Version++;
            _context.AuditLogs.Add(new AuditLog
            {
                TenantId = source.TenantId,
                Action = "Move items",
                EntityType = nameof(KitchenOrder),
                EntityId = source.Id.ToString(),
                Details = System.Text.Json.JsonSerializer.Serialize(new
                {
                    fromToken = source.TokenNumber,
                    fromTable = source.Table?.TableNumber,
                    toTable = table.TableNumber,
                    round = request.Round,
                    items = moving.Select(m => new { name = m.Item.ItemName, quantity = m.Quantity }).ToList(),
                }),
            });
            await SaveChecked();
            target.Table = table;

            var group = _hubContext.Clients.Group($"tenant-{source.TenantId}");
            await group.SendAsync(isNew ? "ReceiveNewOrder" : "OrderUpdated", target.ToDto());
            if (closed)
                // mergedInto keeps the kitchen screen from showing "cancelled": the food is still wanted, on the other token.
                await group.SendAsync("OrderStatusChanged", new
                {
                    orderId = source.Id, tokenNumber = source.TokenNumber, status = source.Status.ToString(), version = source.Version,
                    mergedInto = target.TokenNumber, movedTo = table.TableNumber,
                });
            else
                await group.SendAsync("OrderUpdated", source.ToDto());
            return (source, target);
        }

        // Open order without a bill, at the version the screen saw.
        private async Task<KitchenOrder> LoadOpen(int id, int version)
        {
            var order = await _context.KitchenOrders.Include(o => o.Items).Include(o => o.Table).FirstOrDefaultAsync(o => o.Id == id)
                ?? throw new KeyNotFoundException("Order not found.");
            if (order.Version != version) throw new OrderConflictException("This order was changed on another screen.");
            if (order.Status is OrderStatus.Completed or OrderStatus.Cancelled) throw new OrderStateException("This order is closed.");
            if (await _context.Bills.AnyAsync(b => b.KitchenOrderId == id && b.Status != BillStatus.Void))
                throw new POSSystem.Billing.BilledOrderException();
            return order;
        }

        // A copy of an order line for another order (lines are copied, never moved between orders).
        private static OrderItem CopyLine(OrderItem item, int quantity, int round) => new()
        {
            TenantId = item.TenantId, MenuItemId = item.MenuItemId, ItemName = item.ItemName, UnitPrice = item.UnitPrice,
            Quantity = quantity, Note = item.Note, VariantId = item.VariantId, AddOnIds = item.AddOnIds, Options = item.Options, Measure = item.Measure,
            ChoiceIds = item.ChoiceIds, IsOpenItem = item.IsOpenItem, Complimentary = item.Complimentary,
            StationId = item.StationId, StationName = item.StationName, Round = round, Includes = item.Includes,
        };

        private static int Stage(OrderStatus status) => status switch
        {
            OrderStatus.Received => 0,
            OrderStatus.Preparing => 1,
            _ => 2,
        };

        // Merge tables: the other order's items join this one as later rounds, and the other order is closed
        // (cancelled with "Merged into token N", never deleted). One bill for both tables.
        public async Task<KitchenOrder> MergeInto(int id, int fromOrderId, int version, int fromVersion)
        {
            if (id == fromOrderId) throw new ArgumentException("Choose another order to merge.");
            var order = await LoadOpen(id, version);
            var from = await LoadOpen(fromOrderId, fromVersion);

            var offset = order.Items.Count == 0 ? 0 : order.Items.Max(i => i.Round);
            var moving = from.Items.ToList();
            foreach (var item in moving) order.Items.Add(CopyLine(item, item.Quantity, item.Round + offset));
            _context.OrderItems.RemoveRange(moving);
            from.Items.Clear();
            // The kitchen still has to finish what the other table was waiting for.
            if (Stage(from.Status) < Stage(order.Status))
            {
                order.Status = from.Status;
                if (order.Status != OrderStatus.Ready)
                {
                    order.ReadyAt = null;
                    order.CalledAt = null;
                }
            }
            order.Version++;

            from.Status = OrderStatus.Cancelled;
            from.CancelledAt = DateTime.UtcNow;
            from.CancelReason = $"Merged into token {order.TokenNumber}";
            from.Version++;
            await SaveChecked();

            var group = _hubContext.Clients.Group($"tenant-{order.TenantId}");
            await group.SendAsync("OrderUpdated", order.ToDto());
            await group.SendAsync("OrderStatusChanged",
                new { orderId = from.Id, tokenNumber = from.TokenNumber, status = from.Status.ToString(), version = from.Version, mergedInto = order.TokenNumber });
            return order;
        }

        // Split the bill: the chosen quantities move to a new order (new token, same table) that is billed on its own.
        public async Task<KitchenOrder> Split(int id, List<POSSystem.Orders.SplitLine>? lines, int version)
        {
            var order = await LoadOpen(id, version);
            var chosen = (lines ?? new()).Where(l => l.Quantity > 0).ToList();
            if (chosen.Count == 0) throw new ArgumentException("Choose the items to split off.");
            if (chosen.Select(l => l.OrderItemId).Distinct().Count() != chosen.Count) throw new ArgumentException("Each item can be chosen once.");
            foreach (var line in chosen)
            {
                var item = order.Items.FirstOrDefault(i => i.Id == line.OrderItemId)
                    ?? throw new ArgumentException("An item is not on this order any more. Open the order again.");
                if (line.Quantity > item.Quantity) throw new ArgumentException($"Only {item.Quantity} x {item.ItemName} on this order.");
            }
            if (chosen.Sum(l => l.Quantity) >= order.Items.Sum(i => i.Quantity))
                throw new ArgumentException("Keep at least one item on this order. To move everything, use Move table.");

            var outlet = await CurrentOutlet();
            var settings = outlet?.GetSettings() ?? new OutletSettings();
            var businessDate = TodayFor(outlet);
            var split = new KitchenOrder
            {
                OrderType = order.OrderType,
                TableId = order.TableId,
                CustomerName = order.CustomerName,
                CustomerPhone = order.CustomerPhone,
                DeliveryAddress = order.DeliveryAddress,
                Status = order.Status,
                PreparingAt = order.PreparingAt,
                ReadyAt = order.ReadyAt,
                CalledAt = order.CalledAt,
                BusinessDate = businessDate,
                ClientOrderId = Guid.NewGuid(),
                Version = 1,
            };
            foreach (var line in chosen)
            {
                var item = order.Items.First(i => i.Id == line.OrderItemId);
                split.Items.Add(CopyLine(item, line.Quantity, item.Round));
                if (line.Quantity == item.Quantity)
                {
                    _context.OrderItems.Remove(item);
                    order.Items.Remove(item);
                }
                else
                {
                    item.Quantity -= line.Quantity;
                }
            }
            split.TokenNumber = await NextToken(businessDate, settings.FirstToken);
            _context.KitchenOrders.Add(split);
            order.Version++;
            await SaveChecked();
            split.Table = order.Table;

            var group = _hubContext.Clients.Group($"tenant-{order.TenantId}");
            await group.SendAsync("OrderUpdated", order.ToDto());
            await group.SendAsync("ReceiveNewOrder", split.ToDto());
            return split;
        }

        private async Task<KitchenOrder> LoadForChange(int id, int version)
        {
            var order = await _context.KitchenOrders.Include(o => o.Items).Include(o => o.Table).FirstOrDefaultAsync(o => o.Id == id)
                ?? throw new KeyNotFoundException("Order not found.");
            if (order.Version != version) throw new OrderConflictException("This order was changed on another screen.");
            if (order.Status != OrderStatus.Received)
                throw new OrderStateException("Cooking has started, so this order can no longer be changed.");
            if (await _context.Bills.AnyAsync(b => b.KitchenOrderId == id && b.Status != BillStatus.Void))
                throw new POSSystem.Billing.BilledOrderException();
            return order;
        }

        private async Task SaveChecked()
        {
            try
            {
                await _context.SaveChangesAsync();
            }
            catch (DbUpdateConcurrencyException)
            {
                throw new OrderConflictException("This order was changed on another screen.");
            }
        }
    }
}
