using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using System.Linq;
using System.Security.Claims;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Platform
{
    // One payment a restaurant made to the POS owner (UPI or bank transfer, recorded by hand on /platform).
    public class TenantPayment
    {
        public int Id { get; set; }
        public int TenantId { get; set; }
        [MaxLength(10)] public string Plan { get; set; } = "monthly";
        [Precision(12, 2)] public decimal Amount { get; set; }
        [MaxLength(60)] public string? Reference { get; set; }
        public DateOnly PeriodFrom { get; set; }
        public DateOnly PeriodTo { get; set; }
        public DateTime RecordedAt { get; set; } = DateTime.UtcNow;
        [MaxLength(256)] public string? RecordedBy { get; set; }

        // SUB1: a business can say it paid by UPI ("claimed"); the platform owner confirms or rejects it.
        // Payments recorded by hand are "confirmed". PreviousPaidUntil puts the date back when a claim is rejected.
        [MaxLength(10)] public string Status { get; set; } = "confirmed";
        public DateTime? ClaimedAt { get; set; }
        public DateTime? DecidedAt { get; set; }
        public DateOnly? PreviousPaidUntil { get; set; }
    }

    public record SubscriptionDto(string? Plan, DateOnly? PaidUntil, string State, int? DaysLeft, int GraceDays, decimal Monthly, decimal Yearly, string Tier, DateOnly? StopsOn,
        bool UpiReady, string? UpiName, PendingClaimDto? PendingClaim, DateOnly? LaunchOfferUntil = null, decimal? RegularMonthly = null, decimal? RegularYearly = null, bool LaunchOfferKept = false, string? OutletType = null,
        decimal? Quarterly = null, bool OwnPrice = false);
    public record PlanTierDto(string Key, decimal Monthly, decimal Yearly);
    // Monthly and Yearly are the full tier, kept for screens that still show one price (platform payment dialog until SUB1c).
    public record PlansDto(int TrialDays, bool SignupOpen, IReadOnlyList<PlanTierDto> Tiers, decimal Monthly, decimal Yearly, LaunchOfferDto? Launch = null,
        IReadOnlyList<SignupTypeDto>? Types = null, decimal ShopPcSetup = 0m);
    // SIGN2a (Mahesh, 19 Dec 2026): a type of business a new shop can choose, with the price its tier pays.
    public record SignupTypeDto(string Key, string Name, string Description, string Tier, decimal Monthly, decimal Yearly);
    public record ChangeTypeRequest(string? OutletType);
    public record SignupRequest(string? RestaurantName, string? OutletName, string? OwnerName, string? OwnerEmail, string? OwnerPhone, string? OwnerPassword, string? Website, string? OutletType = null);
    public record RecordPaymentRequest(string? Plan, decimal? Amount, string? Reference);
    public record SetSubscriptionRequest(string? Plan, DateOnly? PaidUntil, int? GraceDays, bool? AutoSuspend, string? PriceTier,
        decimal? PriceMonthly = null, decimal? PriceQuarterly = null, decimal? PriceYearly = null);
    public record TenantPaymentDto(int Id, string Plan, decimal Amount, string? Reference, DateOnly PeriodFrom, DateOnly PeriodTo, DateTime RecordedAt, string? RecordedBy,
        string Status, DateTime? ClaimedAt, DateTime? DecidedAt);

    // Cloud subscriptions: 30-day free trial at signup, then monthly or yearly, paid by UPI or bank transfer.
    // States: none (no subscription needed), trial, active, overdue (up to the grace days after the paid-up date:
    // warning only) and suspended (new orders, bills and payments stop; all data stays viewable).
    // SUB1: grace days per business (Tenant.GraceDays, else SupportSetting.DefaultGraceDays, else 10);
    // Tenant.AutoSuspend false = never stops by itself (stays overdue).
    public static class Subscription
    {
        public const int TrialDays = 30;
        public const int DefaultGraceDays = 10;
        public const int MaxGraceDays = 60;
        public static readonly string[] Plans = { "trial", "monthly", SubscriptionPricing.Quarterly, "yearly" };

        private static readonly TimeZoneInfo India = ResolveIndia();
        private static TimeZoneInfo ResolveIndia()
        {
            try { return TimeZoneInfo.FindSystemTimeZoneById("Asia/Kolkata"); }
            catch (TimeZoneNotFoundException) { return TimeZoneInfo.FindSystemTimeZoneById("India Standard Time"); }
        }

        public static DateOnly Today() => DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, India));

        public static int GraceOf(Tenant t, int defaultGraceDays) => t.GraceDays ?? defaultGraceDays;

        public static string StateOf(Tenant t, int defaultGraceDays)
        {
            if (t.PaidUntil is not { } until) return "none";
            var today = Today();
            if (today <= until) return t.Plan == "trial" ? "trial" : "active";
            if (!t.AutoSuspend) return "overdue";
            return today <= until.AddDays(GraceOf(t, defaultGraceDays)) ? "overdue" : "suspended";
        }

        // The day new orders stop when nobody pays; null when there is no paid-up date or it never stops by itself.
        public static DateOnly? StopsOn(Tenant t, int defaultGraceDays) =>
            t.AutoSuspend && t.PaidUntil is { } until ? until.AddDays(GraceOf(t, defaultGraceDays) + 1) : null;

        // The platform's default grace days (one settings row, Id 1, edited on /platform).
        public static async Task<int> DefaultGraceAsync(AppDbContext db)
        {
            var row = await db.SupportSettings.AsNoTracking().FirstOrDefaultAsync(x => x.Id == 1);
            return row?.DefaultGraceDays ?? DefaultGraceDays;
        }
    }

    // Two price tiers. The server always decides the amount from the tier and the plan.
    public static class SubscriptionPricing
    {
        public const string Full = "full";
        public const string Shop = "shop";
        public const string Quarterly = "quarterly"; // 3 months, OWNPRICE1
        public const decimal MaxOwnPrice = 1_000_000m;
        public static readonly string[] Tiers = { Full, Shop };

        // Outlet types that pay the full price; every other type (bakery, takeaway counter, dairy, sweets, juice, tea,
        // ice cream, pan, fruit and veg, food truck and any type added later) pays the shop price.
        // RTL06 (Mahesh, 15 Dec 2026): a grocery store or supermarket pays the full price, Rs 500 a month or Rs 5,000 a year.
        public static readonly string[] FullTypes = { OutletTypes.Restaurant, OutletTypes.Cafe, OutletTypes.CloudKitchen, OutletTypes.Grocery, OutletTypes.Custom };

        // The price agreed with this business for this plan; null = it pays the normal price.
        public static decimal? OwnPrice(Tenant t, string plan) => plan switch
        {
            "monthly" => t.PriceMonthly,
            Quarterly => t.PriceQuarterly,
            "yearly" => t.PriceYearly,
            _ => null
        };

        public static bool HasOwnPrice(Tenant t) => t.PriceMonthly != null || t.PriceQuarterly != null || t.PriceYearly != null;

        // Whole rupees, because the pages and the UPI payment show no paise. Free use is an empty paid-up date, not a price of 0.
        public static bool IsOwnPrice(decimal? price) => price is null || (price >= 1 && price <= MaxOwnPrice && price == decimal.Truncate(price.Value));

        public static string TierOf(Tenant t)
        {
            if (t.PriceTier == Full || t.PriceTier == Shop) return t.PriceTier!;
            return TierOfType(t.OutletType);
        }

        public static string TierOfType(string? type) => type == null || Array.IndexOf(FullTypes, type) >= 0 ? Full : Shop;

        public static decimal Price(IConfiguration config, string tier, string plan)
        {
            var shop = tier == Shop;
            var yearly = plan == "yearly";
            var key = $"Pricing:{(shop ? "Shop" : "Full")}:{(yearly ? "Yearly" : "Monthly")}";
            // PRICE1 (Mahesh, 12 Dec 2026): shops Rs 300 / Rs 3,000, full restaurant Rs 500 / Rs 5,000.
            var fallback = shop ? (yearly ? 3000m : 300m) : (yearly ? 5000m : 500m);
            return decimal.TryParse(config[key], System.Globalization.NumberStyles.Number, System.Globalization.CultureInfo.InvariantCulture, out var v) && v >= 0 ? v : fallback;
        }

        // PRICE2 (owner, 24 Dec 2026): the shop PC version is sold by the year at the yearly price of the tier, plus the setup at the
        // shop once. Server setting Pricing:ShopPc:Setup.
        public static decimal ShopPcSetup(IConfiguration config) =>
            decimal.TryParse(config["Pricing:ShopPc:Setup"], System.Globalization.NumberStyles.Number, System.Globalization.CultureInfo.InvariantCulture, out var v) && v >= 0 ? v : 1500m;

        // SIGN2a: every type of business (custom is not one) with its tier's price, for the signup page and the owner's change.
        public static IReadOnlyList<SignupTypeDto> Types(IConfiguration config) =>
            OutletTypes.All.Select(t =>
            {
                var tier = TierOfType(t.Key);
                return new SignupTypeDto(t.Key, t.Name, t.Description, tier, Price(config, tier, "monthly"), Price(config, tier, "yearly"));
            }).ToList();

        public static IReadOnlyList<PlanTierDto> All(IConfiguration config) =>
            Tiers.Select(t => new PlanTierDto(t, Price(config, t, "monthly"), Price(config, t, "yearly"))).ToList();
    }

    // Is a restaurant's subscription suspended? Cached for a minute, cleared when the platform owner changes it.
    public class SubscriptionGate
    {
        private readonly IMemoryCache _cache;

        public SubscriptionGate(IMemoryCache cache)
        {
            _cache = cache;
        }

        private static string Key(int tenantId) => $"tenant-suspended:{tenantId}";

        public async Task<bool> IsSuspendedAsync(AppDbContext db, int tenantId)
        {
            if (tenantId <= 0) return false;
            return await _cache.GetOrCreateAsync(Key(tenantId), async entry =>
            {
                entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(1);
                var tenant = await db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == tenantId);
                return tenant != null && Subscription.StateOf(tenant, await Subscription.DefaultGraceAsync(db)) == "suspended";
            });
        }

        public void Forget(int tenantId) => _cache.Remove(Key(tenantId));
    }

    public static class SubscriptionEndpoints
    {
        private static readonly Regex Mobile = new(@"^(\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}$", RegexOptions.Compiled);
        // SIGN1a (Mahesh, 19 Dec 2026): one free trial per mobile number, so a business cannot open trial after trial with
        // made-up emails. Numbers are compared by their last 10 digits, so spaces and +91 do not matter.
        public const string MobileTakenMessage = "This mobile number already has a business. Sign in, or call support to add another business.";

        public const string ChooseTypeMessage = "Choose your type of business.";
        public const string OpenOrdersMessage = "Close or cancel your open orders first, then change the type of business.";

        public static bool IsMobile(string? phone) => Mobile.IsMatch((phone ?? string.Empty).Trim());

        public static string MobileDigits(string? phone)
        {
            var digits = new string((phone ?? string.Empty).Where(char.IsDigit).ToArray());
            return digits.Length > 10 ? digits[^10..] : digits;
        }

        public static WebApplication MapSubscriptionEndpoints(this WebApplication app)
        {
            // LCH1a: also the launch offer (places left); null when it is closed or every place is taken.
            app.MapGet("/api/signup/plans", async (IConfiguration config, AppDbContext db) =>
                {
                    var launch = await LaunchOffer.SummaryAsync(db, config);
                    return Results.Ok(new PlansDto(Subscription.TrialDays, SignupOpen(config),
                        SubscriptionPricing.All(config), SubscriptionPricing.Price(config, SubscriptionPricing.Full, "monthly"),
                        SubscriptionPricing.Price(config, SubscriptionPricing.Full, "yearly"), launch.Left > 0 ? launch : null, SubscriptionPricing.Types(config), SubscriptionPricing.ShopPcSetup(config)));
                })
                .AllowAnonymous().WithTags("Subscriptions").WithName("GetPlans").WithSummary("Trial length, prices and the launch offer shown on the signup page");

            // Self-signup: a new restaurant with its owner, 10 tables and a 30-day trial. Then the owner signs in.
            app.MapPost("/api/signup", async (SignupRequest req, IConfiguration config, AppDbContext db, UserManager<AppUser> users, IOtpSender telegram) =>
            {
                if (!SignupOpen(config)) return Results.NotFound();
                if (!string.IsNullOrEmpty(req.Website)) return Results.Ok(new { }); // filled only by bots
                var create = new CreateTenantRequest(req.RestaurantName, string.IsNullOrWhiteSpace(req.OutletName) ? "Main" : req.OutletName,
                    req.OwnerName, req.OwnerEmail, req.OwnerPassword, string.IsNullOrWhiteSpace(req.OutletType) ? null : req.OutletType.Trim());
                var errors = await PlatformEndpoints.ValidateAsync(create, users);
                if (errors.ContainsKey("outlettype")) errors["outlettype"] = new[] { ChooseTypeMessage };
                var phone = req.OwnerPhone?.Trim() ?? string.Empty;
                if (!Mobile.IsMatch(phone)) errors["ownerphone"] = new[] { "Enter a 10-digit mobile number." };
                else
                {
                    var digits = MobileDigits(phone);
                    var phones = await db.Tenants.AsNoTracking().Where(t => t.OwnerPhone != null).Select(t => t.OwnerPhone!).ToListAsync();
                    if (phones.Any(p => MobileDigits(p) == digits)) errors["ownerphone"] = new[] { MobileTakenMessage };
                }
                if (errors.Count > 0) return Results.ValidationProblem(errors);

                var (tenant, createErrors) = await PlatformEndpoints.CreateTenantAsync(create, db, users);
                if (tenant == null) return Results.ValidationProblem(createErrors!);
                tenant.Plan = "trial";
                tenant.PaidUntil = Subscription.Today().AddDays(Subscription.TrialDays);
                tenant.OwnerPhone = phone;
                await db.SaveChangesAsync();
                var offer = await LaunchOffer.GrantAsync(db, config, tenant);

                var text = $"New signup: {tenant.Name} ({OutletTypes.Find(tenant.OutletType)?.Name}) – {req.OwnerName?.Trim()}, {req.OwnerEmail?.Trim()}, {phone}. Trial until {tenant.PaidUntil:dd MMM yyyy}."
                    + (offer ? $" Launch offer until {tenant.LaunchOfferUntil:dd MMM yyyy}." : string.Empty);
                _ = Task.Run(() => telegram.SendAsync(text));
                return Results.Ok(new { trialUntil = tenant.PaidUntil, launchOfferUntil = tenant.LaunchOfferUntil });
            }).AllowAnonymous().RequireRateLimiting(RateLimits.Login).WithTags("Subscriptions").WithName("Signup")
              .WithSummary("Start a free trial: creates the restaurant and its owner");

            app.MapGet("/api/subscription", async (AppDbContext db, IConfiguration config) =>
            {
                var tenant = await db.Tenants.AsNoTracking().FirstOrDefaultAsync(t => t.Id == db.CurrentTenantId);
                if (tenant == null) return Results.NotFound();
                int? daysLeft = tenant.PaidUntil is { } until ? until.DayNumber - Subscription.Today().DayNumber : null;
                var grace = await Subscription.DefaultGraceAsync(db);
                var tier = SubscriptionPricing.TierOf(tenant);
                var settings = await db.SupportSettings.AsNoTracking().FirstOrDefaultAsync(x => x.Id == 1);
                var pending = await SubscriptionPayments.PendingAsync(db, tenant.Id);
                return Results.Ok(new SubscriptionDto(tenant.Plan, tenant.PaidUntil, Subscription.StateOf(tenant, grace), daysLeft,
                    Subscription.GraceOf(tenant, grace), LaunchOffer.PriceOf(config, tenant, "monthly"), LaunchOffer.PriceOf(config, tenant, "yearly"),
                    tier, Subscription.StopsOn(tenant, grace), !string.IsNullOrWhiteSpace(settings?.UpiId), settings?.UpiName, pending,
                    tenant.LaunchOfferUntil, SubscriptionPricing.Price(config, tier, "monthly"), SubscriptionPricing.Price(config, tier, "yearly"),
                    tenant.LaunchOfferUntil != null && await LaunchOffer.IsPayerAsync(db, tenant.Id), tenant.OutletType,
                    tenant.PriceQuarterly, SubscriptionPricing.HasOwnPrice(tenant)));
            }).RequireAuthorization(p => p.RequireRole("admin", "manager")).WithTags("Subscriptions")
              .WithName("GetSubscription").WithSummary("This restaurant's plan, paid-up date and state");

            // SIGN2a: the owner changes the type of business. The features and settings of the new type start at once; its price
            // applies from the next payment. The data of the business stays as it is.
            app.MapPost("/api/subscription/type", async (ChangeTypeRequest req, AppDbContext db, IConfiguration config, IOtpSender telegram) =>
            {
                if (string.Equals(config["Licence:Required"], "true", StringComparison.OrdinalIgnoreCase)) return Results.NotFound(); // shop PC: from its licence
                IResult Bad(string message) => Results.ValidationProblem(new Dictionary<string, string[]> { ["outlettype"] = new[] { message } });
                var type = OutletTypes.Find(req.OutletType?.Trim());
                if (type == null) return Bad(ChooseTypeMessage);
                var tenant = await db.Tenants.FirstOrDefaultAsync(t => t.Id == db.CurrentTenantId);
                if (tenant == null) return Results.NotFound();
                if (tenant.OutletType == type.Key) return Bad("Your business already has this type.");
                var change = new UpdateFeaturesRequest(type.Key, null);
                var errors = PlatformEndpoints.ValidateFeatures(change, tenant.Plan, config);
                if (errors.Count > 0) return Results.ValidationProblem(errors);
                if (await PlatformEndpoints.HasOpenOrdersAsync(db, tenant.Id))
                    return Results.Json(new { message = OpenOrdersMessage, code = "open-orders" }, statusCode: StatusCodes.Status409Conflict);

                var before = OutletTypes.Find(tenant.OutletType)?.Name ?? "Custom";
                var oldPrice = tenant.PriceMonthly ?? SubscriptionPricing.Price(config, SubscriptionPricing.TierOf(tenant), "monthly");
                foreach (var outlet in await db.Outlets.IgnoreQueryFilters().Where(o => o.TenantId == tenant.Id).ToListAsync())
                    outlet.Settings = OutletTypes.ApplyPreset(type.Key, outlet.GetSettings()).ToJson();
                await PlatformEndpoints.UpdateFeaturesAsync(tenant, change, db);

                var tier = SubscriptionPricing.TierOf(tenant);
                var monthly = tenant.PriceMonthly ?? SubscriptionPricing.Price(config, tier, "monthly");
                var text = $"{tenant.Name} (#{tenant.Id}) changed its type of business from {before} to {type.Name}. Price from the next payment: Rs {monthly:0} a month (was Rs {oldPrice:0}).";
                _ = Task.Run(() => telegram.SendAsync(text));
                return Results.Ok(new { outletType = tenant.OutletType, tier, monthly, yearly = tenant.PriceYearly ?? SubscriptionPricing.Price(config, tier, "yearly") });
            }).RequireAuthorization(p => p.RequireRole("admin")).WithTags("Subscriptions")
              .WithName("ChangeBusinessType").WithSummary("The owner changes the type of business: features now, price from the next payment");

            var platform = app.MapGroup("/api/platform/tenants/{id:int}").RequireAuthorization(p => p.RequireRole(AuthSetup.PlatformRole)).WithTags("Platform");

            platform.MapPost("/payments", async (int id, RecordPaymentRequest req, AppDbContext db, IConfiguration config, SubscriptionGate gate, ClaimsPrincipal user) =>
            {
                var tenant = await db.Tenants.FirstOrDefaultAsync(t => t.Id == id);
                if (tenant == null) return Results.NotFound();
                var plan = (req.Plan ?? string.Empty).Trim().ToLowerInvariant();
                var errors = new Dictionary<string, string[]>();
                if (plan is not ("monthly" or SubscriptionPricing.Quarterly or "yearly")) errors["plan"] = new[] { "Choose monthly, 3 months or yearly." };
                if (req.Amount is < 0 or > 1_000_000) errors["amount"] = new[] { "Enter an amount from 0 to 10,00,000." };
                var reference = req.Reference?.Trim();
                if (reference is { Length: > 60 }) errors["reference"] = new[] { "The reference can be at most 60 characters." };
                if (errors.Count > 0) return Results.ValidationProblem(errors);

                // The new period starts the day after the paid-up date, or today when that date has passed.
                var (from, to) = SubscriptionPayments.Period(tenant.PaidUntil, plan);
                db.TenantPayments.Add(new TenantPayment
                {
                    TenantId = id, Plan = plan, Amount = req.Amount ?? LaunchOffer.PriceOf(config, tenant, plan),
                    Reference = string.IsNullOrEmpty(reference) ? null : reference, PeriodFrom = from, PeriodTo = to,
                    RecordedBy = user.FindFirst(ClaimTypes.Email)?.Value ?? user.Identity?.Name
                });
                tenant.Plan = plan;
                tenant.PaidUntil = to;
                await db.SaveChangesAsync();
                await LaunchOffer.CloseIfFullAsync(db, config);
                gate.Forget(id);
                return Results.Ok(new { plan, paidUntil = to, state = Subscription.StateOf(tenant, await Subscription.DefaultGraceAsync(db)) });
            }).WithName("RecordTenantPayment").WithSummary("Record a payment for a month, 3 months or a year; extends the paid-up date");

            platform.MapGet("/payments", async (int id, AppDbContext db) =>
                Results.Ok(await db.TenantPayments.AsNoTracking().Where(p => p.TenantId == id).OrderByDescending(p => p.Id)
                    .Select(p => new TenantPaymentDto(p.Id, p.Plan, p.Amount, p.Reference, p.PeriodFrom, p.PeriodTo, p.RecordedAt, p.RecordedBy,
                        p.Status, p.ClaimedAt, p.DecidedAt)).ToListAsync()))
                .WithName("GetTenantPayments").WithSummary("Payments of one restaurant, newest first");

            // Corrections: extend a trial, give a restaurant free use (no date), or set the paid-up date by hand.
            // SUB1: also grace days (empty = platform default), never stop automatically, and the price tier (empty = from the outlet type).
            // The dialog always sends every field, so empty values reset them to the defaults.
            platform.MapPut("/subscription", async (int id, SetSubscriptionRequest req, AppDbContext db, SubscriptionGate gate) =>
            {
                var tenant = await db.Tenants.FirstOrDefaultAsync(t => t.Id == id);
                if (tenant == null) return Results.NotFound();
                var plan = req.Plan?.Trim().ToLowerInvariant();
                var tier = string.IsNullOrWhiteSpace(req.PriceTier) ? null : req.PriceTier.Trim().ToLowerInvariant();
                var errors = new Dictionary<string, string[]>();
                if (plan != null && Array.IndexOf(Subscription.Plans, plan) < 0) errors["plan"] = new[] { "Choose trial, monthly, 3 months or yearly." };
                if (req.GraceDays is < 0 or > Subscription.MaxGraceDays) errors["graceDays"] = new[] { "Grace days must be from 0 to 60." };
                if (tier != null && Array.IndexOf(SubscriptionPricing.Tiers, tier) < 0) errors["priceTier"] = new[] { "Choose full, shop or leave it empty." };
                foreach (var (field, price) in new[] { ("priceMonthly", req.PriceMonthly), ("priceQuarterly", req.PriceQuarterly), ("priceYearly", req.PriceYearly) })
                    if (!SubscriptionPricing.IsOwnPrice(price)) errors[field] = new[] { "Enter whole rupees from 1 to 10,00,000, or leave it empty for the normal price." };
                if (errors.Count > 0) return Results.ValidationProblem(errors);
                // TRIALEXT1 (owner, 26 Dec 2026): a longer free trial moves the year of the launch offer with it, so the shop loses no month of it.
                if (tenant.LaunchOfferUntil != null && tenant.Plan == "trial" && (plan ?? tenant.Plan) == "trial" && req.PaidUntil is { } trialEnd && trialEnd != tenant.PaidUntil)
                    tenant.LaunchOfferUntil = trialEnd.AddYears(1);
                tenant.Plan = req.PaidUntil == null ? null : plan ?? tenant.Plan ?? "monthly";
                tenant.PaidUntil = req.PaidUntil;
                tenant.GraceDays = req.GraceDays;
                tenant.AutoSuspend = req.AutoSuspend ?? true;
                tenant.PriceTier = tier;
                (tenant.PriceMonthly, tenant.PriceQuarterly, tenant.PriceYearly) = (req.PriceMonthly, req.PriceQuarterly, req.PriceYearly);
                await db.SaveChangesAsync();
                gate.Forget(id);
                var grace = await Subscription.DefaultGraceAsync(db);
                return Results.Ok(new
                {
                    plan = tenant.Plan, paidUntil = tenant.PaidUntil, state = Subscription.StateOf(tenant, grace),
                    graceDays = tenant.GraceDays, autoSuspend = tenant.AutoSuspend, priceTier = tenant.PriceTier,
                    priceMonthly = tenant.PriceMonthly, priceQuarterly = tenant.PriceQuarterly, priceYearly = tenant.PriceYearly,
                    tier = SubscriptionPricing.TierOf(tenant), stopsOn = Subscription.StopsOn(tenant, grace)
                });
            }).WithName("SetTenantSubscription").WithSummary("Set the plan, paid-up date, grace days, automatic stop, price tier and own prices by hand (empty date = free use)");

            // LCH1a: places taken and the businesses that have the launch offer, for the line on /platform.
            app.MapGet("/api/platform/launch-offer", async (AppDbContext db, IConfiguration config) => Results.Ok(await LaunchOffer.StatusAsync(db, config)))
                .RequireAuthorization(p => p.RequireRole(AuthSetup.PlatformRole)).WithTags("Platform")
                .WithName("GetLaunchOffer").WithSummary("Launch offer places taken and the businesses that have it");

            app.MapSubscriptionPaymentEndpoints();
            return app;
        }

        // Cloud only: a shop PC (licence required) never offers signup; Signup__Enabled=false closes it on the cloud.
        private static bool SignupOpen(IConfiguration config) =>
            !string.Equals(config["Signup:Enabled"], "false", StringComparison.OrdinalIgnoreCase)
            && !string.Equals(config["Licence:Required"], "true", StringComparison.OrdinalIgnoreCase);
    }
}
