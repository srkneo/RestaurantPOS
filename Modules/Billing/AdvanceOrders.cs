using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using System.Globalization;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using POSSystem.Data;
using POSSystem.Interfaces;
using POSSystem.Models;
using POSSystem.Platform;

namespace POSSystem.Billing
{
    // ADV1a (Mahesh, 13 Dec 2026): advance orders (service, release job and endpoints; the tables are in AdvanceOrder.cs). A takeaway or delivery order booked for a later time (a birthday cake
    // for tomorrow), with an optional advance in Cash or UPI. It is kept apart from kitchen orders until the outlet's lead
    // time before it is due; then the release job makes a normal order (with a token) that the kitchen sees.
    // When that order's bill is made, the advance is added to the bill as an "Advance" payment.
    public record AdvanceSettingsDto(bool AdvanceOrdersEnabled, int AdvanceLeadMinutes);
    public record BookAdvanceRequest(string? OrderType, string? CustomerName, string? CustomerPhone, string? DeliveryAddress,
        DateTime? ScheduledFor, List<OrderItemRequest>? Items, string? Note = null, string? AdvanceMethod = null, decimal AdvanceAmount = 0m,
        string? Reference = null, Guid? ClientOrderId = null);
    public record AdvancePaymentRequest(string? Method, decimal Amount, string? Reference, int Version);
    public record CancelAdvanceRequest(string? Reason, int Version);
    public record ReleaseAdvanceRequest(int Version);
    public record AdvancePaymentDto(int Id, string Method, decimal Amount, string? Reference, DateTime ReceivedAt, int? BillId, decimal? Used);
    public record AdvanceOrderDto(int Id, string OrderType, string CustomerName, string CustomerPhone, string? DeliveryAddress, DateTime ScheduledFor,
        string ItemsText, decimal OrderValue, string? Note, string Status, decimal AdvancePaid, decimal AdvanceUsed, decimal ToReturn,
        int? KitchenOrderId, int? TokenNumber, DateTime? ReleasedAt, string? ReleaseProblem, string? CancelReason, int Version,
        IReadOnlyList<AdvancePaymentDto> Payments);

    public static class AdvanceRules
    {
        public const int MinMinutesAhead = 30;
        public const int MaxDaysAhead = 60;
        public const int MinLead = 15;
        public const int MaxLead = 1440;
        public const int MaxLines = 100;
        public const string TurnedOff = "Advance orders are turned off. The owner can turn them on in Billing settings.";
        public const string NoDineIn = "An advance order is for takeaway or delivery.";
        public const string NoOpenItems = "An advance order can have menu items only, not open items.";
        public const string BadTime = "Choose a time from 30 minutes to 60 days ahead.";
        public const string NeedsName = "Enter the customer's name.";
        public const string NeedsMobile = "Enter the customer's 10-digit mobile number.";
        public const string TooMuch = "The advance can be at most the order value.";
        public const string CashOrUpi = "Choose Cash or UPI for the advance.";
        public const string NeedsReason = "Enter why the advance order is cancelled (3 to 200 characters).";
        public const string Changed = "This advance order was changed on another screen.";

        public static string Money(decimal amount) => amount.ToString("0.##", CultureInfo.InvariantCulture);

        public static string Cut(string text, int max) => text.Length > max ? text[..max] : text;

        // Booked orders are let into the kitchen this many minutes before they are due.
        public static bool IsDue(AdvanceOrder order, int leadMinutes, DateTime utcNow) =>
            order.Status == AdvanceStatus.Booked && order.ScheduledFor.AddMinutes(-Math.Clamp(leadMinutes, MinLead, MaxLead)) <= utcNow;

        public static List<OrderItemRequest> Items(AdvanceOrder order) =>
            JsonSerializer.Deserialize<List<OrderItemRequest>>(order.ItemsJson) ?? new List<OrderItemRequest>();
    }

