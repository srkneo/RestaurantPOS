using System;
using System.Globalization;
using System.Security.Cryptography;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using QRCoder;

namespace POSSystem.Billing
{
    public record PublicBillDto(BillDto Bill, int PaperWidth, string PrintLanguage,
        string? UpiQrUrl, string? ReviewQrUrl, string? FeedbackToken, bool TokensReady = true, string? LogoUrl = null);

    // Signed public receipt links sent over WhatsApp (/bill/<token>): anonymous read-only view matching the printed bill.
    public static class PublicBillEndpoints
    {
        private const string Purpose = "POS.PublicBill.v1";

        public static string TokenFor(IDataProtectionProvider protection, int tenantId, int billId) =>
            protection.CreateProtector(Purpose).Protect(FormattableString.Invariant($"{tenantId}:{billId}"));

        public static BillDto WithShareToken(IDataProtectionProvider protection, Bill bill) =>
            BillService.ToDto(bill) with { ShareToken = TokenFor(protection, bill.TenantId, bill.Id) };

        private sealed record OpenedBill(Bill Bill, Outlet? Outlet);

        private static async Task<OpenedBill?> Open(AppDbContext db, TenantStatus tenants, IDataProtectionProvider protection, string token)
        {
            if (string.IsNullOrWhiteSpace(token) || token.Length > 400) return null;
            string text;
            try { text = protection.CreateProtector(Purpose).Unprotect(token); }
            catch (Exception ex) when (ex is CryptographicException or FormatException) { return null; }

            var parts = text.Split(':');
            if (parts.Length != 2 || !int.TryParse(parts[0], NumberStyles.None, CultureInfo.InvariantCulture, out var tenantId)
                || !int.TryParse(parts[1], NumberStyles.None, CultureInfo.InvariantCulture, out var billId))
                return null;

            if (await tenants.IsDisabledAsync(db, tenantId)) return null;

            var bill = await db.Bills.IgnoreQueryFilters()
                .Include(b => b.Lines)
                .Include(b => b.Payments)
                .AsNoTracking()
                .FirstOrDefaultAsync(b => b.Id == billId && b.TenantId == tenantId);
            if (bill == null) return null;

            var outlet = await db.Outlets.AsNoTracking()
                .FirstOrDefaultAsync(o => o.Id == bill.OutletId && o.TenantId == tenantId);
            return new OpenedBill(bill, outlet);
        }

        private static IResult SvgQr(string content, int pixelsPerModule, QRCodeGenerator.ECCLevel ecc)
        {
            using var generator = new QRCodeGenerator();
            using var data = generator.CreateQrCode(content, ecc);
            return Results.Content(new SvgQRCode(data).GetGraphic(pixelsPerModule), "image/svg+xml");
        }

