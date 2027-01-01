using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Platform;

namespace POSSystem.Retail
{
    public record RetailCustomerRequest(string? Name, string? Phone, decimal? CreditLimit, bool? IsActive, string? Note);

    public record RetailKhataPaymentRequest(decimal? Amount, string? Mode, string? Note);

    public record RetailCustomerDto(int Id, string Name, string? Phone, decimal CreditLimit, bool IsActive, string? Note, decimal Balance, decimal Available);

    public record RetailKhataEntryDto(int Id, string Kind, decimal Amount, string? Mode, int? SaleNumber, string? Note, DateTime CreatedAt, string? CreatedBy,
        int? CorrectsId = null, bool Corrected = false);

    public record RetailKhataTakeBackRequest(string? Reason);

    public record RetailCustomerDetailDto(RetailCustomerDto Customer, List<RetailKhataEntryDto> Entries);

    // RTL08b: the khata book. Owners and managers add customers with a credit limit; cashiers find them at the counter,
    // put a bill (or part of it) on their khata within the limit, and take payments in cash or UPI.
    public static class RetailKhataBook
    {
        public const decimal MaxLimit = 100000m;
        public const int EntriesShown = 100;
        private static readonly string[] Keepers = { "admin", "manager" };
        private static readonly string[] Sellers = { "cashier", "manager", "admin" };

        private static IResult Problem(string message) => Results.BadRequest(new { message });

        private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

        // What a customer owes: bills less payments and returns. Above 0 means they owe the shop.
        public static async Task<Dictionary<int, decimal>> BalancesAsync(AppDbContext db, IEnumerable<int>? customerIds = null)
        {
            var entries = db.RetailKhataEntries.AsNoTracking();
            if (customerIds != null)
            {
                var ids = customerIds.ToList();
                entries = entries.Where(e => ids.Contains(e.RetailCustomerId));
            }
            return await entries.GroupBy(e => e.RetailCustomerId)
                .Select(g => new { g.Key, Owed = g.Sum(e => e.Kind == RetailKhataEntry.Bill ? e.Amount : -e.Amount) })
                .ToDictionaryAsync(x => x.Key, x => x.Owed);
        }

        private static RetailCustomerDto ToDto(RetailCustomer c, decimal balance) =>
            new(c.Id, c.Name, c.Phone, c.CreditLimit, c.IsActive, c.Note, balance, Math.Max(0m, c.CreditLimit - balance));

        // Called from the counter before a bill is paid with part on khata. The amount must fit what is left of the bill
        // after UPI and the customer's credit limit. A bill with a khata part gives no change (FIX04, checked in RetailSales).
        public static async Task<(RetailCustomer? Customer, string? Problem)> CheckBillAsync(AppDbContext db, int? customerId, decimal amount, decimal room)
        {
            if (customerId is not { } id) return (null, "Pick the customer whose khata this bill goes on.");
            var customer = await db.RetailCustomers.FirstOrDefaultAsync(c => c.Id == id);
            if (customer == null || !customer.IsActive) return (null, "This customer can't buy on khata. Ask the owner.");
            if (decimal.Round(amount, 2) != amount) return (null, "Use at most 2 decimals in the khata amount.");
            if (amount > room) return (null, "The khata amount can't be more than what is left of the bill after UPI.");
            var balance = (await BalancesAsync(db, new[] { id })).GetValueOrDefault(id);
            if (balance + amount > customer.CreditLimit)
                return (null, $"{customer.Name} can take ₹{Math.Max(0m, customer.CreditLimit - balance):0.00} more on khata. Take the rest in cash or UPI.");
            return (customer, null);
        }

        public static void AddBill(AppDbContext db, RetailCustomer customer, RetailSale sale) =>
            db.RetailKhataEntries.Add(new RetailKhataEntry { RetailCustomerId = customer.Id, Kind = RetailKhataEntry.Bill, Amount = sale.Khata, Sale = sale });

        // A return from a khata bill takes the money off the khata instead of giving it back.
        public static void AddReturn(AppDbContext db, RetailSale sale, RetailReturn back) =>
            db.RetailKhataEntries.Add(new RetailKhataEntry
            {
                RetailCustomerId = sale.RetailCustomerId ?? 0, Kind = RetailKhataEntry.Return, Amount = back.Amount, RetailSaleId = sale.Id,
                Note = $"Return on bill {sale.Number}",
            });

