using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Security.Cryptography;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Platform;
using QRCoder;

namespace POSSystem.Retail
{
    // What the screen needs to write the message. UpiId is for a shop whose link a phone outside cannot open.
    public sealed record RetailReminderDto(string Token, string Shop, decimal Balance, string? UpiId);
    public sealed record RetailRemindedDto(int CustomerId, DateTime At);
    public sealed record PublicKhataLineDto(string Kind, decimal Amount, int? SaleNumber, DateTime At);
    public sealed record PublicKhataDto(string Shop, string? Phone, string Name, decimal Balance, IReadOnlyList<PublicKhataLineDto> Lines, string? UpiLink);

    // KHR1 (owner, 23 Dec 2026): a polite reminder to a customer who owes money, sent from the owner's own WhatsApp or phone. The message has a
    // signed link to the customer's own khata (what is owed now, the last entries, pay by UPI). The shop writes the payment down as always.
    public static class RetailKhataReminders
    {
        private const string Purpose = "POS.PublicKhata.v1";
        public const int LinesShown = 20;
        private static readonly string[] Keepers = { "admin", "manager" };

        public static string TokenFor(IDataProtectionProvider protection, int tenantId, int customerId) =>
            protection.CreateProtector(Purpose).Protect(FormattableString.Invariant($"{tenantId}:{customerId}"));

        private static (int Tenant, int Customer)? Read(IDataProtectionProvider protection, string token)
        {
            if (string.IsNullOrWhiteSpace(token) || token.Length > 400) return null;
            string text;
            try { text = protection.CreateProtector(Purpose).Unprotect(token); }
            catch (Exception e) when (e is CryptographicException or FormatException) { return null; }
            var parts = text.Split(':');
            return parts.Length == 2 && int.TryParse(parts[0], NumberStyles.None, CultureInfo.InvariantCulture, out var tenant)
                && int.TryParse(parts[1], NumberStyles.None, CultureInfo.InvariantCulture, out var customer) ? (tenant, customer) : null;
        }

        private static async Task<(string Shop, string? Phone, string? UpiId, string? UpiName)> ShopAsync(AppDbContext db, int tenantId, int? outletId)
        {
            var tenant = await db.Tenants.AsNoTracking().Where(t => t.Id == tenantId).Select(t => t.Name).FirstOrDefaultAsync();
            var outlet = await db.Outlets.AsNoTracking().Where(o => o.TenantId == tenantId && (outletId == null || o.Id == outletId)).OrderBy(o => o.Id).FirstOrDefaultAsync();
            var settings = outlet?.GetSettings();
            var shop = string.IsNullOrWhiteSpace(tenant) ? outlet?.Name ?? "" : tenant;
            return (shop, outlet?.Phone, string.IsNullOrWhiteSpace(settings?.UpiId) ? null : settings.UpiId.Trim(), string.IsNullOrWhiteSpace(settings?.UpiName) ? shop : settings.UpiName);
        }

        private sealed record Opened(RetailCustomer Customer, decimal Balance, string Shop, string? Phone, string? UpiLink);

        private static async Task<Opened?> OpenAsync(AppDbContext db, TenantStatus tenants, IDataProtectionProvider protection, string token)
        {
            if (Read(protection, token) is not { } link || await tenants.IsDisabledAsync(db, link.Tenant)) return null;
            var customer = await db.RetailCustomers.IgnoreQueryFilters().AsNoTracking().FirstOrDefaultAsync(c => c.Id == link.Customer && c.TenantId == link.Tenant);
            if (customer == null) return null;
            db.CurrentTenantId = link.Tenant;
            var balance = (await RetailKhataBook.BalancesAsync(db, new[] { customer.Id })).GetValueOrDefault(customer.Id);
            var (shop, phone, upiId, upiName) = await ShopAsync(db, link.Tenant, customer.OutletId);
            var upi = upiId != null && balance > 0 && balance <= RetailStoreEndpoints.MaxUpiAmount ? RetailStoreEndpoints.UpiLink(upiId, upiName ?? shop, balance, "Khata " + customer.Name) : null;
            return new Opened(customer, balance, shop, phone, upi);
        }

