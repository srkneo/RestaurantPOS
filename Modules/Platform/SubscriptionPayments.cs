using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Security.Claims;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using POSSystem.Billing;
using POSSystem.Data;
using POSSystem.Models;
using QRCoder;

namespace POSSystem.Platform
{
    public record PayLinkDto(string Link, decimal Amount, string Note);
    public record ClaimRequest(string? Plan);
    public record PendingClaimDto(string Plan, decimal Amount, DateTime ClaimedAt);
    public record PaymentSettingsDto(string? UpiId, string? UpiName, int DefaultGraceDays);

    // SUB1b: a business pays its subscription to the platform owner's UPI ID by QR (exact amount, note "AIO{id} {plan}")
    // and taps "I have paid". A personal UPI ID never tells our server about a payment, so the claim is trusted at once
    // (the date moves, Telegram to the platform owner) and the platform owner only rejects it when no money came.
    // Unanswered claims count as confirmed after 7 days. A payment gateway webhook can later call Extend the same way.
    public static class SubscriptionPayments
    {
        public const string Claimed = "claimed";
        public const string Confirmed = "confirmed";
        public const string Rejected = "rejected";
        public const int ClaimCheckDays = 7;
        public static readonly Regex UpiPattern = new(@"^[A-Za-z0-9._-]{2,}@[A-Za-z]{2,}$", RegexOptions.Compiled);

        public static string Note(int tenantId, string plan) => $"AIO{tenantId} {plan}";

        // Same rule as a payment recorded on /platform: the new period starts the day after the paid-up date, or today
        // when that date has passed, and runs one month, 3 months or one year.
        public static (DateOnly From, DateOnly To) Period(DateOnly? paidUntil, string plan)
        {
            var today = Subscription.Today();
            var from = paidUntil is { } until && until >= today ? until.AddDays(1) : today;
            var to = from.AddMonths(plan == "yearly" ? 12 : plan == SubscriptionPricing.Quarterly ? 3 : 1).AddDays(-1);
            return (from, to);
        }

        // Moves the paid-up date and keeps the old one, so a rejected claim can be undone. The caller saves.
        public static TenantPayment Extend(AppDbContext db, Tenant tenant, string plan, decimal amount, string status, string? reference, string? recordedBy)
        {
            var (from, to) = Period(tenant.PaidUntil, plan);
            var now = DateTime.UtcNow;
            var payment = new TenantPayment
            {
                TenantId = tenant.Id, Plan = plan, Amount = amount, Reference = reference, PeriodFrom = from, PeriodTo = to,
                RecordedAt = now, RecordedBy = recordedBy, Status = status, ClaimedAt = status == Claimed ? now : null,
                PreviousPaidUntil = tenant.PaidUntil
            };
            db.TenantPayments.Add(payment);
            tenant.Plan = plan;
            tenant.PaidUntil = to;
            return payment;
        }

        public static async Task<PendingClaimDto?> PendingAsync(AppDbContext db, int tenantId)
        {
            var since = DateTime.UtcNow.AddDays(-ClaimCheckDays);
            return await db.TenantPayments.AsNoTracking()
                .Where(p => p.TenantId == tenantId && p.Status == Claimed && p.ClaimedAt != null && p.ClaimedAt >= since)
                .OrderByDescending(p => p.Id)
                .Select(p => new PendingClaimDto(p.Plan, p.Amount, p.ClaimedAt!.Value))
                .FirstOrDefaultAsync();
        }

        // Run by the daily reminders: claims nobody rejected within 7 days count as confirmed.
        public static async Task<int> AutoConfirmAsync(AppDbContext db, DateTime utcNow)
        {
            var cutoff = utcNow.AddDays(-ClaimCheckDays);
            var old = await db.TenantPayments.Where(p => p.Status == Claimed && p.ClaimedAt != null && p.ClaimedAt < cutoff).ToListAsync();
            foreach (var p in old)
            {
                p.Status = Confirmed;
                p.DecidedAt = utcNow;
            }
            if (old.Count > 0) await db.SaveChangesAsync();
            return old.Count;
        }

        public static string TelegramText(Tenant t, string plan, decimal amount, string tier) =>
            $"💰 {t.Name} (#{t.Id}) says it paid ₹{amount.ToString("0.##", CultureInfo.InvariantCulture)} for {(plan == "yearly" ? "Yearly" : plan == SubscriptionPricing.Quarterly ? "3 months" : "Monthly")} ({tier}). " +
            $"Paid until {t.PaidUntil?.ToString("d MMM yyyy", CultureInfo.InvariantCulture)} now. Check your bank for \"AIO{t.Id}\". " +
            $"Not received? /platform → {t.Name} → Payments → Reject.";

        private static IResult NotSetUp() =>
            Results.Json(new { message = "Online payment is not set up yet.", code = "payments-not-set-up" }, statusCode: StatusCodes.Status409Conflict);

