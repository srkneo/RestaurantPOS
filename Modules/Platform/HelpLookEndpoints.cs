using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Security.Claims;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using POSSystem.Data;
using POSSystem.Help;
using POSSystem.Models;

namespace POSSystem.Platform
{
    // state: "found" (thing and facts), "which" (more than one fits, or no number was given), "list" (a list was asked for),
    // "missing" (nothing fits; last = the newest number) or "notYours" (this role may not see it).
    public sealed record HelpLookDto(string State, LookThing? Thing = null, IReadOnlyList<LookFact>? Facts = null, LookThing? Also = null,
        IReadOnlyList<LookFact>? AlsoFacts = null, IReadOnlyList<LookThing>? Things = null, bool More = false, string? Last = null);

    // HELP3: a fixed list of questions about real orders, bills, tables, prices and stock. It reads and never changes anything.
    public static class HelpLookEndpoints
    {
        private static readonly string[] Staff = { "admin", "manager", "cashier", "waiter", "kitchen" };
        private const int LongestText = 60;

        public static IServiceCollection AddHelpLook(this IServiceCollection services)
        {
            foreach (var look in typeof(HelpLookEndpoints).Assembly.GetTypes().Where(t => t is { IsClass: true, IsAbstract: false } && typeof(IHelpLook).IsAssignableFrom(t)))
                services.AddScoped(typeof(IHelpLook), look);
            return services.AddHelpChange();
        }

        public static WebApplication MapHelpLookEndpoints(this WebApplication app)
        {
            var group = app.MapGroup("/api/help/look").RequireAuthorization(p => p.RequireRole(Staff)).WithTags("Help");

            group.MapGet("/{kind}", async (string kind, string? topic, string? number, string? phone, string? table, string? name, string? day, HttpContext http, CancellationToken ct) =>
            {
                if (!LookKinds.One.Contains(kind) && !LookKinds.Lists.Contains(kind)) return Results.NotFound();
                if (await AskAsync(http, kind, topic, ct) is not { } ask) return Results.NotFound();
                DateOnly? on = null;
                if (!string.IsNullOrWhiteSpace(day))
                {
                    if (!DateOnly.TryParseExact(day, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed)) return Results.BadRequest(new { message = "Use day=YYYY-MM-DD." });
                    on = parsed;
                }
                if (phone is not null && (phone.Length is < 4 or > 10 || !phone.All(char.IsAsciiDigit))) return Results.BadRequest(new { message = "Use phone=4 to 10 digits." });
                ask = ask with { Number = Short(number), Phone = phone, Table = Short(table), Name = Short(name), Day = on == ask.Today ? null : on };
                return Results.Ok(await LookAsync(http, ask, ct));
            })
                .WithName("HelpLook").WithSummary("Looks up an order, bill, table, dish or product, or lists the bills on hold; changes nothing");

            group.MapGet("/{kind}/{id:int}", async (string kind, int id, string? topic, HttpContext http, CancellationToken ct) =>
            {
                if (!LookKinds.Things.Contains(kind) || await AskAsync(http, kind, topic, ct) is not { } ask) return Results.NotFound();
                return Results.Ok(await LookAsync(http, ask with { Id = id }, ct));
            })
                .WithName("HelpLookOne").WithSummary("The same for one thing that was chosen from the list");

            return app;
        }

        internal static string? Short(string? text) => string.IsNullOrWhiteSpace(text) ? null : text.Trim() is var t && t.Length > LongestText ? t[..LongestText] : t;

        internal static async Task<LookAsk?> AskAsync(HttpContext http, string kind, string? topic, CancellationToken ct)
        {
            var services = http.RequestServices;
            var db = services.GetRequiredService<AppDbContext>();
            var tenant = await db.Tenants.IgnoreQueryFilters().AsNoTracking().FirstOrDefaultAsync(t => t.Id == db.CurrentTenantId, ct);
            if (tenant is null) return null;
            var outlet = await db.Outlets.AsNoTracking().FirstOrDefaultAsync(o => o.Id == db.CurrentOutletId && o.TenantId == db.CurrentTenantId, ct);
            var config = services.GetRequiredService<IConfiguration>();
            var lease = await services.GetRequiredService<LicenceService>().LeaseCapabilities(ct);
            return new LookAsk(kind, LookKinds.Topics.Contains(topic) ? topic! : "state", http.User,
                key => PlanCapabilities.Has(tenant, config, key) && (lease is null || lease.Contains(key)),
                BusinessClock.BusinessDate(DateTime.UtcNow, outlet?.TimeZone, outlet?.BusinessDayStartHour ?? BusinessClock.DefaultDayStartHour));
        }

        public static async Task<HelpLookDto> LookAsync(HttpContext http, LookAsk ask, CancellationToken ct)
        {
            var looks = http.RequestServices.GetServices<IHelpLook>().ToList();
            var found = new List<LookFound>();
            foreach (var look in looks)
                if (await look.FindAsync(ask, ct) is { } hit) found.Add(hit);
            if (found.Count == 0 || found.All(f => ReferenceEquals(f, LookFound.NotYours))) return new HelpLookDto("notYours");
            var sure = found.Where(f => f.Sure).SelectMany(f => f.Things).ToList();
            if (sure.Count == 1) return await TellAsync(looks, sure[0], ask, ct);
            var things = sure.Count > 1 ? sure : found.SelectMany(f => f.Things).ToList();
            if (LookKinds.Lists.Contains(ask.Kind) && ask.Id is null) return new HelpLookDto("list", Things: things.Take(LookKinds.Most).ToList(), More: things.Count > LookKinds.Most);
            if (things.Count == 0) return new HelpLookDto("missing", Last: found.Select(f => f.Last).FirstOrDefault(l => l is not null));
            var most = ask.Kind == "table" ? 24 : LookKinds.Most;
            return new HelpLookDto("which", Things: things.Take(most).ToList(), More: things.Count > most, Last: found.Select(f => f.Last).FirstOrDefault(l => l is not null));
        }

        private static async Task<HelpLookDto> TellAsync(IReadOnlyList<IHelpLook> looks, LookThing thing, LookAsk ask, CancellationToken ct)
        {
            var (facts, also) = await FactsAsync(looks, thing, ask, ct);
            if (facts.Count == 0) return new HelpLookDto("missing");
            return new HelpLookDto("found", thing, facts, also, also is null ? null : (await FactsAsync(looks, also, ask, ct)).Facts);
        }

        // What the person asked comes first; the rest keeps its order.
        private static async Task<(IReadOnlyList<LookFact> Facts, LookThing? Also)> FactsAsync(IReadOnlyList<IHelpLook> looks, LookThing thing, LookAsk ask, CancellationToken ct)
        {
            var told = new List<LookTold>();
            foreach (var look in looks)
                if (await look.TellAsync(thing, ask, ct) is { } said) told.Add(said);
            return (told.SelectMany(t => t.Facts).OrderBy(f => f.Topics.Split(' ').Contains(ask.Topic) ? 0 : 1).ToList(), told.Select(t => t.Also).FirstOrDefault(a => a is not null));
        }
    }
}
