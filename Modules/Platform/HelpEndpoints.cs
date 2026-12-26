using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Platform
{
    public record SaveHelpAnswer(HelpDocument? Answer, bool On, string? Question);
    public record RemoveQuestion(string? Text);

    // HELP1c: questions without an answer, and the answers that the platform owner adds.
    public static class HelpEndpoints
    {
        private const string LogType = "HelpAnswer";

        public static WebApplication MapHelpEndpoints(this WebApplication app)
        {
            app.MapPost("/api/help/questions", async (AskedQuestion asked, AppDbContext db, IConfiguration config, TimeProvider time, CancellationToken ct) =>
            {
                await HelpQuestionLog.Keep(db, asked, config["App:Version"], time.GetUtcNow().UtcDateTime, ct);
                return Results.NoContent();
            })
                .RequireAuthorization(p => p.RequireRole("admin", "manager", "cashier", "waiter", "kitchen"))
                .WithTags("Help").WithName("KeepHelpQuestion").WithSummary("Keeps a question that the Help box could not answer (no names, no long numbers)");

            app.MapGet("/api/help/questions", async (AppDbContext db, TimeProvider time, CancellationToken ct) =>
                Results.Ok(await HelpQuestionLog.List(db, db.CurrentTenantId, time.GetUtcNow().UtcDateTime, ct)))
                .RequireAuthorization(p => p.RequireRole("admin"))
                .WithTags("Help").WithName("GetOwnHelpQuestions").WithSummary("Questions of this business that found no answer in the last 90 days");

            var group = app.MapGroup("/api/platform/help").RequireAuthorization(p => p.RequireRole(AuthSetup.PlatformRole)).WithTags("Platform");

            group.MapGet("/questions", async (AppDbContext db, TimeProvider time, CancellationToken ct) =>
                Results.Ok(await HelpQuestionLog.List(db, null, time.GetUtcNow().UtcDateTime, ct)))
                .WithName("GetHelpQuestions").WithSummary("Questions of all shops that found no answer, most asked first");

            group.MapPost("/questions/remove", async (RemoveQuestion request, AppDbContext db, CancellationToken ct) =>
                Results.Ok(new { removed = await HelpQuestionLog.Remove(db, request.Text, ct) }))
                .WithName("RemoveHelpQuestion").WithSummary("Takes a question off the list, for every shop that asked it");

            group.MapGet("/answers", async (AppDbContext db, CancellationToken ct) => Results.Ok(await HelpAnswerRules.List(db, ct)))
                .WithName("GetHelpAnswers").WithSummary("The added answers, also the ones that are switched off");

            group.MapGet("/log", async (int? take, AppDbContext db, UserManager<AppUser> users) =>
                Results.Ok(await AuditLogQuery.ReadAsync(db.AuditLogs.IgnoreQueryFilters().AsNoTracking(), take, LogType, users)))
                .WithName("GetHelpAnswerLog").WithSummary("Who added, changed or switched off an answer, with the text before and after");

            group.MapPut("/answers/{id}", async (string id, SaveHelpAnswer request, AppDbContext db, ClaimsPrincipal user, TimeProvider time, CancellationToken ct) =>
            {
                if (request.Answer?.Q is null || request.Answer.Steps is null) return Results.ValidationProblem(new Dictionary<string, string[]> { ["q.en"] = new[] { "Write the question in English." } });
                var document = HelpAnswerRules.Clean(request.Answer);
                var errors = HelpAnswerRules.Validate(id, document);
                if (errors.Count > 0) return Results.ValidationProblem(errors);
                var row = await db.HelpAnswers.FirstOrDefaultAsync(a => a.Id == id, ct);
                var before = row is null ? null : new { answer = HelpAnswerRules.Read(row.Document), on = row.On };
                if (row is null) db.HelpAnswers.Add(row = new HelpAnswer { Id = id });
                row.Document = HelpAnswerRules.Write(document);
                row.On = request.On;
                row.ChangedBy = user.Identity?.Name;
                row.ChangedAt = time.GetUtcNow().UtcDateTime;
                db.AuditLogs.Add(new AuditLog
                {
                    TenantId = db.CurrentTenantId,
                    Action = before is null ? "Created" : before.on && !request.On ? "Switched off" : "Changed",
                    EntityType = LogType,
                    EntityId = id,
                    Details = JsonSerializer.Serialize(new { before, after = new { answer = document, on = request.On } })
                });
                await db.SaveChangesAsync(ct);
                if (request.On && !string.IsNullOrWhiteSpace(request.Question)) await HelpQuestionLog.Remove(db, request.Question, ct);
                return Results.Ok((await HelpAnswerRules.List(db, ct)).First(a => a.Id == id));
            })
                .WithName("SaveHelpAnswer").WithSummary("Adds or changes an answer of the Help box, or switches it on or off");

            return app;
        }
    }
}