    public class AdvanceService
    {
        private readonly AppDbContext _db;
        private readonly IOrderService _orders;

        public AdvanceService(AppDbContext db, IOrderService orders)
        {
            _db = db;
            _orders = orders;
        }

        private async Task<Outlet> OutletAsync() =>
            await _db.Outlets.FirstOrDefaultAsync(o => o.Id == _db.CurrentOutletId && o.TenantId == _db.CurrentTenantId)
            ?? throw new KeyNotFoundException("Outlet not found.");

        public async Task<AdvanceSettingsDto> Settings()
        {
            var s = (await OutletAsync()).GetSettings();
            return new AdvanceSettingsDto(s.AdvanceOrdersEnabled, s.AdvanceLeadMinutes);
        }

        public async Task<AdvanceSettingsDto> SaveSettings(AdvanceSettingsDto request)
        {
            if (request.AdvanceLeadMinutes < AdvanceRules.MinLead || request.AdvanceLeadMinutes > AdvanceRules.MaxLead)
                throw new ArgumentException("Send to the kitchen from 15 minutes to 24 hours (1440 minutes) before.");
            var outlet = await OutletAsync();
            var s = outlet.GetSettings();
            s.AdvanceOrdersEnabled = request.AdvanceOrdersEnabled;
            s.AdvanceLeadMinutes = request.AdvanceLeadMinutes;
            outlet.Settings = s.ToJson();
            await _db.SaveChangesAsync();
            return new AdvanceSettingsDto(s.AdvanceOrdersEnabled, s.AdvanceLeadMinutes);
        }

        private async Task<OutletSettings> MustBeOn()
        {
            var settings = (await OutletAsync()).GetSettings();
            if (!settings.AdvanceOrdersEnabled) throw new ArgumentException(AdvanceRules.TurnedOff);
            return settings;
        }

        private static PaymentMethod CashOrUpi(string? method) =>
            Enum.TryParse<PaymentMethod>(method, true, out var m) && !int.TryParse(method, out _) && m is PaymentMethod.Cash or PaymentMethod.Upi
                ? m : throw new ArgumentException(AdvanceRules.CashOrUpi);

