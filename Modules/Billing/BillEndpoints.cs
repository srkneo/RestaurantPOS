using System;
using System.Collections.Generic;
using System.Globalization;
using System.Security.Claims;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Interfaces;
using QRCoder;

namespace POSSystem.Billing
{
    public static class BillEndpoints
    {
        private static readonly string[] Till = { "cashier", "manager", "admin" };

        public static WebApplication MapBillEndpoints(this WebApplication app)
        {
            app.MapPaymentFixEndpoints();
            app.MapBillFinderEndpoints();
            app.MapPost("/api/orders/{id:int}/bill", (int id, CreateBillRequest? request, ClaimsPrincipal caller, BillService bills, ApprovalService approvals, AppDbContext db, IDataProtectionProvider protection) =>
                Run(async () =>
                {
                    var req = request ?? new CreateBillRequest(null, null);
                    // Above the owner's cashier limit, a manager allows the discount (their PIN, or they are signed in).
                    var bill = await bills.CreateBill(id, req, async percent =>
                    {
                        var outlet = await db.Outlets.AsNoTracking().FirstAsync(o => o.Id == db.CurrentOutletId && o.TenantId == db.CurrentTenantId);
                        if (outlet.GetSettings().CashierMaxDiscountPercent is { } max && percent > max && !ApprovalService.ApproverRoles.Any(caller.IsInRole))
                        {
                            var approvedBy = await approvals.Approver(caller, req.ApproverPin);
                            approvals.Record("KitchenOrder", id.ToString(),
                                $"Discount of {percent:0.##}% (cashier limit {max:0.##}%) allowed by {approvedBy}");
                        }
                    }, caller.FindFirst("display_name")?.Value);
                    return Results.Created($"/api/bills/{bill.Id}", PublicBillEndpoints.WithShareToken(protection, bill));
                }))
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("CreateBill").WithSummary("Make the bill for an order (optional discount in percent or rupees)");

            app.MapGet("/api/orders/{id:int}/bill", async (int id, BillService bills, IDataProtectionProvider protection) =>
                await bills.GetActiveBillForOrder(id) is { } bill ? Results.Ok(PublicBillEndpoints.WithShareToken(protection, bill)) : Results.NotFound())
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("GetOrderBill").WithSummary("The current (not void) bill of an order");

            app.MapGet("/api/bills", async (string? date, BillService bills) =>
            {
                DateOnly? day = null;
                if (!string.IsNullOrWhiteSpace(date))
                {
                    if (!DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed))
                        return Results.ValidationProblem(new Dictionary<string, string[]> { ["date"] = new[] { "Use the date format yyyy-MM-dd." } });
                    day = parsed;
                }
                return Results.Ok((await bills.GetBills(day)).Select(BillService.ToSummary));
            })
            .RequireAuthorization(p => p.RequireRole(Till))
            .WithName("GetBills").WithSummary("Bills of one business day (default today), newest first");

            app.MapGet("/api/bills/{id:int}", async (int id, BillService bills, IDataProtectionProvider protection) =>
                await bills.GetBill(id) is { } bill ? Results.Ok(PublicBillEndpoints.WithShareToken(protection, bill)) : Results.NotFound())
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("GetBill").WithSummary("One bill with its lines and GST summary");

            // A cashier can void too when a manager types their PIN.
            app.MapPost("/api/bills/{id:int}/void", (int id, VoidBillRequest request, ClaimsPrincipal caller, BillService bills, ApprovalService approvals, IDataProtectionProvider protection) =>
                Run(async () => Results.Ok(PublicBillEndpoints.WithShareToken(protection, await bills.VoidBill(id, request, await approvals.Approver(caller, request.ApproverPin))))))
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("VoidBill").WithSummary("Void a bill with a reason (the bill and its number are kept)");

            app.MapPost("/api/bills/{id:int}/payments", (int id, AddPaymentRequest request, BillService bills, IOrderService orders, AppDbContext db, IDataProtectionProvider protection) =>
                Run(async () =>
                {
                    var bill = await bills.AddPayment(id, request);
                    // Paid and the food is out (Ready or Served), or the business works without a kitchen screen and tokens (FIX10):
                    // the order completes at once, takes stock once, leaves the token screen and frees its table.
                    var order = bill.Status == POSSystem.Models.BillStatus.Paid ? await orders.GetOrder(bill.KitchenOrderId) : null;
                    var noKitchenScreen = order != null && await LoadOutlet(db) is { } outlet && !outlet.GetSettings().KitchenScreenEnabled;
                    var noKitchenOrTokens = order != null
                        && !await bills.HasCapability(POSSystem.Platform.Capabilities.KitchenScreen)
                        && !await bills.HasCapability(POSSystem.Platform.Capabilities.Tokens);
                    if (order != null && (order.Status is POSSystem.Models.OrderStatus.Ready or POSSystem.Models.OrderStatus.Served || noKitchenScreen || noKitchenOrTokens))
                    {
                        try { await orders.UpdateOrderStatus(bill.KitchenOrderId, POSSystem.Models.OrderStatus.Completed); }
                        catch (InvalidOperationException) { }
                        catch (OrderConflictException) { }
                    }
                    return Results.Ok(PublicBillEndpoints.WithShareToken(protection, bill));
                }))
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("AddBillPayment").WithSummary("Record cash or UPI money received (several payments = split bill)");