        private static async Task<string?> Apply(AppDbContext db, RetailCustomer customer, RetailCustomerRequest req)
        {
            var name = Clean(req.Name);
            if (name == null) return "Type the customer's name.";
            if (name.Length > 60) return "Keep the name to 60 letters.";
            var phone = Clean(req.Phone);
            if (phone != null)
            {
                phone = new string(phone.Where(char.IsAsciiDigit).ToArray());
                if (phone.Length == 12 && phone.StartsWith("91")) phone = phone[2..];
                if (phone.Length != 10) return "Type a 10-digit mobile number, or leave it empty.";
                if (await db.RetailCustomers.AnyAsync(c => c.Phone == phone && c.Id != customer.Id)) return "duplicate";
            }
            if (req.CreditLimit is not { } limit || limit <= 0 || limit > MaxLimit) return "The credit limit must be more than ₹0, up to ₹1,00,000.";
            if (decimal.Round(limit, 2) != limit) return "Use at most 2 decimals in the credit limit.";
            var note = Clean(req.Note);
            if (note is { Length: > 100 }) return "Keep the note to 100 letters.";
            customer.Name = name;
            customer.Phone = phone;
            customer.CreditLimit = limit;
            customer.IsActive = req.IsActive ?? true;
            customer.Note = note;
            return null;
        }

        private static IResult Refused(string problem) => problem == "duplicate"
            ? Results.Conflict(new { message = "Another customer has this mobile number." })
            : Problem(problem);

        public static IEndpointRouteBuilder MapRetailKhataEndpoints(this IEndpointRouteBuilder app)
        {
            var group = app.MapGroup("/api/retail/khata").WithTags("Retail").RequireCapability(Capabilities.Retail);

            // Cashiers see active customers to pick one at the counter; owners and managers can ask for all.
            group.MapGet("/customers", async (string? q, bool? all, AppDbContext db, System.Security.Claims.ClaimsPrincipal user) =>
            {
                var keeper = user.IsInRole("admin") || user.IsInRole("manager");
                var query = db.RetailCustomers.AsNoTracking();
                if (!(all == true && keeper)) query = query.Where(c => c.IsActive);
                var text = q?.Trim() ?? string.Empty;
                if (text.Length > 0)
                {
                    var lower = text.ToLowerInvariant();
                    var digits = new string(text.Where(char.IsAsciiDigit).ToArray());
                    query = query.Where(c => c.Name.ToLower().Contains(lower) || (digits.Length >= 4 && c.Phone != null && c.Phone.Contains(digits)));
                }
                var customers = await query.OrderBy(c => c.Name).ThenBy(c => c.Id).Take(200).ToListAsync();
                var balances = await BalancesAsync(db, customers.Select(c => c.Id));
                return Results.Ok(customers.Select(c => ToDto(c, balances.GetValueOrDefault(c.Id))).ToList());
            }).RequireAuthorization(p => p.RequireRole(Sellers)).WithName("ListRetailCustomers").WithSummary("Khata customers with what each owes");

            group.MapGet("/customers/{id:int}", async (int id, AppDbContext db) =>
            {
                var customer = await db.RetailCustomers.AsNoTracking().FirstOrDefaultAsync(c => c.Id == id);
                if (customer == null) return Results.NotFound();
                var balance = (await BalancesAsync(db, new[] { id })).GetValueOrDefault(id);
                var entries = await db.RetailKhataEntries.AsNoTracking().Where(e => e.RetailCustomerId == id)
                    .OrderByDescending(e => e.Id).Take(EntriesShown)
                    .Select(e => new RetailKhataEntryDto(e.Id, e.Kind, e.Amount, e.Mode, e.Sale != null ? e.Sale.Number : null, e.Note, e.CreatedAt, e.CreatedBy,
                        e.CorrectsId, db.RetailKhataEntries.Any(c => c.CorrectsId == e.Id)))
                    .ToListAsync();
                return Results.Ok(new RetailCustomerDetailDto(ToDto(customer, balance), entries));
            }).RequireAuthorization(p => p.RequireRole(Keepers)).WithName("GetRetailCustomer").WithSummary("One khata customer with the latest khata lines");

            group.MapPost("/customers", async (RetailCustomerRequest req, AppDbContext db) =>
            {
                var customer = new RetailCustomer();
                var problem = await Apply(db, customer, req);
                if (problem != null) return Refused(problem);
                db.RetailCustomers.Add(customer);
                await db.SaveChangesAsync();
                return Results.Created($"/api/retail/khata/customers/{customer.Id}", ToDto(customer, 0m));
            }).RequireAuthorization(p => p.RequireRole(Keepers)).WithName("AddRetailCustomer").WithSummary("Add a customer who may buy on khata");

            // A lower limit never wipes what is owed; it only stops new khata bills until the balance comes down.
            group.MapPut("/customers/{id:int}", async (int id, RetailCustomerRequest req, AppDbContext db) =>
            {
                var customer = await db.RetailCustomers.FirstOrDefaultAsync(c => c.Id == id);
                if (customer == null) return Results.NotFound();
                var problem = await Apply(db, customer, req);
                if (problem != null) return Refused(problem);
                await db.SaveChangesAsync();
                var balance = (await BalancesAsync(db, new[] { id })).GetValueOrDefault(id);
                return Results.Ok(ToDto(customer, balance));
            }).RequireAuthorization(p => p.RequireRole(Keepers)).WithName("UpdateRetailCustomer").WithSummary("Change a khata customer or stop their khata");

            group.MapPost("/customers/{id:int}/payments", async (int id, RetailKhataPaymentRequest req, AppDbContext db, System.Security.Claims.ClaimsPrincipal user) =>
            {
                var customer = await db.RetailCustomers.FirstOrDefaultAsync(c => c.Id == id);
                if (customer == null) return Results.NotFound();
                var mode = req.Mode?.Trim().ToLowerInvariant();
                if (mode != "cash" && mode != "upi") return Problem("Choose how the money came: cash or UPI.");
                if (req.Amount is not { } amount || amount <= 0) return Problem("Type the amount the customer paid.");
                if (decimal.Round(amount, 2) != amount) return Problem("Use at most 2 decimals in the amount.");
                var balance = (await BalancesAsync(db, new[] { id })).GetValueOrDefault(id);
                if (amount > balance) return Problem($"{customer.Name} owes ₹{Math.Max(0m, balance):0.00}. Take at most that.");
                var note = Clean(req.Note);
                if (note is { Length: > 100 }) return Problem("Keep the note to 100 letters.");
                // P6-01a (Mahesh, 15 Dec 2026): the payment counts in the shift of whoever took it.
                var shiftId = (await RetailShifts.OpenShiftAsync(db, user))?.Id;
                db.RetailKhataEntries.Add(new RetailKhataEntry { RetailCustomerId = id, Kind = RetailKhataEntry.Payment, Amount = amount, Mode = mode, Note = note, RetailShiftId = shiftId });
                await db.SaveChangesAsync();
                return Results.Ok(ToDto(customer, balance - amount));
            }).RequireAuthorization(p => p.RequireRole(Sellers)).WithName("PayRetailKhata").WithSummary("Take a khata payment in cash or UPI");

            // KHFIX1 (owner, 24 Dec 2026): a payment typed wrong (amount, person, cash instead of UPI) is taken back; then the right one is typed.
            // The drawer changes only while the shift it was taken in is open; a closed shift was counted already.
            group.MapPost("/payments/{id:int}/take-back", TakeBackAsync)
                .RequireAuthorization(p => p.RequireRole(Keepers)).WithName("TakeBackRetailKhataPayment").WithSummary("Take back a khata payment that was typed wrong; both lines stay");

            return app;
        }

