using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Loyalty;
using POSSystem.Models;
using POSSystem.Platform;

namespace POSSystem.Billing
{
    // CPN1a2: the owner-set discount on a bill, from a coupon code or from the guest's customer group.
    public record OfferDiscount(decimal Amount, int? CouponId, string? CouponCode, string? GroupName, decimal? GroupPercent);

    public record CouponCheckDto(string Code, decimal Discount);

    public static class OfferDiscounts
    {
        public const string OneDiscountMessage = "Give one discount on a bill: your own discount, a coupon or the guest's group discount.";

        private static string Day(DateOnly day) => day.ToString("d MMM yyyy", CultureInfo.InvariantCulture);
        private static string Money(decimal amount) => amount.ToString("0.##", CultureInfo.InvariantCulture);

        // A bill has one discount: the cashier's own (percent, rupees or on one category), a coupon, or the guest's group.
        // Returns null when neither a coupon nor the group discount is asked for. discountBase is what is left after
        // buy one get one; businessDay is the outlet's business day (a coupon's first and last day are business days).
        public static async Task<OfferDiscount?> For(AppDbContext db, CreateBillRequest request, KitchenOrder order, decimal discountBase,
            DateOnly businessDay, Func<string, Task<bool>> hasCapability)
        {
            var code = OfferService.NormalizeCode(request.CouponCode);
            var useCoupon = code.Length > 0;
            var useGroup = request.UseGroupDiscount;
            var own = (request.DiscountPercent ?? 0m) != 0m || (request.DiscountAmount ?? 0m) != 0m || request.DiscountCategoryId != null;
            if ((useCoupon ? 1 : 0) + (useGroup ? 1 : 0) + (own ? 1 : 0) > 1) throw new ArgumentException(OneDiscountMessage);
            if (!useCoupon && !useGroup) return null;
            if (!await hasCapability(Capabilities.Offers)) throw new ArgumentException(CapabilityFilter.Message(Capabilities.Offers));
            if (discountBase <= 0) throw new ArgumentException(NothingLeftMessage);

            OfferDiscount offer;
            if (useCoupon)
            {
                offer = await CouponDiscount(db, code, discountBase, businessDay);
            }
            else
            {
                if (!await hasCapability(Capabilities.Loyalty)) throw new ArgumentException(CapabilityFilter.Message(Capabilities.Loyalty));
                var phone = LoyaltyRules.NormalizePhone(order.CustomerPhone)
                    ?? throw new ArgumentException("Add the guest's mobile number to the order to give their group discount.");
                var groupId = await db.Customers.Where(c => c.Phone == phone).Select(c => c.GroupId).FirstOrDefaultAsync();
                var group = groupId == null ? null : await db.CustomerGroups.AsNoTracking().FirstOrDefaultAsync(g => g.Id == groupId);
                if (group == null) throw new ArgumentException("This guest is not in a customer group.");
                if (group.DiscountPercent <= 0) throw new ArgumentException($"The group {group.Name} has no discount.");
                offer = new OfferDiscount(BillCalculator.Paise(discountBase * group.DiscountPercent / 100m), null, null, group.Name, group.DiscountPercent);
            }
            if (offer.Amount >= discountBase) throw new ArgumentException(NotFreeMessage);
            return offer;
        }

        private const string NothingLeftMessage = "Nothing is left on this bill to give a discount on.";
        private const string NotFreeMessage = "A coupon or group discount cannot make the whole bill free.";

