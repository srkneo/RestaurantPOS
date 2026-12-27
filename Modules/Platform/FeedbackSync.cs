using System;
using System.Linq;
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
    // FEED1, shop PC side: sends what was written here to the cloud and brings back the state and the answers. Without internet
    // everything stays in this PC's database and goes out with the next try.
    public class FeedbackSync
    {
        private readonly HttpClient _http;
        private readonly IServiceScopeFactory _scopes;
        private readonly LicenceService _licence;
        private readonly TimeProvider _time;
        private readonly string _url;

        public FeedbackSync(HttpClient http, IServiceScopeFactory scopes, LicenceService licence, TimeProvider time, IConfiguration config)
        {
            _http = http;
            _scopes = scopes;
            _licence = licence;
            _time = time;
            _url = (config["Licence:ServerUrl"] ?? "").TrimEnd('/');
        }

        // True when the cloud took the lines (or there was nothing to do).
        public async Task<bool> Run(CancellationToken ct)
        {
            if (_url.Length == 0) return false;
            using var scope = _scopes.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var unsent = await db.SoftwareFeedbacks.Where(f => f.SentAt == null).OrderBy(f => f.Id).Take(20).ToListAsync(ct);
            var open = await db.SoftwareFeedbacks.Where(f => f.SentAt != null && f.Status != "done").OrderByDescending(f => f.Id).Take(100).ToListAsync(ct);
            if (unsent.Count + open.Count == 0) return true;
            var (key, device) = await _licence.StoredKey(ct);
            if (string.IsNullOrEmpty(key)) return false;
            ShopFeedbackResponse? answer;
            try
            {
                using var response = await _http.PostAsJsonAsync(_url + "/api/licence/feedback", new ShopFeedbackRequest(key, device, unsent.Select(Item).ToList(), open.Select(f => f.ClientId).ToList()), ct);
                if (!response.IsSuccessStatusCode) return false;
                answer = await response.Content.ReadFromJsonAsync<ShopFeedbackResponse>(ct);
            }
            catch (Exception e) when (e is HttpRequestException or JsonException or NotSupportedException || (e is TaskCanceledException && !ct.IsCancellationRequested))
            {
                return false;
            }
            var states = (answer?.Lines ?? new()).ToDictionary(l => l.ClientId);
            foreach (var row in unsent.Concat(open))
            {
                if (!states.TryGetValue(row.ClientId, out var state)) continue;
                row.SentAt ??= _time.GetUtcNow().UtcDateTime;
                if (FeedbackRules.States.Contains(state.Status)) row.Status = state.Status;
                row.Answer = FeedbackRules.Clean(state.Answer, FeedbackRules.MaxText) is { Length: > 0 } text ? text : null;
                row.AnsweredAt = row.Answer is null ? null : state.AnsweredAt?.ToUniversalTime();
            }
            await db.SaveChangesAsync(ct);
            return unsent.All(f => f.SentAt is not null);
        }

        private static ShopFeedbackItem Item(SoftwareFeedback f) => new(f.ClientId, f.Kind, f.Text, f.Page, f.Business, f.BusinessType, f.UserName, f.Role, f.Phone, f.Version, f.Device, f.Language, f.CreatedAt);
    }

    public class FeedbackWorker : BackgroundService
    {
        private readonly FeedbackSync _sync;
        private readonly LicenceService _licence;
        private readonly ILogger<FeedbackWorker> _log;

        public FeedbackWorker(FeedbackSync sync, LicenceService licence, ILogger<FeedbackWorker> log)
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
                await Task.Delay(TimeSpan.FromMinutes(4), stop);
                while (!stop.IsCancellationRequested)
                {
                    try { await _sync.Run(stop); }
                    catch (Exception e) when (e is not OperationCanceledException) { _log.LogWarning(e, "The feedback was not sent"); }
                    await Task.Delay(TimeSpan.FromMinutes(30), stop);
                }
            }
            catch (OperationCanceledException) { }
        }
    }
}