            app.MapPut("/api/bills/{id:int}/customer-phone", (int id, SetBillPhoneRequest request, BillService bills, IDataProtectionProvider protection) =>
                Run(async () => Results.Ok(PublicBillEndpoints.WithShareToken(protection, await bills.SetCustomerPhone(id, request.Phone)))))
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("SetBillCustomerPhone").WithSummary("Save the customer's 10-digit mobile number on a bill for WhatsApp");

            // GST1a1: customer GST details (B2B GSTIN, name, address) on an unpaid bill.
            app.MapPut("/api/bills/{id:int}/buyer", (int id, SetBillBuyerRequest request, BillService bills, IDataProtectionProvider protection) =>
                Run(async () => Results.Ok(PublicBillEndpoints.WithShareToken(protection, await bills.SetBuyer(id, request)))))
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("SetBillBuyer").WithSummary("Save the customer's GSTIN, name and address on an unpaid bill (GST B2B bill)");

            app.MapGet("/api/bills/{id:int}/upi", (int id, BillService bills) =>
                Run(async () => Results.Ok(await bills.UpiLink(id))))
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("GetBillUpiLink").WithSummary("UPI payment link for the amount still due");

            // QR code of the UPI link as an SVG image, for <img src=...> on the payment screen and the printed bill.
            app.MapGet("/api/bills/{id:int}/upi-qr.svg", (int id, BillService bills) =>
                Run(async () =>
                {
                    var upi = await bills.UpiLink(id);
                    using var generator = new QRCodeGenerator();
                    using var data = generator.CreateQrCode(upi.Link, QRCodeGenerator.ECCLevel.M);
                    var svg = new SvgQRCode(data).GetGraphic(6);
                    return Results.Content(svg, "image/svg+xml");
                }))
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("GetBillUpiQr").WithSummary("QR code (SVG) of the UPI payment link");

            // BILL1b1: QR of the signed WhatsApp bill link (/bill/<token>) printed on the bill, when the owner turned it on.
            app.MapGet("/api/bills/{id:int}/bill-qr.svg", async (int id, string? origin, AppDbContext db, IDataProtectionProvider protection) =>
            {
                if (!Uri.TryCreate(origin, UriKind.Absolute, out var site) || (site.Scheme != Uri.UriSchemeHttp && site.Scheme != Uri.UriSchemeHttps))
                    return Results.BadRequest(new { message = "Give the address of this POS, like https://pos.example.com." });
                if (await LoadOutlet(db) is not { } outlet || !outlet.GetSettings().BillQrOnBill) return Results.NotFound();
                var bill = await db.Bills.AsNoTracking()
                    .FirstOrDefaultAsync(b => b.Id == id && b.OutletId == outlet.Id && b.TenantId == outlet.TenantId);
                if (bill == null || bill.Status == POSSystem.Models.BillStatus.Void) return Results.NotFound();
                var link = $"{site.GetLeftPart(UriPartial.Authority)}/bill/{PublicBillEndpoints.TokenFor(protection, bill.TenantId, bill.Id)}";
                using var generator = new QRCodeGenerator();
                using var data = generator.CreateQrCode(link, QRCodeGenerator.ECCLevel.L);
                return Results.Content(new SvgQRCode(data).GetGraphic(4), "image/svg+xml");
            })
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("GetBillLinkQr").WithSummary("QR code (SVG) of the WhatsApp bill link for the printed bill");

            // PRN7b: the texts behind the bill's QR codes (UPI, feedback, Google review, WhatsApp bill link), so a plain-text
            // print draws them with the printer's own QR command instead of a picture. A QR the bill would not show is null.
            app.MapGet("/api/bills/{id:int}/qr-texts", async (int id, string? origin, AppDbContext db, BillService bills,
                IDataProtectionProvider protection, Microsoft.Extensions.Configuration.IConfiguration config,
                POSSystem.Platform.LicenceService licence) =>
            {
                if (!Uri.TryCreate(origin, UriKind.Absolute, out var site) || (site.Scheme != Uri.UriSchemeHttp && site.Scheme != Uri.UriSchemeHttps))
                    return Results.BadRequest(new { message = "Give the address of this POS, like https://pos.example.com." });
                if (await LoadOutlet(db) is not { } outlet) return Results.NotFound();
                var bill = await db.Bills.AsNoTracking()
                    .FirstOrDefaultAsync(b => b.Id == id && b.OutletId == outlet.Id && b.TenantId == outlet.TenantId);
                if (bill == null) return Results.NotFound();
                var s = outlet.GetSettings();
                var root = site.GetLeftPart(UriPartial.Authority);
                var live = bill.Status != POSSystem.Models.BillStatus.Void;
                var upi = bill.Status == POSSystem.Models.BillStatus.Unpaid && !string.IsNullOrWhiteSpace(s.UpiId)
                    ? await UpiText(bills, bill.Id) : null;
                var feedback = live && s.FeedbackOnBill && await GuestFeedbackEndpoints.FeedbackAllowed(db, config, licence, db.CurrentTenantId)
                    ? $"{root}/feedback/{GuestFeedbackEndpoints.TokenFor(protection, bill.TenantId, bill.Id)}" : null;
                var review = live && !string.IsNullOrWhiteSpace(s.GoogleReviewUrl) ? s.GoogleReviewUrl : null;
                var billLink = live && s.BillQrOnBill
                    ? $"{root}/bill/{PublicBillEndpoints.TokenFor(protection, bill.TenantId, bill.Id)}" : null;
                return Results.Ok(new BillQrTextsDto(upi, feedback, review, billLink));
            })
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("GetBillQrTexts").WithSummary("Texts of the bill's QR codes, for plain-text printing");