        public async Task<AdvanceOrder> Book(BookAdvanceRequest request)
        {
            if (request.ClientOrderId is Guid again)
            {
                var existing = await _db.AdvanceOrders.Include(a => a.Payments).FirstOrDefaultAsync(a => a.ClientOrderId == again);
                if (existing != null) return existing;
            }
            var settings = await MustBeOn();
            if (!Enum.TryParse<OrderType>(request.OrderType, true, out var type) || int.TryParse(request.OrderType, out _))
                throw new ArgumentException("Choose Takeaway or Delivery.");
            if (type == OrderType.DineIn) throw new ArgumentException(AdvanceRules.NoDineIn);
            if (type == OrderType.Takeaway && !settings.TakeawayEnabled) throw new ArgumentException("Takeaway orders are turned off for this outlet.");
            if (type == OrderType.Delivery && !settings.DeliveryEnabled) throw new ArgumentException(DeliveryRules.TurnedOff);

            var now = DateTime.UtcNow;
            if (request.ScheduledFor is not DateTime when) throw new ArgumentException(AdvanceRules.BadTime);
            when = when.Kind == DateTimeKind.Local ? when.ToUniversalTime() : DateTime.SpecifyKind(when, DateTimeKind.Utc);
            if (when < now.AddMinutes(AdvanceRules.MinMinutesAhead) || when > now.AddDays(AdvanceRules.MaxDaysAhead))
                throw new ArgumentException(AdvanceRules.BadTime);

            var name = request.CustomerName?.Trim();
            if (string.IsNullOrEmpty(name) || name.Length > 100) throw new ArgumentException(AdvanceRules.NeedsName);
            var phone = DeliveryRules.Mobile(request.CustomerPhone) ?? throw new ArgumentException(AdvanceRules.NeedsMobile);
            string? address = null;
            if (type == OrderType.Delivery) address = DeliveryRules.Address(request.DeliveryAddress) ?? throw new ArgumentException(DeliveryRules.NeedsAddress);
            var note = string.IsNullOrWhiteSpace(request.Note) ? null : request.Note.Trim();
            if (note is { Length: > 200 }) throw new ArgumentException("A note can be at most 200 characters.");

            var items = request.Items ?? new List<OrderItemRequest>();
            if (items.Count > AdvanceRules.MaxLines) throw new ArgumentException("An advance order can have at most 100 lines.");
            if (items.Any(OpenItems.IsOpen)) throw new ArgumentException(AdvanceRules.NoOpenItems);
            // Checked and priced like a normal order now, except sold out and serving hours (those are checked when it is released).
            var lines = await _orders.PriceItems(items);
            var value = lines.Sum(l => l.UnitPrice * l.Quantity);

            var order = new AdvanceOrder
            {
                OrderType = type,
                CustomerName = name,
                CustomerPhone = phone,
                DeliveryAddress = address,
                ScheduledFor = when,
                ItemsJson = JsonSerializer.Serialize(items),
                ItemsText = AdvanceRules.Cut(string.Join(", ", lines.Select(l => $"{l.Quantity} x {l.ItemName}")), 500),
                OrderValue = value,
                Note = note,
                BookedBy = _db.CurrentUserId,
                ClientOrderId = request.ClientOrderId ?? Guid.NewGuid()
            };
            var amount = BillCalculator.Paise(request.AdvanceAmount);
            if (amount < 0) throw new ArgumentException("Enter an advance of 0 or more.");
            if (amount > 0)
            {
                if (amount > value) throw new ArgumentException(AdvanceRules.TooMuch);
                AddMoney(order, CashOrUpi(request.AdvanceMethod), amount, request.Reference);
            }
            _db.AdvanceOrders.Add(order);
            await CashIn(order, order.Payments.ToList());
            await _db.SaveChangesAsync();
            return order;
        }

        private AdvancePayment AddMoney(AdvanceOrder order, PaymentMethod method, decimal amount, string? reference)
        {
            var refText = reference?.Trim();
            if (refText is { Length: > 40 }) throw new ArgumentException("The reference can be at most 40 characters.");
            var payment = new AdvancePayment
            {
                TenantId = _db.CurrentTenantId,
                Method = method,
                Amount = amount,
                Reference = string.IsNullOrEmpty(refText) ? null : refText,
                ReceivedAt = DateTime.UtcNow,
                ReceivedBy = _db.CurrentUserId
            };
            order.Payments.Add(payment);
            return payment;
        }

        // Cash advances go into the drawer, so the open shift expects that cash too (a cash-in line, as for cash tips).
        // The caller passes only the money taken now: some database providers give a new payment its Id before saving.
        private async Task CashIn(AdvanceOrder order, IEnumerable<AdvancePayment> added)
        {
            var cash = added.Where(p => p.Method == PaymentMethod.Cash).Sum(p => p.Amount);
            if (cash <= 0) return;
            var shift = await _db.CashShifts.Include(s => s.Movements)
                .FirstOrDefaultAsync(s => s.OutletId == _db.CurrentOutletId && s.ClosedAt == null);
            if (shift == null) return;
            shift.Movements.Add(new CashMovement
            {
                TenantId = _db.CurrentTenantId,
                Kind = CashMovementKind.In,
                Amount = cash,
                Reason = AdvanceRules.Cut($"Advance from {order.CustomerName}", 100),
                At = DateTime.UtcNow,
                By = _db.CurrentUserId
            });
            shift.Version++;
        }

        private async Task<AdvanceOrder> Load(int id) =>
            await _db.AdvanceOrders.Include(a => a.Payments).FirstOrDefaultAsync(a => a.Id == id && a.OutletId == _db.CurrentOutletId)
            ?? throw new KeyNotFoundException("Advance order not found.");

