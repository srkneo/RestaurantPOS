using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Loyalty;
using POSSystem.Models;
using POSSystem.Platform;

namespace POSSystem.Billing
{
    public enum CouponKind { Percent, Amount }

    // CPN1a1: a coupon code the owner or a manager gives out (DIWALI10). Business level, shared by all outlets.
    // The code is kept in capitals, so "diwali10" and "DIWALI10" are the same coupon. UsedCount goes up when a bill
    // with the coupon is paid and down when that bill is voided (CPN1a2).
    public class Coupon : TenantEntity
    {
        public int Id { get; set; }
        [MaxLength(20)] public string Code { get; set; } = string.Empty;
        public CouponKind Kind { get; set; }
        public decimal Value { get; set; }            // percent (above 0, at most 100) or rupees off
        public decimal? MinBill { get; set; }         // smallest bill (before discount) the coupon works on
        public decimal? MaxDiscount { get; set; }     // largest rupees off for a percent coupon
        public DateOnly? ValidFrom { get; set; }      // first business day it works (empty: from now)
        public DateOnly? ValidTo { get; set; }        // last business day it works (empty: no end)
        public int? MaxUses { get; set; }             // empty: no limit
        public int UsedCount { get; set; }
        public bool Active { get; set; } = true;
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    }

    // CPN1a1: a customer group (Staff, Regulars) with a discount percent. Only loyalty guests, who agreed to be remembered,
    // can be in a group; a guest is in at most one group (Customer.GroupId).
    public class CustomerGroup : TenantEntity
    {
        public int Id { get; set; }
        [MaxLength(40)] public string Name { get; set; } = string.Empty;
        public decimal DiscountPercent { get; set; }
    }

    public record CouponRequest(string? Code, string? Kind, decimal Value, decimal? MinBill, decimal? MaxDiscount,
        DateOnly? ValidFrom, DateOnly? ValidTo, int? MaxUses, bool Active = true);
    public record CouponDto(int Id, string Code, string Kind, decimal Value, decimal? MinBill, decimal? MaxDiscount,
        DateOnly? ValidFrom, DateOnly? ValidTo, int? MaxUses, int UsedCount, bool Active);
    public record CustomerGroupRequest(string? Name, decimal DiscountPercent);
    public record CustomerGroupDto(int Id, string Name, decimal DiscountPercent, int Guests);
    public record SetCustomerGroupRequest(int? GroupId);
    public record GuestGroupDto(int GroupId, string Name, decimal DiscountPercent);

    public class OfferService
    {
        private readonly AppDbContext _db;

        public OfferService(AppDbContext db) => _db = db;

        public static string NormalizeCode(string? code) => (code ?? string.Empty).Trim().ToUpperInvariant();

        public static CouponDto ToDto(Coupon c) =>
            new(c.Id, c.Code, c.Kind.ToString(), c.Value, c.MinBill, c.MaxDiscount, c.ValidFrom, c.ValidTo, c.MaxUses, c.UsedCount, c.Active);

        public async Task<IReadOnlyList<CouponDto>> Coupons()
        {
            var list = await _db.Coupons.ToListAsync();
            return list.OrderByDescending(c => c.Active).ThenBy(c => c.Code, StringComparer.Ordinal).Select(ToDto).ToList();
        }

        public async Task<CouponDto> AddCoupon(CouponRequest request)
        {
            var coupon = new Coupon();
            await Fill(coupon, request);
            _db.Coupons.Add(coupon);
            await _db.SaveChangesAsync();
            return ToDto(coupon);
        }

        public async Task<CouponDto> UpdateCoupon(int id, CouponRequest request)
        {
            var coupon = await _db.Coupons.FirstOrDefaultAsync(c => c.Id == id) ?? throw new KeyNotFoundException("Coupon not found.");
            await Fill(coupon, request);
            await _db.SaveChangesAsync();
            return ToDto(coupon);
        }