        public static WebApplication MapPublicBillEndpoints(this WebApplication app)
        {
            app.MapPhoneBills();
            var pub = app.MapGroup("/api/public/bill/{token}").AllowAnonymous().RequireRateLimiting(RateLimits.Qr).WithTags("Bills");

            pub.MapGet("/", async (string token, AppDbContext db, TenantStatus tenants, IDataProtectionProvider protection,
                IConfiguration config, LicenceService licence) =>
            {
                if (PhoneBills.IsToken(token)) return await PhoneBills.Show(db, token);
                var opened = await Open(db, tenants, protection, token);
                if (opened == null) return Results.NotFound();

                var bill = opened.Bill;
                var print = opened.Outlet is null ? new PrintSettingsDto(80, "en", false) : BillService.PrintSettingsOf(opened.Outlet);
                if (print.FeedbackReady && !await GuestFeedbackEndpoints.FeedbackAllowed(db, config, licence, bill.TenantId))
                    print = print with { FeedbackReady = false };

                var encodedToken = Uri.EscapeDataString(token);
                var due = BillService.DueOf(bill);
                var upiQrUrl = print.UpiReady && bill.Status == BillStatus.Unpaid && due > 0
                    ? $"/api/public/bill/{encodedToken}/upi-qr.svg" : null;
                var reviewQrUrl = print.ReviewReady && bill.Status != BillStatus.Void
                    ? $"/api/public/bill/{encodedToken}/review-qr.svg" : null;
                var feedbackToken = print.FeedbackReady && bill.Status != BillStatus.Void
                    ? GuestFeedbackEndpoints.TokenFor(protection, bill.TenantId, bill.Id) : null;

                // BILL1b1: the outlet logo, when it prints on bills and one is uploaded.
                var logoOutletId = opened.Outlet?.Id ?? 0;
                var logoUrl = print.LogoOnBill && logoOutletId > 0
                    && await db.OutletLogos.AsNoTracking().AnyAsync(l => l.OutletId == logoOutletId && l.TenantId == bill.TenantId)
                    ? $"/api/public/bill/{encodedToken}/logo" : null;

                // Keep printed receipt details intact while omitting customer phone from the public payload.
                var tokensReady = await BillService.HasCapabilityFor(db, config, licence, bill.TenantId, Capabilities.Tokens);
                var dto = BillService.ToDto(bill) with { CustomerPhone = null };
                return Results.Ok(new PublicBillDto(dto, print.PaperWidth, print.PrintLanguage, upiQrUrl, reviewQrUrl, feedbackToken, tokensReady, logoUrl));
            }).WithName("GetPublicBill").WithSummary("Anonymous printable bill behind a signed WhatsApp receipt link");

            pub.MapGet("/logo", async (string token, AppDbContext db, TenantStatus tenants, IDataProtectionProvider protection) =>
            {
                var opened = await Open(db, tenants, protection, token);
                if (opened?.Outlet == null || !opened.Outlet.GetSettings().LogoOnBill) return Results.NotFound();
                var outletId = opened.Outlet.Id;
                var tenantId = opened.Bill.TenantId;
                var logo = await db.OutletLogos.AsNoTracking().FirstOrDefaultAsync(l => l.OutletId == outletId && l.TenantId == tenantId);
                return logo == null ? Results.NotFound() : Results.File(logo.Bytes, logo.ContentType);
            }).WithName("GetPublicBillLogo").WithSummary("Outlet logo for a public bill link (when the logo prints on bills)");

            pub.MapGet("/upi-qr.svg", async (string token, AppDbContext db, TenantStatus tenants, IDataProtectionProvider protection) =>
            {
                var opened = await Open(db, tenants, protection, token);
                if (opened?.Outlet == null) return Results.NotFound();
                var upiId = opened.Outlet.GetSettings().UpiId;
                var due = BillService.DueOf(opened.Bill);
                if (string.IsNullOrWhiteSpace(upiId) || opened.Bill.Status != BillStatus.Unpaid || due <= 0)
                    return Results.NotFound();
                var upiName = opened.Outlet.GetSettings().UpiName;
                var payee = string.IsNullOrWhiteSpace(upiName) ? opened.Bill.RestaurantName : upiName;
                var link = BillService.BuildUpiLink(upiId, payee, due, opened.Bill.InvoiceNumber);
                return SvgQr(link, 6, QRCodeGenerator.ECCLevel.M);
            }).WithName("GetPublicBillUpiQr").WithSummary("UPI QR (SVG) for an unpaid public bill link");

            pub.MapGet("/review-qr.svg", async (string token, AppDbContext db, TenantStatus tenants, IDataProtectionProvider protection) =>
            {
                var opened = await Open(db, tenants, protection, token);
                if (opened?.Outlet == null || opened.Bill.Status == BillStatus.Void) return Results.NotFound();
                var reviewUrl = opened.Outlet.GetSettings().GoogleReviewUrl;
                if (string.IsNullOrWhiteSpace(reviewUrl)) return Results.NotFound();
                return SvgQr(reviewUrl, 6, QRCodeGenerator.ECCLevel.M);
            }).WithName("GetPublicBillReviewQr").WithSummary("Google review QR (SVG) for a public bill link");

            pub.MapGet("/feedback-qr.svg", async (string token, string? origin, AppDbContext db, TenantStatus tenants, IDataProtectionProvider protection,
                IConfiguration config, LicenceService licence) =>
            {
                if (!Uri.TryCreate(origin, UriKind.Absolute, out var site) || (site.Scheme != Uri.UriSchemeHttp && site.Scheme != Uri.UriSchemeHttps))
                    return Results.BadRequest(new { message = "Give the address of this POS, like https://pos.example.com." });
                if (PhoneBills.IsToken(token)) return await PhoneBills.FeedbackQr(db, token, site);
                var opened = await Open(db, tenants, protection, token);
                if (opened?.Outlet == null || opened.Bill.Status == BillStatus.Void || !opened.Outlet.GetSettings().FeedbackOnBill
                    || !await GuestFeedbackEndpoints.FeedbackAllowed(db, config, licence, opened.Bill.TenantId))
                    return Results.NotFound();
                var link = $"{site.GetLeftPart(UriPartial.Authority)}/feedback/{GuestFeedbackEndpoints.TokenFor(protection, opened.Bill.TenantId, opened.Bill.Id)}";
                return SvgQr(link, 4, QRCodeGenerator.ECCLevel.L);
            }).WithName("GetPublicBillFeedbackQr").WithSummary("Feedback QR (SVG) for a public bill link");

            return app;
        }
    }
}