        public static IEndpointRouteBuilder MapRetailKhataReminderEndpoints(this IEndpointRouteBuilder app)
        {
            var khata = app.MapGroup("/api/retail/khata").WithTags("Retail").RequireCapability(Capabilities.Retail).RequireAuthorization(p => p.RequireRole(Keepers));

            khata.MapGet("/reminders", async (AppDbContext db) =>
                Results.Ok(await db.RetailCustomers.AsNoTracking().Where(c => c.RemindedAt != null).Select(c => new RetailRemindedDto(c.Id, c.RemindedAt!.Value)).ToListAsync()))
                .WithName("ListKhataReminders").WithSummary("When each khata customer was reminded last");

            khata.MapGet("/customers/{id:int}/reminder", async (int id, AppDbContext db, IDataProtectionProvider protection) =>
            {
                var customer = await db.RetailCustomers.AsNoTracking().FirstOrDefaultAsync(c => c.Id == id);
                if (customer == null) return Results.NotFound(new { message = "This customer is not in your khata." });
                var balance = (await RetailKhataBook.BalancesAsync(db, new[] { id })).GetValueOrDefault(id);
                if (balance <= 0) return Results.BadRequest(new { message = $"{customer.Name} owes nothing." });
                var (shop, _, upiId, _) = await ShopAsync(db, db.CurrentTenantId, db.CurrentOutletId);
                return Results.Ok(new RetailReminderDto(TokenFor(protection, db.CurrentTenantId, id), shop, balance, upiId));
            }).WithName("GetKhataReminder").WithSummary("What a reminder to this customer needs: the signed khata link and what is owed now");

            khata.MapPost("/customers/{id:int}/reminded", async (int id, AppDbContext db) =>
            {
                var customer = await db.RetailCustomers.FirstOrDefaultAsync(c => c.Id == id);
                if (customer == null) return Results.NotFound(new { message = "This customer is not in your khata." });
                customer.RemindedAt = DateTime.UtcNow;
                await db.SaveChangesAsync();
                return Results.Ok(new RetailRemindedDto(id, customer.RemindedAt.Value));
            }).WithName("MarkKhataReminded").WithSummary("The reminder was opened in WhatsApp or SMS");

            var pub = app.MapGroup("/api/public/khata/{token}").AllowAnonymous().RequireRateLimiting(RateLimits.Qr).WithTags("Retail");

            pub.MapGet("", async (string token, AppDbContext db, TenantStatus tenants, IDataProtectionProvider protection) =>
            {
                if (await OpenAsync(db, tenants, protection, token) is not { } khata) return Results.NotFound();
                var id = khata.Customer.Id;
                var lines = await db.RetailKhataEntries.AsNoTracking().Where(e => e.RetailCustomerId == id).OrderByDescending(e => e.Id).Take(LinesShown)
                    .Select(e => new PublicKhataLineDto(e.Kind, e.Amount, e.Sale == null ? null : e.Sale.Number, e.CreatedAt)).ToListAsync();
                return Results.Ok(new PublicKhataDto(khata.Shop, khata.Phone, khata.Customer.Name, khata.Balance, lines, khata.UpiLink));
            }).WithName("GetPublicKhata").WithSummary("A customer's own khata behind its signed link, without signing in");

            pub.MapGet("/upi-qr.svg", async (string token, AppDbContext db, TenantStatus tenants, IDataProtectionProvider protection) =>
            {
                if (await OpenAsync(db, tenants, protection, token) is not { UpiLink: { } link }) return Results.NotFound();
                using var generator = new QRCodeGenerator();
                using var data = generator.CreateQrCode(link, QRCodeGenerator.ECCLevel.M);
                return Results.Content(new SvgQRCode(data).GetGraphic(8), "image/svg+xml");
            }).WithName("GetPublicKhataUpiQr").WithSummary("UPI QR (SVG) for what is owed on a khata");

            return app;
        }
    }
}
