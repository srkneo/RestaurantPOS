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
    public record RetailLineRequest(int ProductId, decimal Quantity);

    // Cash and UPI only. Hold true parks the bill; HeldSaleId pays (or holds again) a parked bill.
    public record RetailSaleRequest(List<RetailLineRequest>? Lines, int? DiscountId, decimal? Cash, decimal? Upi, bool? Hold, string? HoldName, int? HeldSaleId, int? CustomerId = null, decimal? Khata = null);

    public record RetailHeldDto(int Id, string? HoldName, int Lines, decimal Total, DateTime CreatedAt);

    public record RetailDiscountRequest(string? Name, decimal Percent, decimal? MaxAmount, bool? IsActive);

    public record RetailDiscountDto(int Id, string Name, decimal Percent, decimal? MaxAmount, bool IsActive);

    // RTL03 (Mahesh, 15 Dec 2026): grocery bills (pay with cash and/or UPI, hold and resume) and the owner's discount list.
    public static class RetailSaleEndpoints
    {
        public const int MaxLines = 300;
        public const int MaxHeld = 20;
        private static readonly string[] Sellers = { "admin", "manager", "cashier" };
        private static readonly string[] Keepers = { "admin", "manager" };

        private static IResult Problem(string message) => Results.BadRequest(new { message });

        // The priced items for the request, or the message to show.
        public static async Task<(List<RetailPricedItem>? Items, RetailDiscount? Discount, string? Problem)> ReadAsync(AppDbContext db, RetailSaleRequest req)
        {
            var lines = req.Lines ?? new List<RetailLineRequest>();
            if (lines.Count == 0) return (null, null, "Scan at least one product.");
            if (lines.Count > MaxLines) return (null, null, $"A bill can have at most {MaxLines} lines.");
            var ids = lines.Select(l => l.ProductId).Distinct().ToList();
            var products = await db.RetailProducts.Where(p => ids.Contains(p.Id) && p.IsActive).ToDictionaryAsync(p => p.Id);
            var items = new List<RetailPricedItem>();
            foreach (var line in lines)
            {
                if (!products.TryGetValue(line.ProductId, out var product))
                    return (null, null, "A product on this bill is no longer on sale. Remove it and scan again.");
                if (line.Quantity <= 0 || line.Quantity > 9999m) return (null, null, $"Enter a quantity of {product.Name} between 0 and 9999.");
                if (!RetailRules.IsLoose(product.Unit) && line.Quantity != decimal.Truncate(line.Quantity))
                    return (null, null, $"{product.Name} is sold by the {product.Unit}, so its quantity must be a whole number.");
                if (decimal.Round(line.Quantity, 3) != line.Quantity) return (null, null, $"The quantity of {product.Name} can have at most 3 decimals.");
                items.Add(new RetailPricedItem(product, line.Quantity));
            }
            // P6-05a (Mahesh, 15 Dec 2026): today's prices from the owner's price rules.
            items = await RetailPriceRules.ApplyAsync(db, items);
            RetailDiscount? discount = null;
            if (req.DiscountId is { } discountId)
            {
                discount = await db.RetailDiscounts.FirstOrDefaultAsync(d => d.Id == discountId && d.IsActive);
                if (discount == null) return (null, null, "This discount is not available. Ask the owner.");
            }
            return (items, discount, null);
        }

        public static IEndpointRouteBuilder MapRetailSaleEndpoints(this IEndpointRouteBuilder app)
        {
            var sales = app.MapGroup("/api/retail/sales").WithTags("Retail").RequireCapability(Capabilities.Retail);

            // The bill as it would be paid now (prices, discount, round off, HSN summary), without saving anything.
            sales.MapPost("/quote", async (RetailSaleRequest req, AppDbContext db) =>
            {
                var (items, discount, problem) = await ReadAsync(db, req);
                if (problem != null) return Problem(problem);
                var sale = new RetailSale();
                RetailPricing.Fill(sale, items!, discount, await RetailOffers.ActiveAsync(db, items!));
                return Results.Ok(RetailPricing.ToDto(sale));
            }).RequireAuthorization(p => p.RequireRole(Sellers)).WithName("QuoteRetailSale").WithSummary("Price a grocery bill without saving it");

            sales.MapPost("", async (RetailSaleRequest req, AppDbContext db, System.Security.Claims.ClaimsPrincipal user) =>
            {
                var (items, discount, problem) = await ReadAsync(db, req);
                if (problem != null) return Problem(problem);

                RetailSale sale;
                if (req.HeldSaleId is { } heldId)
                {
                    var held = await db.RetailSales.Include(s => s.Lines).FirstOrDefaultAsync(s => s.Id == heldId);
                    if (held == null) return Results.NotFound(new { message = "This held bill was not found." });
                    if (held.Status != RetailSale.Held) return Results.Conflict(new { message = "This held bill is already paid." });
                    db.RetailSaleLines.RemoveRange(held.Lines);
                    sale = held;
                }
                else
                {
                    sale = new RetailSale();
                    db.RetailSales.Add(sale);
                }
                // RTL11a: the offers that are on now, also for a held bill paid later.
                RetailPricing.Fill(sale, items!, discount, await RetailOffers.ActiveAsync(db, items!));
                sale.UpdatedAt = DateTime.UtcNow;

                if (req.Hold == true)
                {
                    var others = db.RetailSales.Where(s => s.Status == RetailSale.Held && s.Id != sale.Id);
                    var heldCount = await others.CountAsync();
                    if (heldCount >= MaxHeld) return Problem($"At most {MaxHeld} bills can be held. Pay or remove one first.");
                    // GAP01a (Mahesh, 15 Dec 2026): two held bills never share a name. A typed name in use is refused;
                    // with no name typed, a bill held again keeps its own name and a new one takes the next free number.
                    var taken = await others.Where(s => s.HoldName != null).Select(s => s.HoldName!).ToListAsync();
                    bool InUse(string text) => taken.Any(t => string.Equals(t.Trim(), text, StringComparison.OrdinalIgnoreCase));
                    var name = req.HoldName?.Trim();
                    if (!string.IsNullOrEmpty(name))
                    {
                        if (name.Length > 40) name = name[..40].TrimEnd();
                        if (InUse(name)) return Problem($"Another held bill is already called {name}. Pick another name.");
                        sale.HoldName = name;
                    }
                    else if (string.IsNullOrEmpty(sale.HoldName) || InUse(sale.HoldName))
                    {
                        var next = heldCount + 1;
                        while (InUse($"Held bill {next}")) next++;
                        sale.HoldName = $"Held bill {next}";
                    }
                    sale.Status = RetailSale.Held;
                    sale.Cash = sale.Upi = sale.Change = 0m;
                    await db.SaveChangesAsync();
                    return Results.Ok(RetailPricing.ToDto(sale));
                }

                // P6-01a (Mahesh, 15 Dec 2026): the bill counts in the cashier's open shift; when the owner asks for shifts,
                // no shift means no payment (holding a bill needs none).
                var shift = await RetailShifts.OpenShiftAsync(db, user);
                if (shift == null && (await RetailSettingsStore.GetAsync(db)).ShiftsRequired)
                    return Problem("Open your shift before taking payment.");
                var cash = req.Cash ?? 0m;
                var upi = req.Upi ?? 0m;
                var khata = req.Khata ?? 0m;
                if (cash < 0 || upi < 0 || khata < 0) return Problem("Amounts cannot be below 0.");
                if (upi > sale.Total) return Problem("The UPI amount cannot be more than the bill.");
                // RTL08b: part of the bill can go on the khata of a customer the owner added, within their credit limit.
                RetailCustomer? customer = null;
                if (khata > 0)
                {
                    var (found, khataProblem) = await RetailKhataBook.CheckBillAsync(db, req.CustomerId, khata, sale.Total - upi);
                    if (khataProblem != null) return Problem(khataProblem);
                    customer = found;
                }
                if (cash + upi + khata < sale.Total) return Problem($"₹{sale.Total - cash - upi - khata:0.00} more is needed to pay this bill.");
                // FIX04 (Mahesh, 15 Dec 2026): a bill with a khata part gives no change. Cash can't be more than what is
                // left after UPI and khata, so the khata never holds money the customer took back in hand.
                if (khata > 0 && cash + upi + khata > sale.Total)
                    return Problem($"Part of this bill is on khata, so there is no change: take at most ₹{Math.Max(0m, sale.Total - upi - khata):0.00} in cash.");
                sale.Cash = RetailPricing.Money(cash);
                sale.Upi = RetailPricing.Money(upi);
                sale.Khata = customer == null ? 0m : khata;
                sale.RetailCustomerId = customer?.Id;
                sale.Change = sale.Cash + sale.Upi + sale.Khata - sale.Total;
                sale.Status = RetailSale.Paid;
                sale.PaidAt = DateTime.UtcNow;
                sale.RetailShiftId = shift?.Id;
                sale.PaidBy = RetailShifts.Who(user);
                sale.PaidByName = RetailShifts.NameOf(user);
                // RTL07a: the paid lines leave this outlet's stock, saved with the bill.
                RetailStock.AddSaleMoves(db, sale);
                if (customer != null) RetailKhataBook.AddBill(db, customer, sale);
                // GAP02a: numbers count per outlet and start again at 1 each financial year; the receipt shows INV/26-27/5.
                var (year, prefix) = await RetailBillNumbers.TodayAsync(db);
                var outletId = db.CurrentOutletId;
                sale.FinancialYear = year;
                for (var attempt = 0; ; attempt++)
                {
                    sale.Number = (await db.RetailSales.Where(s => s.Number != null && s.OutletId == outletId && s.FinancialYear == year)
                        .MaxAsync(s => (int?)s.Number) ?? 0) + 1;
                    sale.BillNo = RetailBillNumbers.Text(prefix, year, sale.Number.Value);
                    try
                    {
                        await db.SaveChangesAsync();
                        break;
                    }
                    catch (DbUpdateException) when (attempt < 2)
                    {
                        // Another counter took this number at the same moment: take the next one.
                    }
                }
                return Results.Ok(RetailPricing.ToDto(sale));
            }).RequireAuthorization(p => p.RequireRole(Sellers)).WithName("SaveRetailSale").WithSummary("Pay a grocery bill (cash and/or UPI) or hold it");

            sales.MapGet("/held", async (AppDbContext db) =>
            {
                var held = await db.RetailSales.AsNoTracking().Where(s => s.Status == RetailSale.Held)
                    .OrderBy(s => s.CreatedAt).ThenBy(s => s.Id)
                    .Select(s => new RetailHeldDto(s.Id, s.HoldName, s.Lines.Count, s.Total, s.CreatedAt)).ToListAsync();
                return Results.Ok(held);
            }).RequireAuthorization(p => p.RequireRole(Sellers)).WithName("ListHeldRetailSales").WithSummary("Grocery bills that are held, oldest first");

            sales.MapGet("/{id:int}", async (int id, AppDbContext db) =>
            {
                var sale = await db.RetailSales.AsNoTracking().Include(s => s.Lines).FirstOrDefaultAsync(s => s.Id == id);
                return sale == null ? Results.NotFound() : Results.Ok(RetailPricing.ToDto(sale));
            }).RequireAuthorization(p => p.RequireRole(Sellers)).WithName("GetRetailSale").WithSummary("One grocery bill, as paid or held");

            // Only a held bill can be removed; a paid bill stays (goods come back through RetailReturns, RTL08a).
            // P6-02a (Mahesh, 15 Dec 2026): the removal is written down (RetailVoids); when the owner asks for it, a cashier
            // sends a manager PIN in the X-Manager-Pin header.
            sales.MapDelete("/{id:int}", async (int id, AppDbContext db, HttpRequest request, Microsoft.AspNetCore.Identity.UserManager<POSSystem.Models.AppUser> users,
                Microsoft.Extensions.Caching.Memory.IMemoryCache cache, System.Security.Claims.ClaimsPrincipal user) =>
            {
                var sale = await db.RetailSales.Include(s => s.Lines).FirstOrDefaultAsync(s => s.Id == id);
                if (sale == null) return Results.NotFound();
                if (sale.Status != RetailSale.Held) return Results.Conflict(new { message = "A paid bill cannot be removed." });
                var (approvedBy, refused) = await RetailVoids.AllowAsync(db, users, cache, user, request.Headers[RetailApprovals.PinHeader].ToString());
                if (refused != null) return refused;
                await RetailVoids.RecordAsync(db, user, RetailVoid.HeldBill, sale.HoldName, 0m, sale.Total, sale.Lines.Count, null, approvedBy, saleId: sale.Id);
                db.RetailSales.Remove(sale);
                await db.SaveChangesAsync();
                return Results.NoContent();
            }).RequireAuthorization(p => p.RequireRole(Sellers)).WithName("RemoveHeldRetailSale").WithSummary("Remove a held grocery bill");

            var discounts = app.MapGroup("/api/retail/discounts").WithTags("Retail").RequireCapability(Capabilities.Retail);

            discounts.MapGet("", async (bool? all, AppDbContext db, System.Security.Claims.ClaimsPrincipal user) =>
            {
                var keeper = user.IsInRole("admin") || user.IsInRole("manager");
                var query = db.RetailDiscounts.AsNoTracking();
                if (!(all == true && keeper)) query = query.Where(d => d.IsActive);
                var rows = await query.OrderBy(d => d.Percent).ThenBy(d => d.Name).ToListAsync();
                return Results.Ok(rows.Select(ToDto).ToList());
            }).RequireAuthorization(p => p.RequireRole(Sellers)).WithName("ListRetailDiscounts").WithSummary("The discounts a cashier may give");

            discounts.MapPost("", async (RetailDiscountRequest req, AppDbContext db) =>
            {
                var discount = new RetailDiscount();
                var problem = Apply(discount, req);
                if (problem != null) return Problem(problem);
                db.RetailDiscounts.Add(discount);
                await db.SaveChangesAsync();
                return Results.Created($"/api/retail/discounts/{discount.Id}", ToDto(discount));
            }).RequireAuthorization(p => p.RequireRole(Keepers)).WithName("AddRetailDiscount").WithSummary("Add a discount cashiers may give");

            discounts.MapPut("/{id:int}", async (int id, RetailDiscountRequest req, AppDbContext db) =>
            {
                var discount = await db.RetailDiscounts.FirstOrDefaultAsync(d => d.Id == id);
                if (discount == null) return Results.NotFound();
                var problem = Apply(discount, req);
                if (problem != null) return Problem(problem);
                await db.SaveChangesAsync();
                return Results.Ok(ToDto(discount));
            }).RequireAuthorization(p => p.RequireRole(Keepers)).WithName("UpdateRetailDiscount").WithSummary("Change or switch off a discount");

            return app;
        }

        private static RetailDiscountDto ToDto(RetailDiscount d) => new(d.Id, d.Name, d.Percent, d.MaxAmount, d.IsActive);

        private static string? Apply(RetailDiscount discount, RetailDiscountRequest req)
        {
            var name = req.Name?.Trim() ?? string.Empty;
            if (name.Length == 0 || name.Length > 60) return "Enter a discount name of at most 60 characters.";
            if (req.Percent <= 0 || req.Percent > 90) return "The discount must be more than 0% and at most 90%.";
            if (req.MaxAmount is <= 0) return "The largest discount must be more than ₹0, or empty for no limit.";
            discount.Name = name;
            discount.Percent = decimal.Round(req.Percent, 2);
            discount.MaxAmount = req.MaxAmount is { } max ? RetailPricing.Money(max) : null;
            discount.IsActive = req.IsActive ?? true;
            discount.UpdatedAt = DateTime.UtcNow;
            return null;
        }
    }
}