        // Also called by the Help box (HELP4), which shows a card first.
        public static async Task<IResult> TakeBackAsync(int id, RetailKhataTakeBackRequest req, AppDbContext db)
        {
            var reason = Clean(req.Reason);
            if (reason == null) return Problem("Write why the payment is taken back.");
            if (reason.Length > 80) return Problem("Keep the reason to 80 letters.");
            var payment = await db.RetailKhataEntries.AsNoTracking().FirstOrDefaultAsync(e => e.Id == id && e.Kind == RetailKhataEntry.Payment);
            if (payment == null) return Results.NotFound(new { message = "This payment was not found." });
            if (payment.CorrectsId != null) return Problem("This line is a correction already.");
            if (await db.RetailKhataEntries.AnyAsync(e => e.CorrectsId == id)) return Results.Conflict(new { message = "This payment was already taken back." });
            var open = payment.RetailShiftId is { } shift && await db.RetailShifts.AnyAsync(s => s.Id == shift && s.ClosedAt == null);
            db.RetailKhataEntries.Add(new RetailKhataEntry
            {
                RetailCustomerId = payment.RetailCustomerId, Kind = RetailKhataEntry.Payment, Amount = -payment.Amount, Mode = payment.Mode,
                Note = $"Correction: {reason}", RetailShiftId = open ? payment.RetailShiftId : null, CorrectsId = payment.Id, OutletId = payment.OutletId,
            });
            try
            {
                await db.SaveChangesAsync();
            }
            catch (DbUpdateException)
            {
                return Results.Conflict(new { message = "This payment was already taken back." });
            }
            var customer = await db.RetailCustomers.AsNoTracking().FirstAsync(c => c.Id == payment.RetailCustomerId);
            return Results.Ok(ToDto(customer, (await BalancesAsync(db, new[] { customer.Id })).GetValueOrDefault(customer.Id)));
        }
    }
}
