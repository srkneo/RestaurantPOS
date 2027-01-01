using System;
using System.Collections.Generic;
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
using POSSystem.Help;
using POSSystem.Models;

namespace POSSystem.Platform
{
    // Kind and the wish come from what was typed; Id and ThingKind from a choice or from the card. Table is the table of the order,
    // To the other table. Stamp is the card that was shown: without it nothing is changed.
    public sealed record HelpChangeRequest(string? Kind, string? Number = null, string? Table = null, string? Name = null, decimal? Value = null, decimal? Was = null, string? To = null,
        string? ThingKind = null, int? Id = null, int? Line = null, string? Reason = null, string? Pin = null, string? Stamp = null, string? Typed = null);

    public sealed record HelpUndoRequest(string? To = null, string? Pin = null, string? Stamp = null, string? Typed = null);

    // state: "card" (shown before anything is done), "which", "missing", "refused" (why, and what to do instead), "notYours",
    // "changed" (something changed since the card: nothing was done, here is the new card) or "done" (Change = the line of the log).
    public sealed record HelpChangeCardDto(string State, string Kind, LookThing? Thing = null, IReadOnlyList<ChangeLine>? Lines = null, IReadOnlyList<string>? Also = null,
        IReadOnlyList<string>? Needs = null, IReadOnlyList<ChangeOption>? Options = null, bool NeedsPin = false, bool WayBack = true, string? Stamp = null, ChangeRefusal? Refusal = null,
        IReadOnlyList<LookThing>? Things = null, bool More = false, string? Last = null, HelpChangeLineDto? Change = null);

    public sealed record HelpChangeLineDto(long Id, string Kind, string ThingKind, int ThingId, string Name, IReadOnlyList<ChangeLine> Lines, DateTime At, string? By, string? ApprovedBy,
        string? Reason, long? UndoOf, bool Undone, bool MayUndo);

    // HELP4: changes from the Help box. First a card made from the real data, then Yes, then the change and its line of the log in one
    // save. The AI has no part in it: it may only pick a question, never a change (HelpAiRules).
    public static class HelpChangeEndpoints
    {
        private static readonly string[] Staff = { "admin", "manager", "cashier", "waiter" };
        private const int Most = 30;

        public static IServiceCollection AddHelpChange(this IServiceCollection services)
        {
            foreach (var change in typeof(HelpChangeEndpoints).Assembly.GetTypes().Where(t => t is { IsClass: true, IsAbstract: false } && typeof(IHelpChange).IsAssignableFrom(t)))
                services.AddScoped(typeof(IHelpChange), change);
            return services;
        }

        public static WebApplication MapHelpChangeEndpoints(this WebApplication app)
        {
            var group = app.MapGroup("/api/help/change").RequireAuthorization(p => p.RequireRole(Staff)).WithTags("Help");

            group.MapPost("/card", async (HelpChangeRequest asked, HttpContext http, CancellationToken ct) =>
                await AskOf(http, asked, ct) is { } ask ? Results.Ok(await new HelpChanger(http).CardAsync(ask, ct)) : Results.NotFound())
                .WithName("HelpChangeCard").WithSummary("Shows what a change would do (now and after); changes nothing");

            group.MapPost("/do", async (HelpChangeRequest asked, HttpContext http, CancellationToken ct) =>
                asked is not { Id: not null, ThingKind: not null, Stamp: not null } ? Results.BadRequest(new { message = "Open the card first." })
                : await AskOf(http, asked, ct) is { } ask ? await new HelpChanger(http).DoAsync(ask, asked, ct) : Results.NotFound())
                .WithName("HelpChangeDo").WithSummary("Makes the change of a card after Yes, when nothing changed since; keeps a line in the log");

            group.MapGet("/", async (HttpContext http, AppDbContext db, ClaimsPrincipal user, CancellationToken ct) => Results.Ok(await ListAsync(db, user, ct)))
                .WithName("HelpChangeList").WithSummary("The latest changes made from the Help box: all for the owner and the manager, their own for the rest");

            group.MapPost("/{id:long}/undo/card", async (long id, HelpUndoRequest asked, HttpContext http, CancellationToken ct) =>
                await new HelpChanger(http).UndoCardAsync(id, asked, ct))
                .WithName("HelpUndoCard").WithSummary("Shows what an undo would do; changes nothing");

            group.MapPost("/{id:long}/undo", async (long id, HelpUndoRequest asked, HttpContext http, CancellationToken ct) =>
                asked.Stamp is null ? Results.BadRequest(new { message = "Open the card first." }) : await new HelpChanger(http).UndoAsync(id, asked, ct))
                .WithName("HelpUndo").WithSummary("Undoes a change after Yes; the undo is a new line in the log");

            return app;
        }

