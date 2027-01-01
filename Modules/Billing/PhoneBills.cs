using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using POSSystem.Data;
using POSSystem.Platform;
using QRCoder;

namespace POSSystem.Billing
{
    // OFFA20c: one bill of an offline Android app that its guest may open, and what the guest said about it.
    public class PhoneBill
    {
        public int Id { get; set; }
        public int LicenceId { get; set; }
        [MaxLength(33)] public string Token { get; set; } = "";
        public string Body { get; set; } = "";
        public int PaperWidth { get; set; }
        [MaxLength(5)] public string PrintLanguage { get; set; } = "en";
        public bool Feedback { get; set; }
        public int? Rating { get; set; }
        [MaxLength(500)] public string? Comment { get; set; }
        public DateTime? RatedAt { get; set; }
        public DateTime CreatedAt { get; set; }
    }

    // Token: a number that the phone made by chance; it is in the link and the QR code of the bill.
    public record PhoneBillRequest(string? Phone, string? Key, string? Token, BillDto? Bill, int PaperWidth = 80, string? PrintLanguage = null, bool Feedback = false);
    public record PhoneRatingsRequest(string? Phone, string? Key, DateTime? After);
    public record PhoneRatingDto(string Token, int Rating, string? Comment, DateTime RatedAt);

    // OFFA20c (owner, 29 Dec 2026): the offline Android app keeps its shop in the phone. When its owner switches on guest feedback, the bills made from then
    // on go here one by one, without the mobile number of the guest, so that a guest can open the bill and give stars. Only a phone with a licence may send
    // them, a stopped licence closes its links, and after 180 days a bill is deleted. No UPI code here: a page of ours never asks for money for a shop that we do not know.
    public static class PhoneBills
    {
        public const string Address = "/api/offline-app/bills";
        public const int KeepDays = 180;
        public const int PerPhone = 1500;
        public const int PerAddress = 5000;
        public const int MostLetters = 60000;
        private static readonly Regex Number = new("^p[0-9a-f]{32}$", RegexOptions.Compiled);
        private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);

        // The links of an online shop are signed and much longer.
        public static bool IsToken(string? token) => Number.IsMatch(token ?? "");

        private static IResult Problem(string message, int status = 400) => Results.Json(new { message }, statusCode: status);

        private static async Task<PhoneBill?> Find(AppDbContext db, string token) =>
            await db.PhoneBills.FirstOrDefaultAsync(b => b.Token == token) is { } row && await PhoneLicence.Runs(db, row.LicenceId) ? row : null;

        private static BillDto Read(PhoneBill row) => JsonSerializer.Deserialize<BillDto>(row.Body, Web)!;
        private static bool Rated(PhoneBill row, BillDto bill) => row.Feedback && bill.Status != "Void";

        // The page /bill/<token>, as for an online shop (PublicBill.cs).
        public static async Task<IResult> Show(AppDbContext db, string token)
        {
            if (await Find(db, token) is not { } row) return Results.NotFound();
            var bill = Read(row);
            return Results.Ok(new PublicBillDto(bill, row.PaperWidth, row.PrintLanguage, null, null, Rated(row, bill) ? token : null, false));
        }

        public static async Task<IResult> FeedbackQr(AppDbContext db, string token, Uri site)
        {
            if (await Find(db, token) is not { } row || !Rated(row, Read(row))) return Results.NotFound();
            using var generator = new QRCodeGenerator();
            using var data = generator.CreateQrCode($"{site.GetLeftPart(UriPartial.Authority)}/feedback/{token}", QRCodeGenerator.ECCLevel.L);
            return Results.Content(new SvgQRCode(data).GetGraphic(4), "image/svg+xml");
        }

        // The page /feedback/<token>, as for an online shop (GuestFeedback.cs).
        public static async Task<IResult> Form(AppDbContext db, string token)
        {
            if (await Find(db, token) is not { } row || Read(row) is not { } bill || !Rated(row, bill)) return Results.NotFound();
            return Results.Ok(new FeedbackFormDto(bill.Store.RestaurantName, bill.InvoiceNumber, row.Rating != null));
        }