        private async Task Fill(Coupon coupon, CouponRequest r)
        {
            if (r == null) throw new ArgumentException("Coupon details are missing.");
            var code = NormalizeCode(r.Code);
            if (!Regex.IsMatch(code, "^[A-Z0-9]{3,20}$")) throw new ArgumentException("The code must be 3 to 20 letters and digits, with no spaces.");
            if (await _db.Coupons.AnyAsync(c => c.Code == code && c.Id != coupon.Id)) throw new ArgumentException($"Coupon {code} already exists.");
            if (string.IsNullOrWhiteSpace(r.Kind) || int.TryParse(r.Kind, out _) || !Enum.TryParse<CouponKind>(r.Kind.Trim(), true, out var kind))
                throw new ArgumentException("Choose percent off or rupees off.");
            var value = BillCalculator.Paise(r.Value);
            if (kind == CouponKind.Percent && (value <= 0 || value > 100)) throw new ArgumentException("The percent must be above 0 and at most 100.");
            if (kind == CouponKind.Amount && (value <= 0 || value > 100000)) throw new ArgumentException("The rupees off must be above 0 and at most 100000.");
            if (r.MinBill.HasValue && (r.MinBill.Value < 0 || r.MinBill.Value > 1000000))
                throw new ArgumentException("The smallest bill must be between 0 and 1000000 rupees.");
            if (r.MaxDiscount.HasValue && kind == CouponKind.Amount) throw new ArgumentException("A largest discount is only for percent coupons.");
            if (r.MaxDiscount.HasValue && (r.MaxDiscount.Value <= 0 || r.MaxDiscount.Value > 100000))
                throw new ArgumentException("The largest discount must be above 0 and at most 100000 rupees.");
            if (r.ValidFrom.HasValue && r.ValidTo.HasValue && r.ValidTo.Value < r.ValidFrom.Value)
                throw new ArgumentException("The last day must be on or after the first day.");
            if (r.MaxUses.HasValue && (r.MaxUses.Value < 1 || r.MaxUses.Value > 1000000))
                throw new ArgumentException("Uses must be at least 1, or empty for no limit.");
            if (r.MaxUses.HasValue && r.MaxUses.Value < coupon.UsedCount)
                throw new ArgumentException($"This coupon was already used {coupon.UsedCount} times, so uses cannot be lower.");

            coupon.Code = code;
            coupon.Kind = kind;
            coupon.Value = value;
            coupon.MinBill = r.MinBill.HasValue ? BillCalculator.Paise(r.MinBill.Value) : null;
            coupon.MaxDiscount = r.MaxDiscount.HasValue ? BillCalculator.Paise(r.MaxDiscount.Value) : null;
            coupon.ValidFrom = r.ValidFrom;
            coupon.ValidTo = r.ValidTo;
            coupon.MaxUses = r.MaxUses;
            coupon.Active = r.Active;
        }

        public async Task<IReadOnlyList<CustomerGroupDto>> Groups()
        {
            var groups = await _db.CustomerGroups.ToListAsync();
            var members = await _db.Customers.Where(c => c.GroupId != null).Select(c => c.GroupId!.Value).ToListAsync();
            return groups.OrderBy(g => g.Name, StringComparer.OrdinalIgnoreCase)
                .Select(g => new CustomerGroupDto(g.Id, g.Name, g.DiscountPercent, members.Count(m => m == g.Id))).ToList();
        }

        public async Task<CustomerGroupDto> SaveGroup(int? id, CustomerGroupRequest request)
        {
            if (request == null) throw new ArgumentException("Group details are missing.");
            var group = id == null ? new CustomerGroup()
                : await _db.CustomerGroups.FirstOrDefaultAsync(g => g.Id == id) ?? throw new KeyNotFoundException("Customer group not found.");
            var name = request.Name?.Trim() ?? string.Empty;
            if (name.Length is 0 or > 40) throw new ArgumentException("Enter the group name (up to 40 characters).");
            var percent = BillCalculator.Paise(request.DiscountPercent);
            if (percent < 0 || percent > 50) throw new ArgumentException("The group discount must be between 0 and 50 percent.");
            var others = await _db.CustomerGroups.Where(g => g.Id != group.Id).Select(g => g.Name).ToListAsync();
            if (others.Any(n => string.Equals(n, name, StringComparison.OrdinalIgnoreCase))) throw new ArgumentException($"A group named {name} already exists.");
            group.Name = name;
            group.DiscountPercent = percent;
            if (id == null) _db.CustomerGroups.Add(group);
            await _db.SaveChangesAsync();
            var guests = await _db.Customers.CountAsync(c => c.GroupId == group.Id);
            return new CustomerGroupDto(group.Id, group.Name, group.DiscountPercent, guests);
        }

        // Deleting a group takes its guests out of it; the guests and their points stay.
        public async Task<bool> DeleteGroup(int id)
        {
            var group = await _db.CustomerGroups.FirstOrDefaultAsync(g => g.Id == id);
            if (group == null) return false;
            foreach (var guest in await _db.Customers.Where(c => c.GroupId == id).ToListAsync()) guest.GroupId = null;
            _db.CustomerGroups.Remove(group);
            await _db.SaveChangesAsync();
            return true;
        }

        // Puts a loyalty guest in a group, or takes them out of it (GroupId null).
        public async Task<int?> SetGuestGroup(int customerId, SetCustomerGroupRequest request)
        {
            var guest = await _db.Customers.FirstOrDefaultAsync(c => c.Id == customerId) ?? throw new KeyNotFoundException("Guest not found.");
            var groupId = request?.GroupId;
            if (groupId != null && !await _db.CustomerGroups.AnyAsync(g => g.Id == groupId))
                throw new ArgumentException("Choose a customer group of this business.");
            guest.GroupId = groupId;
            await _db.SaveChangesAsync();
            return guest.GroupId;
        }