        private static async Task<ChangeAsk?> AskOf(HttpContext http, HelpChangeRequest asked, CancellationToken ct)
        {
            if (!ChangeKinds.All.Contains(asked.Kind) || await HelpLookEndpoints.AskAsync(http, "change", null, ct) is not { } look) return null;
            look = look with { Id = asked.Id, Number = HelpLookEndpoints.Short(asked.Number), Table = HelpLookEndpoints.Short(asked.Table), Name = HelpLookEndpoints.Short(asked.Name) };
            return new ChangeAsk(asked.Kind!, look) { ThingKind = asked.ThingKind, Value = asked.Value, Was = asked.Was, To = HelpLookEndpoints.Short(asked.To), Line = asked.Line, Reason = ChangeState.Cut(asked.Reason, 200) };
        }

        public static bool Keeper(ClaimsPrincipal user) => user.IsInRole("admin") || user.IsInRole("manager");

        private static async Task<List<HelpChangeLineDto>> ListAsync(AppDbContext db, ClaimsPrincipal user, CancellationToken ct)
        {
            var rows = db.HelpChangesHere.AsNoTracking();
            if (!Keeper(user)) rows = rows.Where(c => c.UserId == db.CurrentUserId);
            var list = await rows.OrderByDescending(c => c.Id).Take(Most).ToListAsync(ct);
            var ids = list.Select(c => (long?)c.Id).ToList();
            var undone = await db.HelpChangesHere.AsNoTracking().Where(c => ids.Contains(c.UndoOf)).Select(c => c.UndoOf!.Value).ToListAsync(ct);
            return list.Select(c => ToDto(c, undone.Contains(c.Id), user)).ToList();
        }

        public static HelpChangeLineDto ToDto(HelpChange c, bool undone, ClaimsPrincipal user) => new(c.Id, c.Kind, c.ThingKind, c.ThingId, c.ThingName, ChangeState.Read<List<ChangeLine>>(c.Lines),
            c.CreatedAt, c.UserName, c.ApprovedBy, c.Reason, c.UndoOf, undone, c.UndoOf is null && c.WayBack && !undone && ChangeKinds.RolesOf(c.Kind).Any(user.IsInRole));
    }

    // One request: finds the thing, makes the plan, and on Yes makes the change with its line of the log.
    public sealed class HelpChanger
    {
        private readonly HttpContext _http;
        private readonly AppDbContext _db;
        private readonly List<IHelpChange> _changes;

        public HelpChanger(HttpContext http)
        {
            _http = http;
            _db = http.RequestServices.GetRequiredService<AppDbContext>();
            _changes = http.RequestServices.GetServices<IHelpChange>().ToList();
        }

        public async Task<HelpChangeCardDto> CardAsync(ChangeAsk ask, CancellationToken ct)
        {
            var (thing, other) = await FindAsync(ask, ct);
            return thing is null ? other! : ToCard("card", ask.Kind, await PlanAsync(thing, ask, ct));
        }

        public async Task<IResult> DoAsync(ChangeAsk ask, HelpChangeRequest asked, CancellationToken ct)
        {
            if (await StoppedAsync(ask.Kind, ask.ThingKind) is { } stopped) return stopped;
            return await MakeAsync(ask, asked.Stamp!, asked.Pin, asked.Typed, null, async () =>
            {
                var (thing, other) = await FindAsync(ask, ct);
                return thing is null ? (null, other) : (await PlanAsync(thing, ask, ct), null);
            }, ct);
        }

        public async Task<IResult> UndoCardAsync(long id, HelpUndoRequest asked, CancellationToken ct)
        {
            var (made, ask, problem) = await ReadAsync(id, asked, ct);
            return problem ?? Results.Ok(ToCard("card", made!.Kind, await PlanUndoAsync(made, ask!, ct)));
        }

        public async Task<IResult> UndoAsync(long id, HelpUndoRequest asked, CancellationToken ct)
        {
            var (made, ask, problem) = await ReadAsync(id, asked, ct);
            if (problem is not null) return problem;
            if (await StoppedAsync(made!.Kind, made.ThingKind) is { } stopped) return stopped;
            return await MakeAsync(ask!, asked.Stamp!, asked.Pin, asked.Typed, made.Id, async () => (await PlanUndoAsync(made, ask!, ct), null), ct);
        }