        public async Task<AdvanceOrder> AddPayment(int id, AdvancePaymentRequest request)
        {
            await MustBeOn();
            var order = await Load(id);
            if (order.Version != request.Version) throw new OrderConflictException(AdvanceRules.Changed);
            if (order.Status != AdvanceStatus.Booked)
                throw new OrderConflictException("This advance order is already in the kitchen or cancelled. Take the money on its bill.");
            var method = CashOrUpi(request.Method);
            var amount = BillCalculator.Paise(request.Amount);
            if (amount <= 0) throw new ArgumentException("Enter an amount above 0.");
            if (order.Payments.Sum(p => p.Amount) + amount > order.OrderValue) throw new ArgumentException(AdvanceRules.TooMuch);
            var added = AddMoney(order, method, amount, request.Reference);
            await CashIn(order, new[] { added });
            order.Version++;
            await _db.SaveChangesAsync();
            return order;
        }

        // Only a booked order is cancelled here; once released, cancel its order as usual. The advance is returned by
        // staff with a cash out (with a reason) or by UPI; the screen shows it as to be returned.
        public async Task<AdvanceOrder> Cancel(int id, CancelAdvanceRequest request)
        {
            var order = await Load(id);
            if (order.Version != request.Version) throw new OrderConflictException(AdvanceRules.Changed);
            if (order.Status != AdvanceStatus.Booked)
                throw new OrderConflictException("Only a booked advance order can be cancelled here. Cancel its order on the Orders page.");
            var reason = request.Reason?.Trim();
            if (reason is null || reason.Length < 3 || reason.Length > 200) throw new ArgumentException(AdvanceRules.NeedsReason);
            order.Status = AdvanceStatus.Cancelled;
            order.CancelReason = reason;
            order.CancelledAt = DateTime.UtcNow;
            order.Version++;
            await _db.SaveChangesAsync();
            return order;
        }

        // Send a booked order to the kitchen now (early, or after a failed release once the item is back).
        public async Task<AdvanceOrder> ReleaseNow(int id, int version)
        {
            var order = await Load(id);
            if (order.Version != version) throw new OrderConflictException(AdvanceRules.Changed);
            if (order.Status != AdvanceStatus.Booked) throw new OrderConflictException("This advance order is already in the kitchen or cancelled.");
            await Release(_db, _orders, order);
            await _db.SaveChangesAsync();
            return order;
        }

        // Makes the kitchen order. Throws ArgumentException when the order can no longer be made (sold out, turned off ...).
        public static async Task Release(AppDbContext db, IOrderService orders, AdvanceOrder order)
        {
            // The kitchen ticket and the staff report show a name, never the id of the login.
            var bookedBy = order.BookedBy == null ? null : await db.Users.AsNoTracking().Where(u => u.Id == order.BookedBy).Select(u => u.DisplayName ?? u.Email).FirstOrDefaultAsync();
            var kitchen = await orders.CreateOrder(new OrderRequest
            {
                OrderType = order.OrderType,
                CustomerName = order.CustomerName,
                CustomerPhone = order.CustomerPhone,
                DeliveryAddress = order.DeliveryAddress,
                Items = AdvanceRules.Items(order),
                ClientOrderId = order.ClientOrderId,
                TakenBy = bookedBy
            });
            order.KitchenOrderId = kitchen.Id;
            order.Status = AdvanceStatus.Released;
            order.ReleasedAt = DateTime.UtcNow;
            order.ReleaseProblem = null;
            order.Version++;
        }