        // All the coupon rules in one place, used when a bill is made and by the Apply button's check.
        public static async Task<OfferDiscount> CouponDiscount(AppDbContext db, string code, decimal discountBase, DateOnly businessDay)
        {
            if (discountBase <= 0) throw new ArgumentException(NothingLeftMessage);
            var coupon = await db.Coupons.AsNoTracking().FirstOrDefaultAsync(c => c.Code == code)
                ?? throw new ArgumentException($"Coupon {code} is not valid.");
            if (!coupon.Active) throw new ArgumentException($"Coupon {code} is turned off.");
            if (coupon.ValidFrom is { } from && businessDay < from) throw new ArgumentException($"Coupon {code} starts on {Day(from)}.");
            if (coupon.ValidTo is { } to && businessDay > to) throw new ArgumentException($"Coupon {code} ended on {Day(to)}.");
            if (coupon.MaxUses is { } max && coupon.UsedCount >= max) throw new ArgumentException($"Coupon {code} has no uses left.");
            if (coupon.MinBill is { } min && discountBase < min)
                throw new ArgumentException($"Coupon {code} needs a bill of at least {Money(min)} rupees.");
            var amount = coupon.Kind == CouponKind.Percent ? BillCalculator.Paise(discountBase * coupon.Value / 100m) : coupon.Value;
            if (coupon.MaxDiscount is { } cap && amount > cap) amount = cap;
            amount = Math.Min(amount, discountBase);
            if (amount >= discountBase) throw new ArgumentException(NotFreeMessage);
            return new OfferDiscount(amount, coupon.Id, coupon.Code, null, null);
        }

        // The Apply button in the bill window: checks a code against the order's dishes before the bill is made. It looks at the
        // dishes' total; the bill itself checks again after buy one get one, so the final figure can be a little lower.
        public static async Task<CouponCheckDto> Check(AppDbContext db, string? rawCode, int? orderId)
        {
            var code = OfferService.NormalizeCode(rawCode);
            if (code.Length == 0) throw new ArgumentException("Enter a coupon code.");
            var order = orderId is { } id ? await db.KitchenOrders.AsNoTracking().Include(o => o.Items).FirstOrDefaultAsync(o => o.Id == id) : null;
            if (order == null) throw new KeyNotFoundException("Order not found.");
            var dishes = order.Items.Sum(i => BillCalculator.Paise(i.Quantity * Complimentary.PriceOf(i)));
            var outlet = await db.Outlets.AsNoTracking().FirstAsync(o => o.Id == db.CurrentOutletId && o.TenantId == db.CurrentTenantId);
            var offer = await CouponDiscount(db, code, dishes, BusinessClock.BusinessDate(DateTime.UtcNow, outlet.TimeZone, outlet.BusinessDayStartHour));
            return new CouponCheckDto(offer.CouponCode!, offer.Amount);
        }

        // Called when a bill with a coupon becomes paid. On PostgreSQL one UPDATE takes a use only while some are left, so two
        // tills paying with the last use at the same moment give one success. The caller saves the payment in the same transaction.
        public static async Task TakeUse(AppDbContext db, Bill bill)
        {
            if (bill.CouponId is not { } id || bill.CouponUseCounted) return;
            bool taken;
            if (db.Database.IsRelational())
            {
                taken = await db.Coupons.Where(c => c.Id == id && (c.MaxUses == null || c.UsedCount < c.MaxUses))
                    .ExecuteUpdateAsync(s => s.SetProperty(c => c.UsedCount, c => c.UsedCount + 1)) == 1;
            }
            else
            {
                var coupon = await db.Coupons.FirstOrDefaultAsync(c => c.Id == id);
                taken = coupon != null && (coupon.MaxUses == null || coupon.UsedCount < coupon.MaxUses);
                if (taken) coupon!.UsedCount++;
            }
            if (!taken) throw new ArgumentException($"Coupon {bill.CouponCode} has no uses left. Void this bill and make it again without the coupon.");
            bill.CouponUseCounted = true;
        }

        // Called when a bill is voided: a counted coupon use is given back.
        public static async Task GiveBackUse(AppDbContext db, Bill bill)
        {
            if (bill.CouponId is not { } id || !bill.CouponUseCounted) return;
            if (db.Database.IsRelational())
            {
                await db.Coupons.Where(c => c.Id == id && c.UsedCount > 0)
                    .ExecuteUpdateAsync(s => s.SetProperty(c => c.UsedCount, c => c.UsedCount - 1));
            }
            else if (await db.Coupons.FirstOrDefaultAsync(c => c.Id == id) is { UsedCount: > 0 } coupon)
            {
                coupon.UsedCount--;
            }
            bill.CouponUseCounted = false;
        }
    }
}