        // More than one match, or none: the box asks. It never guesses.
        private async Task<(LookThing? Thing, HelpChangeCardDto? Other)> FindAsync(ChangeAsk ask, CancellationToken ct)
        {
            var found = new List<LookFound>();
            foreach (var change in _changes)
                if (await change.FindAsync(ask, ct) is { } hit) found.Add(hit);
            if (found.Count == 0 || found.All(f => ReferenceEquals(f, LookFound.NotYours))) return (null, new HelpChangeCardDto("notYours", ask.Kind));
            bool Right(LookThing t) => ask.ThingKind is null || t.Kind == ask.ThingKind;
            var sure = found.Where(f => f.Sure).SelectMany(f => f.Things).Where(Right).ToList();
            if (sure.Count == 1) return (sure[0], null);
            var things = sure.Count > 1 ? sure : found.SelectMany(f => f.Things).Where(Right).ToList();
            var last = found.Select(f => f.Last).FirstOrDefault(l => l is not null);
            return (null, things.Count == 0 ? new HelpChangeCardDto("missing", ask.Kind, Last: last)
                : new HelpChangeCardDto("which", ask.Kind, Things: things.Take(LookKinds.Most).ToList(), More: things.Count > LookKinds.Most, Last: last));
        }

        private async Task<ChangePlan?> PlanAsync(LookThing thing, ChangeAsk ask, CancellationToken ct)
        {
            if (await CloudMenuAsync(thing.Kind, ask.Kind, ct)) return ChangePlan.No(thing, "cloudMenu");
            foreach (var change in _changes)
                if (await change.PlanAsync(thing, ask, ct) is { } plan) return plan;
            return null;
        }

        private async Task<ChangePlan?> PlanUndoAsync(HelpChange made, ChangeAsk ask, CancellationToken ct)
        {
            var thing = new LookThing(made.ThingKind, made.ThingId, made.ThingName);
            if (made.UndoOf is not null || !made.WayBack) return ChangePlan.No(thing, made.UndoOf is null ? "noWayBack" : "isUndo");
            if (await _db.HelpChangesHere.AsNoTracking().AnyAsync(c => c.UndoOf == made.Id, ct)) return ChangePlan.No(thing, "undoneAlready");
            if (await CloudMenuAsync(made.ThingKind, made.Kind, ct)) return ChangePlan.No(thing, "cloudMenu");
            foreach (var change in _changes)
                if (await change.PlanUndoAsync(new ChangeMade(made.Kind, made.ThingKind, made.ThingId, made.ThingName, made.Before, made.After, made.CreatedAt), ask, ct) is { } plan) return plan;
            return null;
        }

        // On a shop PC that copies its menu from the cloud, a price or a removed dish would come back at the next copy (MenuSyncGuard).
        private async Task<bool> CloudMenuAsync(string thingKind, string kind, CancellationToken ct) => thingKind == "dish" && (kind is ChangeKinds.Price or ChangeKinds.Remove)
            && (await _http.RequestServices.GetRequiredService<MenuSyncService>().Status(ct)).ManagedByCloud;

        private async Task<IResult?> StoppedAsync(string kind, string? thingKind) => ChangeKinds.Sells(kind, thingKind) && await _http.RequestServices.GetRequiredService<SubscriptionGate>().IsSuspendedAsync(_db, _db.CurrentTenantId)
            ? Results.Json(new { message = "The subscription has ended. Pay to continue taking orders; everything stays viewable.", code = "subscription-ended" }, statusCode: 402) : null;

        private async Task<(HelpChange? Made, ChangeAsk? Ask, IResult? Problem)> ReadAsync(long id, HelpUndoRequest asked, CancellationToken ct)
        {
            var made = await _db.HelpChangesHere.AsNoTracking().FirstOrDefaultAsync(c => c.Id == id, ct);
            if (made is null || (!HelpChangeEndpoints.Keeper(_http.User) && made.UserId != _db.CurrentUserId)) return (null, null, Results.NotFound());
            if (await HelpLookEndpoints.AskAsync(_http, "change", null, ct) is not { } look) return (null, null, Results.NotFound());
            var ask = new ChangeAsk(made.Kind, look) { To = HelpLookEndpoints.Short(asked.To) };
            return ask.May(ChangeKinds.RolesOf(made.Kind)) ? (made, ask, null) : (null, null, Results.Ok(new HelpChangeCardDto("notYours", made.Kind)));
        }