        // Every booked order that is due now, in every business: one scope each, signed in as the staff who booked it.
        public static async Task<int> ReleaseDue(IServiceScopeFactory scopes, DateTime utcNow, ILogger? log = null)
        {
            List<AdvanceOrder> candidates;
            Dictionary<(int, int), int> leads;
            using (var scope = scopes.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var latest = utcNow.AddMinutes(AdvanceRules.MaxLead);
                candidates = await db.AdvanceOrders.IgnoreQueryFilters().AsNoTracking()
                    .Where(a => a.Status == AdvanceStatus.Booked && a.ScheduledFor <= latest).ToListAsync();
                if (candidates.Count == 0) return 0;
                var outletIds = candidates.Select(a => a.OutletId).Distinct().ToList();
                leads = (await db.Outlets.IgnoreQueryFilters().AsNoTracking().Where(o => outletIds.Contains(o.Id)).ToListAsync())
                    .ToDictionary(o => (o.TenantId, o.Id), o => o.GetSettings().AdvanceLeadMinutes);
            }

            var released = 0;
            foreach (var c in candidates.Where(c => AdvanceRules.IsDue(c, leads.TryGetValue((c.TenantId, c.OutletId), out var lead) ? lead : 60, utcNow)))
            {
                using var scope = scopes.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                db.CurrentTenantId = c.TenantId;
                db.CurrentOutletId = c.OutletId;
                db.CurrentUserId = c.BookedBy;
                var order = await db.AdvanceOrders.Include(a => a.Payments).FirstOrDefaultAsync(a => a.Id == c.Id);
                if (order == null || order.Status != AdvanceStatus.Booked) continue;
                try
                {
                    await Release(db, scope.ServiceProvider.GetRequiredService<IOrderService>(), order);
                    released++;
                }
                catch (ArgumentException e)
                {
                    order.ReleaseProblem = AdvanceRules.Cut(e.Message, 200);
                }
                try
                {
                    await db.SaveChangesAsync();
                }
                catch (DbUpdateConcurrencyException)
                {
                    // Staff changed it at the same moment; the next run looks again (the order's ClientOrderId stops a second order).
                    log?.LogInformation("Advance order {Id} changed during release", c.Id);
                }
            }
            return released;
        }

        // Called when a bill is made: the order's advance becomes "Advance" payments on the bill, up to what is due.
        public static async Task<Bill> UseOnBill(AppDbContext db, BillService bills, Bill bill)
        {
            var order = await db.AdvanceOrders.Include(a => a.Payments).FirstOrDefaultAsync(a => a.KitchenOrderId == bill.KitchenOrderId);
            if (order == null || order.Payments.Count == 0) return bill;
            var oldBills = order.Payments.Where(p => p.BillId != null).Select(p => p.BillId!.Value).Distinct().ToList();
            var voidBills = await db.Bills.Where(b => oldBills.Contains(b.Id) && b.Status == BillStatus.Void).Select(b => b.Id).ToListAsync();
            foreach (var payment in order.Payments.Where(p => p.BillId == null || voidBills.Contains(p.BillId.Value)).OrderBy(p => p.ReceivedAt).ToList())
            {
                var due = BillService.DueOf(bill);
                if (due <= 0) break;
                var use = Math.Min(payment.Amount, due);
                try
                {
                    bill = await bills.AddPayment(bill.Id, new AddPaymentRequest("Advance", use, null, $"Advance order {order.Id}", bill.Version), fromAdvance: true);
                }
                catch (ArgumentException)
                {
                    break;
                }
                payment.BillId = bill.Id;
                payment.Used = use;
                await db.SaveChangesAsync();
            }
            return bill;
        }

