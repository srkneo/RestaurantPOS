using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Platform
{
    // FEED1: a user of the software writes to us, from the page Send feedback or from the Help box. The platform owner gets a
    // Telegram message, sees it in a table and can answer; the answer comes back to the business.
    public static class FeedbackEndpoints
    {
        private static readonly string[] Staff = { "admin", "manager", "accountant", "cashier", "waiter", "kitchen" };
        private static readonly string[] Readers = { "admin", "manager" };

        public static WebApplication MapFeedbackEndpoints(this WebApplication app)
        {
            app.MapPost("/api/feedback", async (SendFeedbackRequest request, HttpContext http, AppDbContext db, IConfiguration config, TimeProvider time,
                LicenceService licence, FeedbackSync sync, IOtpSender telegram, CancellationToken ct) =>
            {
                if (FeedbackRules.Problem(request.Kind, request.Text) is { } problem) return Results.BadRequest(new { message = problem });
                var now = time.GetUtcNow().UtcDateTime;
                var tenant = db.CurrentTenantId;
                if (await db.SoftwareFeedbacks.CountAsync(f => f.TenantId == tenant && f.CreatedAt > now.AddDays(-1), ct) >= FeedbackRules.PerDay)
                    return Results.Json(new { message = "That is a lot for one day. Please call or message us instead." }, statusCode: StatusCodes.Status429TooManyRequests);
                var row = await FeedbackRules.FromStaff(db, http.User, request, config["App:Version"], http.Request.Headers.UserAgent.ToString(), now, ct);
                // The same press twice, or a second try after a lost answer.
                async Task<IResult?> Before() => await db.SoftwareFeedbacks.AsNoTracking().FirstOrDefaultAsync(f => f.ClientId == row.ClientId, ct) is not { } before ? null
                    : before.TenantId == tenant ? Results.Ok(new { id = before.Id, sent = before.SentAt is not null }) : Results.BadRequest(new { message = "Try again." });
                if (await Before() is { } same) return same;
                if (licence.Required) row.Edition = "shop-pc"; else row.SentAt = now;
                db.SoftwareFeedbacks.Add(row);
                try { await db.SaveChangesAsync(ct); }
                catch (DbUpdateException) when (row.Id <= 0 || db.Entry(row).State == EntityState.Added)
                {
                    // Two presses in the same moment: the unique ClientId let one of them in.
                    db.Entry(row).State = EntityState.Detached;
                    if (await Before() is { } first) return first;
                    throw;
                }
                if (!licence.Required)
                {
                    await Tell(telegram, row, ct);
                    return Results.Ok(new { id = row.Id, sent = true });
                }
                // A shop PC tries at once; without internet the line stays here and goes out later (FeedbackWorker).
                await sync.Run(ct);
                var sent = await db.SoftwareFeedbacks.AsNoTracking().AnyAsync(f => f.Id == row.Id && f.SentAt != null, ct);
                return Results.Ok(new { id = row.Id, sent });
            })
                .RequireAuthorization(p => p.RequireRole(Staff)).WithTags("Feedback")
                .WithName("SendSoftwareFeedback").WithSummary("A problem, an idea or something else about the software, to the people who make it");

            // The owner and the manager see what the business sent; everybody else only the own lines.
            app.MapGet("/api/feedback", async (HttpContext http, AppDbContext db, CancellationToken ct) =>
            {
                var tenant = db.CurrentTenantId;
                var user = http.User.FindFirst(ClaimTypes.NameIdentifier)?.Value ?? "-";
                var all = Readers.Any(http.User.IsInRole);
                return Results.Ok(await db.SoftwareFeedbacks.AsNoTracking().Where(f => f.TenantId == tenant && (all || f.UserId == user))
                    .OrderByDescending(f => f.CreatedAt).ThenByDescending(f => f.Id).Take(50)
                    .Select(f => new OwnFeedbackDto(f.Id, f.Kind, f.Text, f.UserName, f.CreatedAt, f.SentAt != null, f.Status, f.Answer, f.AnsweredAt)).ToListAsync(ct));
            })
                .RequireAuthorization(p => p.RequireRole(Staff)).WithTags("Feedback")
                .WithName("GetOwnSoftwareFeedback").WithSummary("What this business sent, with the state and the answer");

            // Open to shop PCs (no sign-in), like licence renewal: the licence key and the PC it is bound to are the proof. Also when the
            // licence has ended or was stopped: exactly then an owner has something to say.
            app.MapPost("/api/licence/feedback", async (ShopFeedbackRequest request, AppDbContext db, IConfiguration config, IOtpSender telegram, TimeProvider time, CancellationToken ct) =>
            {
                if (string.IsNullOrWhiteSpace(config["Licence:PrivateKey"])) return Results.NotFound(new { message = "The licence server is not switched on here." });
                var key = (request.Key ?? "").Trim().ToUpperInvariant();
                var device = (request.DeviceId ?? "").Trim();
                var licence = key.Length == 0 ? null : await db.ShopLicences.AsNoTracking().FirstOrDefaultAsync(x => x.Key == key, ct);
                if (licence is null) return Results.NotFound(new { message = "This licence key is not known." });
                if (licence.DeviceId is null || licence.DeviceId != device) return Results.Json(new { message = "This licence key belongs to another PC." }, statusCode: 403);

                var now = time.GetUtcNow().UtcDateTime;
                var today = await db.SoftwareFeedbacks.CountAsync(f => f.LicenceId == licence.Id && f.SentAt > now.AddDays(-1), ct);
                var added = new List<SoftwareFeedback>();
                foreach (var item in (request.Items ?? new()).Take(20))
                {
                    if (string.IsNullOrEmpty(item.ClientId) || FeedbackRules.Problem(item.Kind, item.Text) is not null) continue;
                    if (await db.SoftwareFeedbacks.AnyAsync(f => f.ClientId == item.ClientId, ct) || added.Any(f => f.ClientId == item.ClientId)) continue;
                    if (today + added.Count >= FeedbackRules.PerDay) break;
                    var row = FeedbackRules.Row(item.ClientId, item.Kind!, item.Text, item.Page, item.Business, item.BusinessType, item.UserName, item.Role, item.Phone, item.Version, item.Device,
                        item.Language, item.CreatedAt > now || item.CreatedAt < now.AddYears(-1) ? now : item.CreatedAt.ToUniversalTime());
                    if (row.ClientId != item.ClientId) continue; // not made by our software
                    (row.LicenceId, row.Edition, row.SentAt) = (licence.Id, licence.Product ?? "shop-pc", now);
                    if (row.Business.Length == 0) row.Business = licence.Customer;
                    added.Add(row);
                }
                db.SoftwareFeedbacks.AddRange(added);
                await db.SaveChangesAsync(ct);
                foreach (var row in added) await Tell(telegram, row, ct);

                var asked = (request.Items ?? new()).Select(i => i.ClientId).Concat(request.Open ?? new()).Where(id => !string.IsNullOrEmpty(id)).Distinct().Take(120).ToList();
                var lines = await db.SoftwareFeedbacks.AsNoTracking().Where(f => f.LicenceId == licence.Id && asked.Contains(f.ClientId))
                    .Select(f => new ShopFeedbackState(f.ClientId, f.Status, f.Answer, f.AnsweredAt)).ToListAsync(ct);
                return Results.Ok(new ShopFeedbackResponse(lines));
            })
                .AllowAnonymous().RequireCors(OfflineApp.Cors).RequireRateLimiting(RateLimits.Qr).WithTags("Licence")
                .WithName("TakeShopFeedback").WithSummary("A shop PC sends the feedback written there and asks for the answers");

            var platform = app.MapGroup("/api/platform/feedback").RequireAuthorization(p => p.RequireRole(AuthSetup.PlatformRole)).WithTags("Platform");

            platform.MapGet("/", async (string? status, string? kind, string? q, AppDbContext db, CancellationToken ct) =>
            {
                var counts = await db.SoftwareFeedbacks.AsNoTracking().GroupBy(f => f.Status).Select(g => new { g.Key, Count = g.Count() }).ToListAsync(ct);
                int Of(string state) => counts.FirstOrDefault(c => c.Key == state)?.Count ?? 0;
                var rows = db.SoftwareFeedbacks.AsNoTracking();
                if (!string.IsNullOrEmpty(status)) rows = rows.Where(f => f.Status == status);
                if (!string.IsNullOrEmpty(kind)) rows = rows.Where(f => f.Kind == kind);
                var word = (q ?? "").Trim().ToLowerInvariant();
                if (word.Length > 0)
                    rows = rows.Where(f => f.Text.ToLower().Contains(word) || f.Business.ToLower().Contains(word) || f.UserName.ToLower().Contains(word) || (f.Phone != null && f.Phone.Contains(word)));
                var lines = await rows.OrderByDescending(f => f.CreatedAt).ThenByDescending(f => f.Id).Take(FeedbackRules.MaxLines).ToListAsync(ct);
                return Results.Ok(new FeedbackListDto(Of("new"), Of("work"), Of("done"), lines.Select(FeedbackRules.Line).ToList()));
            })
                .WithName("GetSoftwareFeedback").WithSummary("What the users of the software wrote, newest first, with who, where and which version");

            platform.MapPut("/{id:long}", async (long id, AnswerFeedbackRequest request, AppDbContext db, TimeProvider time, CancellationToken ct) =>
            {
                if (!FeedbackRules.States.Contains(request.Status)) return Results.BadRequest(new { message = "Choose new, work or done." });
                if ((request.Answer ?? "").Trim().Length > FeedbackRules.MaxText) return Results.BadRequest(new { message = "Keep it under 1,000 letters." });
                var row = await db.SoftwareFeedbacks.FirstOrDefaultAsync(f => f.Id == id, ct);
                if (row is null) return Results.NotFound();
                var answer = FeedbackRules.Clean(request.Answer, FeedbackRules.MaxText) is { Length: > 0 } text ? text : null;
                if (answer != row.Answer) (row.Answer, row.AnsweredAt) = (answer, answer is null ? null : time.GetUtcNow().UtcDateTime);
                row.Status = request.Status!;
                await db.SaveChangesAsync(ct);
                return Results.Ok(FeedbackRules.Line(row));
            })
                .WithName("AnswerSoftwareFeedback").WithSummary("Marks a feedback new, in work or done, and writes the answer that the business sees");

            return app;
        }

        // The message is a courtesy: the line is saved, also when Telegram does not answer.
        private static async Task Tell(IOtpSender telegram, SoftwareFeedback row, CancellationToken ct)
        {
            try { await telegram.SendAsync(FeedbackRules.TelegramText(row), ct); }
            catch (Exception e) when (e is not OperationCanceledException) { /* saved, only the message is missing */ }
        }
    }
}
