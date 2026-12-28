using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Platform
{
    public record LaunchOfferDto(int Places, int Taken, int Left, decimal Monthly, decimal Yearly);
    public record LaunchOfferBusinessDto(int Id, string Name, DateOnly Until, bool Running, bool Paid);
    public record LaunchOfferStatusDto(int Places, int Taken, int Left, decimal Monthly, decimal Yearly, IReadOnlyList<LaunchOfferBusinessDto> Businesses);

    // LCH1a (Mahesh, 15 Dec 2026): the first 10 businesses that sign up by themselves and start paying (SIGN1b) get every
    // feature at Rs 300 a month for their first year; after that they pay the normal price of their tier. The year starts the day after the free
    // trial ends, so the offer covers 12 paid months. A monthly payment gets the offer price when its period starts on or
    // before the offer's last day; a yearly payment only when the whole year is inside the offer (then 12 x Rs 300, never
    // more than the tier's yearly price). The offer never makes a price higher than the tier's normal price.
    // Settings: LaunchOffer__Places (default 10, 0 = closed) and Pricing__Launch__Monthly (default 300).
    public static class LaunchOffer
    {
        public const int DefaultPlaces = 10;
        public const int MaxPlaces = 1000;
        public const decimal DefaultMonthly = 300m;

        public static int Places(IConfiguration config) =>
            int.TryParse(config["LaunchOffer:Places"], NumberStyles.None, CultureInfo.InvariantCulture, out var n) && n <= MaxPlaces ? n : DefaultPlaces;

        public static decimal Monthly(IConfiguration config) =>
            decimal.TryParse(config["Pricing:Launch:Monthly"], NumberStyles.Number, CultureInfo.InvariantCulture, out var v) && v >= 0 ? v : DefaultMonthly;

        public static decimal Yearly(IConfiguration config) => Monthly(config) * 12;

        // Does the offer price apply to a payment period of this plan?
        public static bool Covers(Tenant tenant, string plan, DateOnly from, DateOnly to) =>
            tenant.LaunchOfferUntil is { } until && (plan == "yearly" ? to <= until : from <= until);

        // The price of the next payment of this plan: the price agreed with this business (OWNPRICE1), else the tier's normal price,
        // or the offer price while the offer runs. 3 months without an own price count as 3 single months.
        public static decimal PriceOf(IConfiguration config, Tenant tenant, string plan)
        {
            if (SubscriptionPricing.OwnPrice(tenant, plan) is { } own) return own;
            if (plan == SubscriptionPricing.Quarterly) return PriceOf(config, tenant, "monthly") * 3;
            var regular = SubscriptionPricing.Price(config, SubscriptionPricing.TierOf(tenant), plan);
            var (from, to) = SubscriptionPayments.Period(tenant.PaidUntil, plan);
            if (!Covers(tenant, plan, from, to)) return regular;
            var offer = plan == "yearly" ? Yearly(config) : Monthly(config);
            return Math.Min(regular, offer);
        }

        // SIGN1b (Mahesh, 19 Dec 2026): a place is taken by a business that has the offer and has made a payment that was not
        // rejected. A signup that never pays takes no place, so made-up signups cannot use the offer up.
        private static IQueryable<int> Payers(AppDbContext db) =>
            db.TenantPayments.Where(p => p.Status != SubscriptionPayments.Rejected).Select(p => p.TenantId);

        public static Task<int> TakenAsync(AppDbContext db)
        {
            var payers = Payers(db);
            return db.Tenants.CountAsync(t => t.LaunchOfferUntil != null && payers.Contains(t.Id));
        }

        // Does this business keep its place? True once it has a payment that was not rejected.
        public static Task<bool> IsPayerAsync(AppDbContext db, int tenantId) =>
            db.TenantPayments.AnyAsync(p => p.TenantId == tenantId && p.Status != SubscriptionPayments.Rejected);

        public static async Task<LaunchOfferDto> SummaryAsync(AppDbContext db, IConfiguration config)
        {
            var places = Places(config);
            var taken = await TakenAsync(db);
            return new LaunchOfferDto(places, taken, Math.Max(0, places - taken), Monthly(config), Yearly(config));
        }

        // Called by self-signup once the business and its trial are saved. Every signup gets the offer while places are left.
        public static async Task<bool> GrantAsync(AppDbContext db, IConfiguration config, Tenant tenant)
        {
            var places = Places(config);
            if (places <= 0 || tenant.PaidUntil is not { } trialEnd) return false;
            if (await TakenAsync(db) >= places) return false;
            tenant.LaunchOfferUntil = trialEnd.AddYears(1);
            await db.SaveChangesAsync();
            return true;
        }

        // SIGN1b: called after a payment is saved. Once every place is taken, the businesses that have not paid yet lose the
        // offer and pay the normal price of their tier. Gives how many lost it. 0 places (closed by hand) changes nothing.
        public static async Task<int> CloseIfFullAsync(AppDbContext db, IConfiguration config)
        {
            var places = Places(config);
            if (places <= 0 || await TakenAsync(db) < places) return 0;
            var payers = Payers(db);
            var unpaid = await db.Tenants.Where(t => t.LaunchOfferUntil != null && !payers.Contains(t.Id)).ToListAsync();
            foreach (var t in unpaid) t.LaunchOfferUntil = null;
            if (unpaid.Count > 0) await db.SaveChangesAsync();
            return unpaid.Count;
        }

        public static async Task<LaunchOfferStatusDto> StatusAsync(AppDbContext db, IConfiguration config)
        {
            var summary = await SummaryAsync(db, config);
            var today = Subscription.Today();
            var rows = await db.Tenants.AsNoTracking().Where(t => t.LaunchOfferUntil != null).OrderBy(t => t.Id)
                .Select(t => new { t.Id, t.Name, Until = t.LaunchOfferUntil!.Value }).ToListAsync();
            var payers = (await Payers(db).Distinct().ToListAsync()).ToHashSet();
            return new LaunchOfferStatusDto(summary.Places, summary.Taken, summary.Left, summary.Monthly, summary.Yearly,
                rows.Select(r => new LaunchOfferBusinessDto(r.Id, r.Name, r.Until, today <= r.Until, payers.Contains(r.Id))).ToList());
        }
    }
}