        // The stars and the words are checked already.
        public static async Task<IResult> Give(AppDbContext db, string token, int rating, string? comment)
        {
            if (await Find(db, token) is not { } row || !Rated(row, Read(row))) return Results.NotFound();
            if (row.Rating != null) return Results.Conflict(new { message = "Thank you, we already have your feedback for this bill.", code = "already-given" });
            (row.Rating, row.Comment, row.RatedAt) = (rating, comment, DateTime.UtcNow);
            await db.SaveChangesAsync();
            return Results.Ok(new { message = "Thank you!" });
        }

        public static WebApplication MapPhoneBills(this WebApplication app)
        {
            var open = app.MapGroup(Address).AllowAnonymous().RequireCors(OfflineApp.Cors).RequireRateLimiting(RateLimits.Qr).WithTags("Offline app");

            open.MapPost("/", async (PhoneBillRequest request, HttpContext http, AppDbContext db, IMemoryCache cache, TimeProvider time, CancellationToken ct) =>
            {
                if (await PhoneLicence.IdOf(db, request.Key, request.Phone, ct) is not { } licence) return Problem("This phone is not known. Open the page Licence once with internet.", StatusCodes.Status403Forbidden);
                if (!IsToken(request.Token) || request.Bill is not { Lines.Count: > 0, Store: not null, InvoiceNumber.Length: > 0 } bill) return Problem("Update the app and try again.");
                var body = JsonSerializer.Serialize(bill with { CustomerPhone = null, DeliveryAddress = null, ShareToken = null, VoidReason = null, VoidApprovedBy = null }, Web);
                if (body.Length > MostLetters) return Problem("This bill is too long for a link.");
                if (!OfflineApp.Take(cache, (OfflineApp.Today("bills:phone:" + request.Phone), PerPhone), (OfflineApp.Today("bills:ip:" + http.Connection.RemoteIpAddress), PerAddress)))
                    return Problem("Too many bills today. They follow tomorrow.", StatusCodes.Status429TooManyRequests);

                var now = time.GetUtcNow().UtcDateTime;
                var row = await db.PhoneBills.FirstOrDefaultAsync(b => b.Token == request.Token, ct);
                if (row != null && row.LicenceId != licence) return Problem("Update the app and try again.");
                if (row == null)
                {
                    row = new PhoneBill { LicenceId = licence, Token = request.Token!, CreatedAt = now };
                    db.PhoneBills.Add(row);
                    // A few old ones go with every new one, so nothing has to run at night.
                    db.PhoneBills.RemoveRange(await db.PhoneBills.Where(b => b.CreatedAt < now.AddDays(-KeepDays)).OrderBy(b => b.Id).Take(20).ToListAsync(ct));
                }
                (row.Body, row.Feedback, row.PaperWidth, row.PrintLanguage) = (body, request.Feedback, request.PaperWidth == 58 ? 58 : 80, request.PrintLanguage is "gu" or "hi" ? request.PrintLanguage : "en");
                await db.SaveChangesAsync(ct);
                return Results.NoContent();
            }).WithName("KeepPhoneBill").WithSummary("For the offline Android app: keep one bill for its guest, 180 days");

            open.MapPost("/ratings", async (PhoneRatingsRequest request, AppDbContext db, CancellationToken ct) =>
            {
                if (await PhoneLicence.IdOf(db, request.Key, request.Phone, ct) is not { } licence) return Problem("This phone is not known. Open the page Licence once with internet.", StatusCodes.Status403Forbidden);
                var after = request.After?.ToUniversalTime() ?? DateTime.UnixEpoch;
                return Results.Ok(await db.PhoneBills.AsNoTracking().Where(b => b.LicenceId == licence && b.Rating != null && b.RatedAt >= after).OrderBy(b => b.RatedAt).Take(200)
                    .Select(b => new PhoneRatingDto(b.Token, b.Rating!.Value, b.Comment, b.RatedAt!.Value)).ToListAsync(ct));
            }).WithName("GetPhoneRatings").WithSummary("For the offline Android app: the stars that guests gave its bills since a moment");
            return app;
        }
    }
}