        private async Task<IResult> MakeAsync(ChangeAsk ask, string stamp, string? pin, string? typed, long? undoOf, Func<Task<(ChangePlan? Plan, HelpChangeCardDto? Other)>> planAsync, CancellationToken ct)
        {
            await using var work = _db.Database.IsRelational() ? await _db.Database.BeginTransactionAsync(ct) : null;
            var (plan, other) = await planAsync();
            if (other is not null) return Results.Ok(other);
            if (plan is null || plan.Refusal is not null || plan.Choices.Count > 0) return Results.Ok(ToCard("card", ask.Kind, plan));
            if (plan.Stamp != stamp) return Results.Ok(ToCard("changed", ask.Kind, plan));
            if (plan.Needs.Contains("reason") && ask.Reason is null) return Results.BadRequest(new { message = "Write the reason.", code = "reason-required" });
            // Somebody took that table while the card was open: the card is shown again with the tables that are free now.
            if (plan.Needs.Contains("table") && plan.Options.All(o => o.Id != ask.To)) return Results.Ok(ToCard("changed", ask.Kind, plan));
            HelpChange row;
            try
            {
                string? approvedBy = null, after = null;
                if (plan.Run is not null)
                {
                    (var refused, approvedBy, after) = await plan.Run(pin);
                    if (refused is not null) return refused;
                }
                else if (plan.Approve is not null)
                {
                    (approvedBy, var problem) = await plan.Approve(pin);
                    if (problem is not null) return problem;
                }
                plan.Make();
                row = Keep(ask, plan, approvedBy, typed, undoOf, after);
                await _db.SaveChangesAsync(ct);
            }
            catch (DbUpdateException e) when (e is DbUpdateConcurrencyException || e.InnerException is Npgsql.PostgresException { SqlState: Npgsql.PostgresErrorCodes.UniqueViolation })
            {
                // Two people at the same moment: nothing of this one is saved. The next card shows how it is now.
                if (work is not null) await work.RollbackAsync(ct);
                _db.ChangeTracker.Clear();
                var (now, gone) = await planAsync();
                return Results.Ok(gone ?? ToCard("changed", ask.Kind, now));
            }
            if (work is not null) await work.CommitAsync(ct);
            await plan.Tell();
            return Results.Ok(ToCard("done", ask.Kind, plan) with { Change = HelpChangeEndpoints.ToDto(row, false, _http.User) });
        }

        private HelpChange Keep(ChangeAsk ask, ChangePlan plan, string? approvedBy, string? typed, long? undoOf, string? after)
        {
            var said = HelpQuestionLog.Clean(typed);
            var lines = ChangeState.Write(plan.Lines);
            var row = new HelpChange
            {
                Kind = ask.Kind, ThingKind = plan.Thing.Kind, ThingId = plan.Thing.Id, ThingName = ChangeState.Cut(plan.Thing.Name, 200) ?? "", Before = plan.Before, After = after ?? plan.After, WayBack = undoOf is null && plan.WayBack, Lines = lines,
                Typed = said.Length == 0 ? null : said, Reason = ask.Reason, UserId = _db.CurrentUserId, UserName = ChangeState.Cut(NameOf(_http.User), 200), ApprovedBy = ChangeState.Cut(approvedBy, 200),
                BusinessDate = ask.Look.Today, UndoOf = undoOf
            };
            _db.HelpChanges.Add(row);
            _db.AuditLogs.Add(new AuditLog
            {
                TenantId = _db.CurrentTenantId, OutletId = _db.CurrentOutletId, CreatedBy = _db.CurrentUserId, Action = undoOf is null ? "Help box" : "Help box undo",
                EntityType = nameof(HelpChange), EntityId = $"{plan.Thing.Kind}:{plan.Thing.Id}", Details = JsonSerializer.Serialize(new { changes = Said(ask, plan, approvedBy) })
            });
            return row;
        }

        // In the form that the activity log page shows: { "Total": [before, after] }.
        private static Dictionary<string, string?[]> Said(ChangeAsk ask, ChangePlan plan, string? approvedBy)
        {
            var said = new Dictionary<string, string?[]> { [plan.Thing.Kind] = new[] { null, plan.Thing.Name } };
            foreach (var line in plan.Lines) said[line.Key == "quantity" ? line.Name ?? line.Key : line.Key] = new[] { line.Before, line.After };
            if (ask.Reason is not null) said["reason"] = new[] { null, ask.Reason };
            if (approvedBy is not null) said["approved by"] = new[] { null, approvedBy };
            return said;
        }

        private static string? NameOf(ClaimsPrincipal user) => user.FindFirstValue("display_name") is { Length: > 0 } name ? name : user.Identity?.Name;

        private static HelpChangeCardDto ToCard(string state, string kind, ChangePlan? plan)
        {
            if (plan is null) return new HelpChangeCardDto("missing", kind);
            if (plan.Refusal is not null) return new HelpChangeCardDto("refused", kind, plan.Thing, Refusal: plan.Refusal);
            if (plan.Choices.Count > 0) return new HelpChangeCardDto("which", kind, plan.Thing, Things: plan.Choices);
            return new HelpChangeCardDto(state, kind, plan.Thing, plan.Lines, plan.Also, plan.Needs, plan.Options, plan.NeedsPin, plan.WayBack, plan.Stamp);
        }
    }
}
