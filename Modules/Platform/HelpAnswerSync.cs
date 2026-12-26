using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Platform
{
    // HELP1c, shop PC side: the added answers come from the cloud, together with the licence check (every 6 hours with internet),
    // and stay in this PC's database for the time without internet.
    public class HelpAnswerSync
    {
        private readonly HttpClient _http;
        private readonly IServiceScopeFactory _scopes;
        private readonly TimeProvider _time;
        private readonly string _url;

        public HelpAnswerSync(HttpClient http, IServiceScopeFactory scopes, TimeProvider time, IConfiguration config)
        {
            _http = http;
            _scopes = scopes;
            _time = time;
            _url = (config["Licence:ServerUrl"] ?? "").TrimEnd('/');
        }

        private sealed record SentHelpAnswers(List<PublicHelpAnswer>? Answers);

        // null = the cloud could not be reached or sent something else: the copy on this PC stays as it is.
        public async Task<int?> Run(CancellationToken ct)
        {
            if (_url.Length == 0) return null;
            List<PublicHelpAnswer>? sent;
            try
            {
                using var response = await _http.GetAsync($"{_url}/api/public/guide/{HelpAnswerRules.Slug}", ct);
                if (response.StatusCode != HttpStatusCode.OK) return null;
                sent = (await response.Content.ReadFromJsonAsync<SentHelpAnswers>(ct))?.Answers;
            }
            catch (Exception e) when (e is HttpRequestException or JsonException or NotSupportedException || (e is TaskCanceledException && !ct.IsCancellationRequested))
            {
                return null;
            }
            return sent is null ? null : await Apply(sent, ct);
        }

        // Makes this PC's answers the same as the cloud's. An answer that breaks the rules is left out, the others still come.
        public async Task<int> Apply(IReadOnlyList<PublicHelpAnswer> sent, CancellationToken ct)
        {
            using var scope = _scopes.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var wanted = sent.Where(a => a.Q is not null && a.Steps is not null)
                .Select(a => (a.Id, D: HelpAnswerRules.Clean(new HelpDocument(a.Q, a.Words, a.Steps, a.Types))))
                .Where(a => HelpAnswerRules.Validate(a.Id, a.D).Keys.All(k => k == "types")) // a business type of a newer version is no reason to lose the answer
                .GroupBy(a => a.Id).ToDictionary(g => g.Key, g => HelpAnswerRules.Write(g.First().D));
            var here = await db.HelpAnswers.ToListAsync(ct);
            db.HelpAnswers.RemoveRange(here.Where(a => !wanted.ContainsKey(a.Id)));
            foreach (var (id, document) in wanted)
            {
                var row = here.FirstOrDefault(a => a.Id == id);
                if (row is null) db.HelpAnswers.Add(row = new HelpAnswer { Id = id });
                else if (row.On && HelpAnswerRules.Write(HelpAnswerRules.Read(row.Document)) == document) continue;
                row.Document = document;
                row.On = true;
                row.ChangedAt = _time.GetUtcNow().UtcDateTime;
            }
            await db.SaveChangesAsync(ct);
            return wanted.Count;
        }
    }

    public class HelpAnswerWorker : BackgroundService
    {
        private readonly HelpAnswerSync _sync;
        private readonly LicenceService _licence;
        private readonly ILogger<HelpAnswerWorker> _log;

        public HelpAnswerWorker(HelpAnswerSync sync, LicenceService licence, ILogger<HelpAnswerWorker> log)
        {
            _sync = sync;
            _licence = licence;
            _log = log;
        }

        protected override async Task ExecuteAsync(CancellationToken stop)
        {
            if (!_licence.Required) return;
            try
            {
                await Task.Delay(TimeSpan.FromMinutes(3), stop);
                while (!stop.IsCancellationRequested)
                {
                    try { await _sync.Run(stop); }
                    catch (Exception e) when (e is not OperationCanceledException) { _log.LogWarning(e, "The added Help answers were not copied"); }
                    await Task.Delay(TimeSpan.FromHours(6), stop);
                }
            }
            catch (OperationCanceledException) { }
        }
    }
}