        public async Task<List<AdvanceOrderDto>> List(DateOnly? from, DateOnly? to)
        {
            var outlet = await OutletAsync();
            var zone = BusinessClock.FindZone(outlet.TimeZone);
            var first = from ?? DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, zone));
            var last = to ?? first.AddDays(AdvanceRules.MaxDaysAhead);
            if (last < first || last.DayNumber - first.DayNumber > 62) throw new ArgumentException("Choose up to 62 days.");
            var start = TimeZoneInfo.ConvertTimeToUtc(first.ToDateTime(TimeOnly.MinValue), zone);
            var end = TimeZoneInfo.ConvertTimeToUtc(last.AddDays(1).ToDateTime(TimeOnly.MinValue), zone);
            var orders = await _db.AdvanceOrders.Include(a => a.Payments)
                .Where(a => a.OutletId == _db.CurrentOutletId && a.ScheduledFor >= start && a.ScheduledFor < end)
                .OrderBy(a => a.ScheduledFor).ToListAsync();
            return await Describe(orders);
        }

        public async Task<AdvanceOrderDto> One(AdvanceOrder order) => (await Describe(new List<AdvanceOrder> { order }))[0];

        private async Task<List<AdvanceOrderDto>> Describe(List<AdvanceOrder> orders)
        {
            var kitchenIds = orders.Where(o => o.KitchenOrderId != null).Select(o => o.KitchenOrderId!.Value).ToList();
            var kitchen = await _db.KitchenOrders.Where(k => kitchenIds.Contains(k.Id))
                .Select(k => new { k.Id, k.TokenNumber, k.Status }).ToDictionaryAsync(k => k.Id);
            var billIds = orders.SelectMany(o => o.Payments).Where(p => p.BillId != null).Select(p => p.BillId!.Value).ToList();
            var liveBills = await _db.Bills.Where(b => (billIds.Contains(b.Id) || kitchenIds.Contains(b.KitchenOrderId)) && b.Status != BillStatus.Void)
                .Select(b => new { b.Id, b.KitchenOrderId }).ToListAsync();
            return orders.Select(o =>
            {
                var paid = o.Payments.Sum(p => p.Amount);
                var used = o.Payments.Where(p => p.BillId != null && liveBills.Any(b => b.Id == p.BillId)).Sum(p => p.Used ?? 0m);
                var k = o.KitchenOrderId is int kid && kitchen.TryGetValue(kid, out var found) ? found : null;
                var billMade = o.KitchenOrderId != null && liveBills.Any(b => b.KitchenOrderId == o.KitchenOrderId);
                var toReturn = o.Status == AdvanceStatus.Cancelled ? paid
                    : o.Status == AdvanceStatus.Released && (k?.Status == OrderStatus.Cancelled || billMade) ? paid - used : 0m;
                return new AdvanceOrderDto(o.Id, o.OrderType.ToString(), o.CustomerName, o.CustomerPhone, o.DeliveryAddress, o.ScheduledFor,
                    o.ItemsText, o.OrderValue, o.Note, o.Status.ToString(), paid, used, toReturn, o.KitchenOrderId, k?.TokenNumber, o.ReleasedAt,
                    o.ReleaseProblem, o.CancelReason, o.Version,
                    o.Payments.OrderBy(p => p.ReceivedAt)
                        .Select(p => new AdvancePaymentDto(p.Id, p.Method.ToString(), p.Amount, p.Reference, p.ReceivedAt, p.BillId, p.Used)).ToList());
            }).ToList();
        }

        // Cash and UPI advances taken on this business day (for the day report).
        public static async Task<decimal> ReceivedOn(AppDbContext db, DateOnly date, Outlet outlet)
        {
            var windowStart = DateTime.SpecifyKind(date.ToDateTime(TimeOnly.MinValue).AddDays(-1), DateTimeKind.Utc);
            var windowEnd = windowStart.AddDays(3);
            var outletId = db.CurrentOutletId;
            var payments = await (from p in db.AdvancePayments
                                  join a in db.AdvanceOrders on p.AdvanceOrderId equals a.Id
                                  where a.OutletId == outletId && p.ReceivedAt >= windowStart && p.ReceivedAt < windowEnd
                                  select new { p.ReceivedAt, p.Amount }).ToListAsync();
            return payments.Where(p => BusinessClock.BusinessDate(p.ReceivedAt, outlet.TimeZone, outlet.BusinessDayStartHour) == date).Sum(p => p.Amount);
        }
    }

    // Looks for due advance orders once a minute.
    public class AdvanceReleaseWorker : BackgroundService
    {
        private readonly IServiceScopeFactory _scopes;
        private readonly ILogger<AdvanceReleaseWorker> _log;

        public AdvanceReleaseWorker(IServiceScopeFactory scopes, ILogger<AdvanceReleaseWorker> log)
        {
            _scopes = scopes;
            _log = log;
        }

        protected override async Task ExecuteAsync(CancellationToken stop)
        {
            try
            {
                while (!stop.IsCancellationRequested)
                {
                    await Task.Delay(TimeSpan.FromMinutes(1), stop);
                    try
                    {
                        await AdvanceService.ReleaseDue(_scopes, DateTime.UtcNow, _log);
                    }
                    catch (Exception e) when (e is not OperationCanceledException)
                    {
                        _log.LogWarning(e, "Advance order release failed");
                    }
                }
            }
            catch (OperationCanceledException) { }
        }
    }

    public static class AdvanceEndpoints
    {
        private static readonly string[] Till = { "cashier", "manager", "admin" };

        private static async Task<IResult> Run(Func<Task<IResult>> action)
        {
            try { return await action(); }
            catch (KeyNotFoundException e) { return Results.NotFound(new { message = e.Message }); }
            catch (OrderConflictException e) { return Results.Conflict(new { message = e.Message }); }
            catch (DbUpdateConcurrencyException) { return Results.Conflict(new { message = AdvanceRules.Changed }); }
            catch (ArgumentException e) { return Results.BadRequest(new { message = e.Message }); }
        }

        public static WebApplication MapAdvanceOrderEndpoints(this WebApplication app)
        {
            var group = app.MapGroup("/api/advance-orders").WithTags("Advance orders").RequireCapability(Capabilities.AdvanceOrders);

            group.MapGet("/settings", async (AdvanceService s) => Results.Ok(await s.Settings()))
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("GetAdvanceSettings").WithSummary("Whether advance orders are on, and how many minutes before they reach the kitchen");

            group.MapPut("/settings", (AdvanceSettingsDto request, AdvanceService s) => Run(async () => Results.Ok(await s.SaveSettings(request))))
                .RequireAuthorization(p => p.RequireRole("admin"))
                .WithName("SaveAdvanceSettings").WithSummary("Turn advance orders on or off and set the minutes before they reach the kitchen");

            group.MapGet("", (DateOnly? from, DateOnly? to, AdvanceService s) => Run(async () => Results.Ok(await s.List(from, to))))
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("GetAdvanceOrders").WithSummary("Advance orders due between two dates (outlet time), soonest first");

            group.MapPost("", (BookAdvanceRequest request, AdvanceService s) => Run(async () =>
                {
                    var order = await s.Book(request);
                    return Results.Created($"/api/advance-orders/{order.Id}", await s.One(order));
                }))
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("BookAdvanceOrder").WithSummary("Book a takeaway or delivery order for a later time, with an optional advance");

            group.MapPost("/{id:int}/payments", (int id, AdvancePaymentRequest request, AdvanceService s) =>
                    Run(async () => Results.Ok(await s.One(await s.AddPayment(id, request)))))
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("AddAdvancePayment").WithSummary("Take more advance (Cash or UPI) on a booked order");

            group.MapPost("/{id:int}/cancel", (int id, CancelAdvanceRequest request, AdvanceService s) =>
                    Run(async () => Results.Ok(await s.One(await s.Cancel(id, request)))))
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("CancelAdvanceOrder").WithSummary("Cancel a booked order with a reason; the advance is shown as to be returned");

            group.MapPost("/{id:int}/release", (int id, ReleaseAdvanceRequest request, AdvanceService s) =>
                    Run(async () => Results.Ok(await s.One(await s.ReleaseNow(id, request.Version)))))
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("ReleaseAdvanceOrder").WithSummary("Send a booked order to the kitchen now");

            return app;
        }
    }
}