        private static IResult BadPlan() =>
            Results.ValidationProblem(new Dictionary<string, string[]> { ["plan"] = new[] { "Choose monthly or yearly." } });

        // OWNPRICE1: 3 months only for a business that has a price for it.
        public static string? PlanOf(string? plan, Tenant tenant)
        {
            var p = (plan ?? string.Empty).Trim().ToLowerInvariant();
            return p is "monthly" or "yearly" || (p == SubscriptionPricing.Quarterly && tenant.PriceQuarterly != null) ? p : null;
        }

        private static async Task<(SupportSetting? Settings, Tenant? Tenant)> LoadAsync(AppDbContext db)
        {
            var settings = await db.SupportSettings.AsNoTracking().FirstOrDefaultAsync(x => x.Id == 1);
            var tenant = await db.Tenants.FirstOrDefaultAsync(t => t.Id == db.CurrentTenantId);
            return (settings, tenant);
        }

        private static PayLinkDto LinkFor(SupportSetting settings, Tenant tenant, string plan, IConfiguration config)
        {
            var amount = LaunchOffer.PriceOf(config, tenant, plan);
            var note = Note(tenant.Id, plan);
            var payee = !string.IsNullOrWhiteSpace(settings.UpiName) ? settings.UpiName!
                : !string.IsNullOrWhiteSpace(settings.CompanyName) ? settings.CompanyName : SupportService.Default.CompanyName;
            return new PayLinkDto(BillService.BuildUpiLink(settings.UpiId!, payee, amount, note), amount, note);
        }