        // The group of the loyalty guest with this mobile number (the bill window shows its discount), or null.
        public async Task<GuestGroupDto?> GuestGroup(string? phone)
        {
            var normalized = LoyaltyRules.NormalizePhone(phone);
            if (normalized == null) return null;
            var groupId = await _db.Customers.Where(c => c.Phone == normalized).Select(c => c.GroupId).FirstOrDefaultAsync();
            if (groupId == null) return null;
            var group = await _db.CustomerGroups.FirstOrDefaultAsync(g => g.Id == groupId);
            return group == null ? null : new GuestGroupDto(group.Id, group.Name, group.DiscountPercent);
        }
    }

    public static class OfferEndpoints
    {
        private static readonly string[] Managers = { "manager", "admin" };
        private static readonly string[] Till = { "cashier", "manager", "admin" };

        private static async Task<IResult> Run(Func<Task<IResult>> action)
        {
            try { return await action(); }
            catch (KeyNotFoundException e) { return Results.NotFound(new { message = e.Message }); }
            catch (ArgumentException e) { return Results.BadRequest(new { message = e.Message }); }
        }

        // CPN1a1: the whole /api/offers group needs Capabilities.Offers (403 with "Offers is not in your plan..." otherwise).
        public static WebApplication MapOfferEndpoints(this WebApplication app)
        {
            var offers = app.MapGroup("/api/offers").WithTags("Offers").RequireCapability(Capabilities.Offers);

            offers.MapGet("/coupons", async (OfferService s) => Results.Ok(await s.Coupons()))
                .RequireAuthorization(p => p.RequireRole(Managers))
                .WithName("GetCoupons").WithSummary("Coupon codes of the business, turned-on ones first");

            offers.MapPost("/coupons", (CouponRequest request, OfferService s) => Run(async () =>
            {
                var created = await s.AddCoupon(request);
                return Results.Created($"/api/offers/coupons/{created.Id}", created);
            }))
                .RequireAuthorization(p => p.RequireRole(Managers))
                .WithName("AddCoupon").WithSummary("Add a coupon code (percent or rupees off)");

            offers.MapPut("/coupons/{id:int}", (int id, CouponRequest request, OfferService s) => Run(async () => Results.Ok(await s.UpdateCoupon(id, request))))
                .RequireAuthorization(p => p.RequireRole(Managers))
                .WithName("UpdateCoupon").WithSummary("Change a coupon or turn it off");

            offers.MapGet("/groups", async (OfferService s) => Results.Ok(await s.Groups()))
                .RequireAuthorization(p => p.RequireRole(Managers))
                .WithName("GetCustomerGroups").WithSummary("Customer groups with their discount and number of guests");

            offers.MapPost("/groups", (CustomerGroupRequest request, OfferService s) => Run(async () =>
            {
                var created = await s.SaveGroup(null, request);
                return Results.Created($"/api/offers/groups/{created.Id}", created);
            }))
                .RequireAuthorization(p => p.RequireRole(Managers))
                .WithName("AddCustomerGroup").WithSummary("Add a customer group with a discount percent (0 to 50)");

            offers.MapPut("/groups/{id:int}", (int id, CustomerGroupRequest request, OfferService s) => Run(async () => Results.Ok(await s.SaveGroup(id, request))))
                .RequireAuthorization(p => p.RequireRole(Managers))
                .WithName("UpdateCustomerGroup").WithSummary("Change a customer group's name or discount");

            offers.MapDelete("/groups/{id:int}", async (int id, OfferService s) => await s.DeleteGroup(id) ? Results.NoContent() : Results.NotFound())
                .RequireAuthorization(p => p.RequireRole(Managers))
                .WithName("DeleteCustomerGroup").WithSummary("Delete a customer group (its guests stay, without a group)");

            offers.MapPut("/guests/{id:int}/group", (int id, SetCustomerGroupRequest request, OfferService s) => Run(async () =>
                Results.Ok(new { customerId = id, groupId = await s.SetGuestGroup(id, request) })))
                .RequireAuthorization(p => p.RequireRole(Managers))
                .WithName("SetGuestGroup").WithSummary("Put a loyalty guest in a customer group, or take them out (groupId null)");

            offers.MapGet("/guest-group", async (string? phone, OfferService s) =>
                await s.GuestGroup(phone) is { } group ? Results.Ok(group) : Results.NotFound())
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("GetGuestGroup").WithSummary("The customer group of the loyalty guest with this mobile number");

            // CPN1a2: the Apply button in the bill window checks a code before the bill is made.
            offers.MapGet("/coupon-check", (string? code, int? orderId, AppDbContext db) => Run(async () =>
                Results.Ok(await OfferDiscounts.Check(db, code, orderId))))
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("CheckCoupon").WithSummary("Check a coupon code against an order and give its discount in rupees");

            return app;
        }
    }
}
