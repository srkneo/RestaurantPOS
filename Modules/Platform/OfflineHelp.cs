using System;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Caching.Memory;
using POSSystem.Data;

namespace POSSystem.Platform
{
    public record PhoneAsksHelpAi(string? Phone, string? Text, HelpAiChoice[]? Choices);
    public record PhoneQuestion(string? Phone, string? Text, string? Language, string? Page, string? AnswerId, string? Version);

    // OFFA20b: the Help box of the offline Android app has all ready answers in the phone. With internet it also gets the AI helper, the answers that
    // were added later, and it tells which question found no answer. Nobody signs in here, so a phone counts as a shop of its own with a number below
    // zero, and there are limits for a network address and for the day. The limits of the AI helper (questions a day, dollars a month) hold too.
    public static class OfflineHelp
    {
        public const string Ai = "/api/offline-app/help-ai";
        public const string Questions = "/api/offline-app/questions";
        public const string Support = "/api/offline-app/support";
        public const string Answers = "/api/offline-app/help-answers";
        public const int AiPerAddress = 300;
        public const int AiPerDay = 3000;
        public const int QuestionsPerPhone = 50;
        public const int QuestionsPerAddress = 300;

        public static int ShopOf(string phone) => -1 - Convert.ToInt32(phone[..7], 16);

        public static void MapOfflineHelp(this WebApplication app)
        {
            app.MapGet(Ai, async (string? phone, IHelpAi ai, CancellationToken ct) =>
                Results.Ok(new { on = OfflineApp.IsPhone(phone) && await ai.ReadyAsync(ShopOf(phone!), ct), titles = HelpAiSettings.Current.Titles }))
                .ForTheApp("GetHelpAiOfflineApp", "For the offline Android app: can the AI helper pick an answer now");

            app.MapPost(Ai, async (PhoneAsksHelpAi asked, HttpContext http, IHelpAi ai, IMemoryCache cache, CancellationToken ct) =>
            {
                var off = Results.Ok(new HelpAiAnswerDto("off"));
                if (!OfflineApp.IsPhone(asked.Phone) || HelpAiRules.Check(new AskHelpAi(asked.Text, asked.Choices), 1) is not { } question) return off;
                if (!OfflineApp.Take(cache, (OfflineApp.Today("help-ai:ip:" + http.Connection.RemoteIpAddress), AiPerAddress), (OfflineApp.Today("help-ai:all"), AiPerDay))) return off;
                var reply = await ai.AskAsync(question with { Business = ShopOf(asked.Phone!) }, ct);
                return reply is null ? off : Results.Ok(reply.Id is null ? new HelpAiAnswerDto("none") : new HelpAiAnswerDto("found", reply.Id));
            })
                .ForTheApp("AskHelpAiOfflineApp", "For the offline Android app: picks one of the ready answers for a typed question, or none");

            app.MapPost(Questions, async (PhoneQuestion asked, HttpContext http, AppDbContext db, IMemoryCache cache, TimeProvider time, CancellationToken ct) =>
            {
                if (OfflineApp.IsPhone(asked.Phone) && OfflineApp.Take(cache,
                    (OfflineApp.Today("question:phone:" + asked.Phone), QuestionsPerPhone), (OfflineApp.Today("question:ip:" + http.Connection.RemoteIpAddress), QuestionsPerAddress)))
                    await HelpQuestionLog.Keep(db, new AskedQuestion(asked.Text, asked.Language, asked.Page, asked.AnswerId), asked.Version, time.GetUtcNow().UtcDateTime, ct, ShopOf(asked.Phone!));
                return Results.NoContent();
            })
                .ForTheApp("KeepHelpQuestionOfflineApp", "For the offline Android app: keeps a question that found no answer (no names, no long numbers)");

            app.MapGet(Support, async (SupportService support, CancellationToken ct) => Results.Ok(await support.Get(ct)))
                .ForTheApp("GetSupportOfflineApp", "For the offline Android app: whom the owner can call or message");

            app.MapGet(Answers, HelpAnswerRules.Public).ForTheApp("GetHelpAnswersOfflineApp", "For the offline Android app: the answers that were added without a new version");
        }

        private static void ForTheApp(this RouteHandlerBuilder route, string name, string summary) =>
            route.AllowAnonymous().RequireCors(OfflineApp.Cors).RequireRateLimiting(RateLimits.Qr).WithTags("Offline app").WithName(name).WithSummary(summary);
    }
}