        public static WebApplication MapSubscriptionPaymentEndpoints(this WebApplication app)
        {
            var business = app.MapGroup("/api/subscription").RequireAuthorization(p => p.RequireRole("admin", "manager")).WithTags("Subscriptions");

            business.MapGet("/pay-link", async (string? plan, AppDbContext db, IConfiguration config) =>
            {
                var (settings, tenant) = await LoadAsync(db);
                if (tenant == null) return Results.NotFound();
                var p = PlanOf(plan, tenant);
                if (p == null) return BadPlan();
                if (string.IsNullOrWhiteSpace(settings?.UpiId)) return NotSetUp();
                return Results.Ok(LinkFor(settings!, tenant, p, config));
            }).WithName("GetSubscriptionPayLink").WithSummary("UPI link with the exact amount of this business's plan");

            business.MapGet("/pay-qr.svg", async (string? plan, AppDbContext db, IConfiguration config) =>
            {
                var (settings, tenant) = await LoadAsync(db);
                if (tenant == null) return Results.NotFound();
                var p = PlanOf(plan, tenant);
                if (p == null) return BadPlan();
                if (string.IsNullOrWhiteSpace(settings?.UpiId)) return NotSetUp();
                var link = LinkFor(settings!, tenant, p, config);
                using var generator = new QRCodeGenerator();
                using var data = generator.CreateQrCode(link.Link, QRCodeGenerator.ECCLevel.M);
                var svg = new SvgQRCode(data).GetGraphic(6);
                return Results.Content(svg, "image/svg+xml");
            }).WithName("GetSubscriptionPayQr").WithSummary("QR code (SVG) of the UPI link for this business's plan");

            business.MapPost("/claim", async (ClaimRequest req, AppDbContext db, IConfiguration config, SubscriptionGate gate, IOtpSender telegram, ClaimsPrincipal user) =>
            {
                var (settings, tenant) = await LoadAsync(db);
                if (tenant == null) return Results.NotFound();
                var plan = PlanOf(req.Plan, tenant);
                if (plan == null) return BadPlan();
                if (string.IsNullOrWhiteSpace(settings?.UpiId)) return NotSetUp();
                if (tenant.PaidUntil == null)
                    return Results.BadRequest(new { message = "This business has no subscription to pay.", code = "no-subscription" });
                if (await PendingAsync(db, tenant.Id) != null)
                    return Results.Json(new { message = "Your last payment is still being checked.", code = "claim-pending" }, statusCode: StatusCodes.Status409Conflict);

                var tier = SubscriptionPricing.TierOf(tenant);
                var amount = LaunchOffer.PriceOf(config, tenant, plan);
                Extend(db, tenant, plan, amount, Claimed, Note(tenant.Id, plan), user.FindFirst(ClaimTypes.Email)?.Value ?? user.Identity?.Name);
                await db.SaveChangesAsync();
                await LaunchOffer.CloseIfFullAsync(db, config);
                gate.Forget(tenant.Id);
                try { await telegram.SendAsync(TelegramText(tenant, plan, amount, tier)); }
                catch (Exception) { /* the message is a courtesy; the payment is saved */ }
                var grace = await Subscription.DefaultGraceAsync(db);
                return Results.Ok(new { plan, amount, paidUntil = tenant.PaidUntil, state = Subscription.StateOf(tenant, grace) });
            }).WithName("ClaimSubscriptionPayment").WithSummary("The business says it paid by UPI: the paid-up date moves at once");

            var platform = app.MapGroup("/api/platform").RequireAuthorization(p => p.RequireRole(AuthSetup.PlatformRole)).WithTags("Platform");

            platform.MapPost("/tenants/{id:int}/payments/{paymentId:int}/confirm", async (int id, int paymentId, AppDbContext db) =>
            {
                var payment = await db.TenantPayments.FirstOrDefaultAsync(p => p.Id == paymentId && p.TenantId == id);
                if (payment == null) return Results.NotFound();
                if (payment.Status != Claimed)
                    return Results.Json(new { message = "Only a claimed payment can be confirmed.", code = "not-claimed" }, statusCode: StatusCodes.Status409Conflict);
                payment.Status = Confirmed;
                payment.DecidedAt = DateTime.UtcNow;
                await db.SaveChangesAsync();
                return Results.Ok(new { id = payment.Id, status = payment.Status });
            }).WithName("ConfirmTenantPayment").WithSummary("The money came: mark a claimed payment confirmed");

            platform.MapPost("/tenants/{id:int}/payments/{paymentId:int}/reject", async (int id, int paymentId, AppDbContext db, SubscriptionGate gate) =>
            {
                var payment = await db.TenantPayments.FirstOrDefaultAsync(p => p.Id == paymentId && p.TenantId == id);
                var tenant = await db.Tenants.FirstOrDefaultAsync(t => t.Id == id);
                if (payment == null || tenant == null) return Results.NotFound();
                if (payment.Status != Claimed)
                    return Results.Json(new { message = "Only a claimed payment can be rejected.", code = "not-claimed" }, statusCode: StatusCodes.Status409Conflict);
                var newest = await db.TenantPayments.Where(p => p.TenantId == id).MaxAsync(p => p.Id);
                if (newest != payment.Id)
                    return Results.Json(new { message = "Reject the newer payment first.", code = "newer-payment" }, statusCode: StatusCodes.Status409Conflict);
                tenant.PaidUntil = payment.PreviousPaidUntil;
                if (tenant.PaidUntil == null) tenant.Plan = null;
                payment.Status = Rejected;
                payment.DecidedAt = DateTime.UtcNow;
                await db.SaveChangesAsync();
                gate.Forget(id);
                var grace = await Subscription.DefaultGraceAsync(db);
                return Results.Ok(new { id = payment.Id, status = payment.Status, paidUntil = tenant.PaidUntil, state = Subscription.StateOf(tenant, grace) });
            }).WithName("RejectTenantPayment").WithSummary("No money came: put the paid-up date back");

            // UPI ID and name for the QR, and the default grace days. Kept apart from the support details, which shop PCs copy.
            platform.MapGet("/payment-settings", async (AppDbContext db) =>
            {
                var row = await db.SupportSettings.AsNoTracking().FirstOrDefaultAsync(x => x.Id == 1);
                return Results.Ok(new PaymentSettingsDto(row?.UpiId, row?.UpiName, row?.DefaultGraceDays ?? Subscription.DefaultGraceDays));
            }).WithName("GetPaymentSettings").WithSummary("UPI ID, UPI name and default grace days for subscriptions");

            platform.MapPut("/payment-settings", async (PaymentSettingsDto req, AppDbContext db, SubscriptionGate gate) =>
            {
                var upiId = string.IsNullOrWhiteSpace(req.UpiId) ? null : req.UpiId.Trim();
                var upiName = string.IsNullOrWhiteSpace(req.UpiName) ? null : req.UpiName.Trim();
                var errors = new Dictionary<string, string[]>();
                if (upiId != null && (upiId.Length > 60 || !UpiPattern.IsMatch(upiId))) errors["upiId"] = new[] { "Enter a UPI ID like name@bank." };
                if (upiName is { Length: > 60 }) errors["upiName"] = new[] { "Keep it under 60 characters." };
                if (req.DefaultGraceDays is < 0 or > Subscription.MaxGraceDays) errors["defaultGraceDays"] = new[] { "Grace days must be from 0 to 60." };
                if (errors.Count > 0) return Results.ValidationProblem(errors);
                var row = await db.SupportSettings.FirstOrDefaultAsync(x => x.Id == 1);
                if (row == null)
                {
                    row = new SupportSetting { Id = 1, CompanyName = SupportService.Default.CompanyName, ProductName = SupportService.Default.ProductName };
                    db.SupportSettings.Add(row);
                }
                row.UpiId = upiId;
                row.UpiName = upiName;
                row.DefaultGraceDays = req.DefaultGraceDays;
                row.UpdatedAt = DateTime.UtcNow;
                await db.SaveChangesAsync();
                return Results.Ok(new PaymentSettingsDto(row.UpiId, row.UpiName, row.DefaultGraceDays));
            }).WithName("SavePaymentSettings").WithSummary("Change the UPI ID, UPI name and default grace days");

            return app;
        }
    }
}
