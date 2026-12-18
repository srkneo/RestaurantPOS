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
    public record LaunchOfferBusinessDto(int Id, string Name, DateOnly Until, bool Running);
    public record LaunchOfferStatusDto(int Places, int Taken, int Left, decimal Monthly, decimal Yearly, IReadOnlyList<LaunchOfferBusinessDto> Businesses);

    // LCH1a (Mahesh, 15 Dec 2026): the first 10 businesses that sign up by themselves get every feature at Rs 300 a month
    // for their first year; after that they pay the normal price of their tier. The year starts the day after the free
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

        // The price of the next payment of this plan: the tier's normal price, or the offer price while the offer runs.
        public static decimal PriceOf(IConfiguration config, Tenant tenant, string plan)
        {
            var regular = SubscriptionPricing.Price(config, SubscriptionPricing.TierOf(tenant), plan);
            var (from, to) = SubscriptionPayments.Period(tenant.PaidUntil, plan);
            if (!Covers(tenant, plan, from, to)) return regular;
            var offer = plan == "yearly" ? Yearly(config) : Monthly(config);
            return Math.Min(regular, offer);
        }

        public static Task<int> TakenAsync(AppDbContext db) => db.Tenants.CountAsync(t => t.LaunchOfferUntil != null);

        public static async Task<LaunchOfferDto> SummaryAsync(AppDbContext db, IConfiguration config)
        {
            var places = Places(config);
            var taken = await TakenAsync(db);
            return new LaunchOfferDto(places, taken, Math.Max(0, places - taken), Monthly(config), Yearly(config));
        }

        // Called by self-signup once the business and its trial are saved. Gives the offer while places are left.
        // Two signups at the same moment can both see a free place; the later one (higher id) then gives it back.
        public static async Task<bool> GrantAsync(AppDbContext db, IConfiguration config, Tenant tenant)
        {
            var places = Places(config);
            if (places <= 0 || tenant.PaidUntil is not { } trialEnd) return false;
            if (await TakenAsync(db) >= places) return false;
            tenant.LaunchOfferUntil = trialEnd.AddYears(1);
            await db.SaveChangesAsync();
            var before = await db.Tenants.CountAsync(t => t.LaunchOfferUntil != null && t.Id < tenant.Id);
            if (before < places) return true;
            tenant.LaunchOfferUntil = null;
            await db.SaveChangesAsync();
            return false;
        }

        public static async Task<LaunchOfferStatusDto> StatusAsync(AppDbContext db, IConfiguration config)
        {
            var summary = await SummaryAsync(db, config);
            var today = Subscription.Today();
            var rows = await db.Tenants.AsNoTracking().Where(t => t.LaunchOfferUntil != null).OrderBy(t => t.Id)
                .Select(t => new { t.Id, t.Name, Until = t.LaunchOfferUntil!.Value }).ToListAsync();
            return new LaunchOfferStatusDto(summary.Places, summary.Taken, summary.Left, summary.Monthly, summary.Yearly,
                rows.Select(r => new LaunchOfferBusinessDto(r.Id, r.Name, r.Until, today <= r.Until)).ToList());
        }
    }
}
