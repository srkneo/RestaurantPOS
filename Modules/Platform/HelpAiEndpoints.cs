using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Security.Claims;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Platform
{
    // HELP2: the AI helper of the Help box. Off everywhere until the owner switches it on (website) or adds it (shop PC).
    public static class HelpAiEndpoints
    {
        private const string LogType = "HelpAnswer";

        public static IServiceCollection AddHelpAi(this IServiceCollection services)
        {
            services.AddHelpAiShopPc();
            services.AddHelpLook();
            services.AddSingleton<IBedrock, Bedrock>();
            services.AddScoped<CloudHelpAi>();
            services.AddScoped<IHelpAi>(sp => !sp.GetRequiredService<LicenceService>().Required ? sp.GetRequiredService<CloudHelpAi>()
                : sp.GetRequiredService<HelpAiFiles>().Offered ? sp.GetRequiredService<LocalHelpAi>() : new NoHelpAi());
            return services;
        }

        public static WebApplication MapHelpAiEndpoints(this WebApplication app)
        {
            var staff = app.MapGroup("/api/help/ai").RequireAuthorization(p => p.RequireRole("admin", "manager", "cashier", "waiter", "kitchen")).WithTags("Help");

            staff.MapGet("/", async (IHelpAi ai, AppDbContext db, CancellationToken ct) => Results.Ok(new { on = await ai.ReadyAsync(db.CurrentTenantId, ct), titles = HelpAiSettings.Current.Titles }))
                .WithName("GetHelpAi").WithSummary("Can the AI helper pick an answer now");

            staff.MapPost("/", async (AskHelpAi asked, IHelpAi ai, AppDbContext db, CancellationToken ct) =>
            {
                if (HelpAiRules.Check(asked, db.CurrentTenantId) is not { } question) return Results.Ok(new HelpAiAnswerDto("off"));
                var reply = await ai.AskAsync(question, ct);
                return Results.Ok(reply is null ? new HelpAiAnswerDto("off") : reply.Id is null ? new HelpAiAnswerDto("none") : new HelpAiAnswerDto("found", reply.Id));
            })
                .WithName("AskHelpAi").WithSummary("Picks one of the ready answers for a typed question, or none; it never writes an answer");

            app.MapHelpAiShopPc();
            app.MapHelpLookEndpoints();
            app.MapHelpChangeEndpoints();
            app.MapOfflineHelp();

            var platform = app.MapGroup("/api/platform/help/ai").RequireAuthorization(p => p.RequireRole(AuthSetup.PlatformRole)).WithTags("Platform");

            platform.MapGet("/", async (AppDbContext db, TimeProvider time, CancellationToken ct) => Results.Ok(await Describe(db, time, ct)))
                .WithName("GetHelpAiSetup").WithSummary("The AI helper of the website: on or off, limits, questions and cost of this month");

            platform.MapPut("/", async (SaveHelpAi request, AppDbContext db, ClaimsPrincipal user, TimeProvider time, CancellationToken ct) =>
            {
                var clean = request with { Model = request.Model?.Trim() };
                var errors = HelpAiSetupRules.Validate(clean);
                if (errors.Count > 0) return Results.ValidationProblem(errors);
                var row = await db.HelpAiSetups.FirstOrDefaultAsync(ct);
                var before = row is null ? null : Said(row);
                if (row is null) db.HelpAiSetups.Add(row = new HelpAiSetup());
                (row.On, row.Model, row.DollarsIn, row.DollarsOut, row.QuestionsPerDay, row.DollarsPerMonth) =
                    (clean.On, clean.Model!, clean.DollarsIn, clean.DollarsOut, clean.QuestionsPerDay, clean.DollarsPerMonth);
                (row.ChangedBy, row.ChangedAt) = (user.Identity?.Name, time.GetUtcNow().UtcDateTime);
                db.AuditLogs.Add(new AuditLog
                {
                    TenantId = db.CurrentTenantId,
                    Action = before is null ? "Created" : before.On && !clean.On ? "Switched off" : "Changed",
                    EntityType = LogType,
                    EntityId = "ai-helper",
                    Details = JsonSerializer.Serialize(new { before, after = clean })
                });
                await db.SaveChangesAsync(ct);
                return Results.Ok(await Describe(db, time, ct));
            })
                .WithName("SaveHelpAiSetup").WithSummary("Switches the AI helper of the website on or off and sets its limits");

            platform.MapPost("/test", async (CloudHelpAi ai, AppDbContext db, CancellationToken ct) =>
            {
                var setup = await db.HelpAiSetups.AsNoTracking().FirstOrDefaultAsync(ct) ?? HelpAiSetupRules.Default();
                var question = new HelpAiQuestion("bill nathi chhapatu", new[] { ("bill-not-printing", "The bill does not print. What do I do?"), ("add-staff", "How do I add a cashier or waiter?") }, 0);
                var clock = Stopwatch.StartNew();
                var (reply, problem) = await ai.Send(setup, question, ct);
                return Results.Ok(new { works = reply is not null, right = reply?.Id == "bill-not-printing", seconds = Math.Round(clock.Elapsed.TotalSeconds, 1), problem });
            })
                .WithName("TestHelpAi").WithSummary("Asks Amazon one test question and says what went wrong; costs less than a cent");

            return app;
        }

        private static SaveHelpAi Said(HelpAiSetup s) => new(s.On, s.Model, s.DollarsIn, s.DollarsOut, s.QuestionsPerDay, s.DollarsPerMonth);

        private static async Task<HelpAiSetupDto> Describe(AppDbContext db, TimeProvider time, CancellationToken ct)
        {
            var s = await db.HelpAiSetups.AsNoTracking().FirstOrDefaultAsync(ct) ?? HelpAiSetupRules.Default();
            var month = await CloudHelpAi.MonthAsync(db, DateOnly.FromDateTime(time.GetUtcNow().UtcDateTime.AddMinutes(330)), ct);
            return new HelpAiSetupDto(s.On, s.Model, s.DollarsIn, s.DollarsOut, s.QuestionsPerDay, s.DollarsPerMonth, month, HelpAiSetupRules.Models);
        }
    }
}