            app.MapPost("/api/bills/{id:int}/printed", (int id, BillService bills) =>
                Run(async () => Results.Ok(new { printCount = await bills.MarkPrinted(id) })))
                .RequireAuthorization(p => p.RequireRole(Till))
                .WithName("MarkBillPrinted").WithSummary("Count a print of the bill (later prints say DUPLICATE)");

            app.MapGet("/api/print-settings", async (AppDbContext db, Microsoft.Extensions.Configuration.IConfiguration config,
                POSSystem.Platform.LicenceService licence, BillService bills) =>
            {
                if (await LoadOutlet(db) is not { } outlet) return Results.NotFound();
                var settings = BillService.PrintSettingsOf(outlet) with
                {
                    TokensReady = await bills.HasCapability(POSSystem.Platform.Capabilities.Tokens)
                };
                // BILL1b1: the logo prints only when the owner turned it on and a logo is uploaded.
                if (settings.LogoOnBill && !await db.OutletLogos.AnyAsync(l => l.OutletId == outlet.Id && l.TenantId == outlet.TenantId))
                    settings = settings with { LogoOnBill = false };
                // C7e: no feedback QR on bills when the business does not have feedback.
                if (settings.FeedbackReady && !await GuestFeedbackEndpoints.FeedbackAllowed(db, config, licence, db.CurrentTenantId))
                    settings = settings with { FeedbackReady = false };
                return Results.Ok(settings);
            })
                .RequireAuthorization(p => p.RequireRole("cashier", "manager", "admin", "waiter", "kitchen"))
                .WithName("GetPrintSettings").WithSummary("Paper width and language for bills and KOTs");

            var settings = app.MapGroup("/api/admin/billing-settings").RequireAuthorization(p => p.RequireRole("admin")).WithTags("Settings");

            settings.MapGet("/", async (AppDbContext db) =>
                await LoadOutlet(db) is { } outlet ? Results.Ok(BillService.SettingsOf(outlet)) : Results.NotFound())
                .WithName("GetBillingSettings").WithSummary("Tax mode, prices with or without GST, invoice prefix");

            settings.MapPut("/", async (BillingSettingsDto dto, AppDbContext db) =>
            {
                var outlet = await LoadOutlet(db);
                if (outlet == null) return Results.NotFound();
                var errors = BillService.ValidateSettings(dto);
                if (errors.Count > 0) return Results.ValidationProblem(errors);
                BillService.ApplySettings(outlet, dto);
                await db.SaveChangesAsync();
                return Results.Ok(BillService.SettingsOf(outlet));
            }).WithName("UpdateBillingSettings").WithSummary("Change tax mode, prices with or without GST, invoice prefix");

            app.MapPublicBillEndpoints();
            return app;
        }

        // PRN7b: the UPI link of the amount still due; null when nothing is due.
        private static async Task<string?> UpiText(BillService bills, int billId)
        {
            try
            {
                return (await bills.UpiLink(billId)).Link;
            }
            catch (ArgumentException)
            {
                return null;
            }
        }

        private static Task<POSSystem.Models.Outlet?> LoadOutlet(AppDbContext db) =>
            db.Outlets.FirstOrDefaultAsync(o => o.Id == db.CurrentOutletId && o.TenantId == db.CurrentTenantId);

        private static async Task<IResult> Run(Func<Task<IResult>> action)
        {
            try
            {
                return await action();
            }
            catch (KeyNotFoundException)
            {
                return Results.NotFound();
            }
            catch (ApprovalException ex)
            {
                return ApprovalEndpoints.ApprovalProblem(ex);
            }
            catch (BillExistsException ex)
            {
                return Results.Conflict(new { message = ex.Message, code = "already-billed", billId = ex.BillId });
            }
            catch (OrderConflictException ex)
            {
                return Results.Conflict(new { message = ex.Message });
            }
            catch (DbUpdateConcurrencyException)
            {
                return Results.Conflict(new { message = "This bill was changed on another screen." });
            }
            catch (ArgumentException ex)
            {
                return Results.BadRequest(new { message = ex.Message });
            }
        }
    }
}
