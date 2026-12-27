using System;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Platform
{
    // Windows gives every installation a number of its own. Only a fingerprint of it leaves the PC; it stops a second free trial.
    // A service, so a test can have several PCs on one computer.
    public class PcNumber
    {
        public virtual string? Read()
        {
            if (!OperatingSystem.IsWindows()) return null;
            return Microsoft.Win32.Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Cryptography", "MachineGuid", null) is string { Length: > 0 } number
                ? Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes("AllInOnePOS:" + number)))[..32] : null;
        }
    }

    // SELF1, shop PC side: starts the free trial and pays for a year from the page Licence, with nothing to type but the mobile number.
    public class LicenceDesk
    {
        public const string NoInternet = "Could not reach the licence server. Check the internet connection.";
        private readonly HttpClient _http;
        private readonly LicenceService _licence;
        private readonly AppDbContext _db;
        private readonly ILogger<LicenceDesk> _log;
        private readonly PcNumber _pc;
        private readonly string _url;
        private readonly string _version;

        public LicenceDesk(HttpClient http, LicenceService licence, AppDbContext db, IConfiguration config, ILogger<LicenceDesk> log, PcNumber pc)
        {
            _http = http;
            _licence = licence;
            _db = db;
            _log = log;
            _pc = pc;
            _url = (config["Licence:ServerUrl"] ?? "").TrimEnd('/');
            _version = config["App:Version"] ?? "";
        }

        private async Task<T> Ask<T>(string path, object request, CancellationToken ct)
        {
            if (_url.Length == 0) throw new ArgumentException("The licence server address is not set up on this PC.");
            try
            {
                using var response = await _http.PostAsJsonAsync(_url + path, request, ct);
                if (response.IsSuccessStatusCode) return (await response.Content.ReadFromJsonAsync<T>(ct))!;
                var body = await response.Content.ReadFromJsonAsync<JsonElement>(ct);
                throw new ArgumentException(body.ValueKind == JsonValueKind.Object && body.TryGetProperty("message", out var m) && m.GetString() is { Length: > 0 } text
                    ? text : $"The licence server answered {(int)response.StatusCode}.");
            }
            catch (Exception e) when (e is HttpRequestException or JsonException or NotSupportedException || (e is TaskCanceledException && !ct.IsCancellationRequested))
            {
                throw new ArgumentException(NoInternet);
            }
        }

        public async Task<LicenceStatus> StartTrial(string? phone, string? ownerName, string? email, CancellationToken ct)
        {
            var (key, device) = await _licence.StoredKey(ct);
            if (!string.IsNullOrEmpty(key)) throw new ArgumentException("This PC has a licence key already.");
            var tenant = await _db.Tenants.AsNoTracking().OrderBy(t => t.Id).FirstAsync(t => t.Id == 1 || t.Id == _db.CurrentTenantId, ct);
            var answer = await Ask<ShopTrialResponse>("/api/licence/trial",
                new ShopTrialRequest(device, _pc.Read(), tenant.Name, ownerName, phone, email, tenant.OutletType, _version), ct);
            return await _licence.Activate(answer.Key, ct);
        }

        // Right after the first set-up. Without internet the owner starts the trial later on the page Licence.
        public async Task<bool> TryStartTrial(string? phone, string? ownerName, string? email, CancellationToken ct)
        {
            if (!_licence.Required || string.IsNullOrWhiteSpace(phone)) return false;
            try { return !(await StartTrial(phone, ownerName, email, ct)).Locked; }
            catch (ArgumentException e)
            {
                _log.LogInformation("The free trial did not start by itself: {Reason}", e.Message);
                return false;
            }
        }

        private async Task<ShopPayRequest> Mine(CancellationToken ct)
        {
            var (key, device) = await _licence.StoredKey(ct);
            if (string.IsNullOrEmpty(key)) throw new ArgumentException("This PC has no licence key yet. Enter the licence key first.");
            var type = await _db.Tenants.AsNoTracking().Where(t => t.Id == _db.CurrentTenantId).Select(t => t.OutletType).FirstOrDefaultAsync(ct);
            return new ShopPayRequest(key, device, type);
        }

        public async Task<ShopPayDto> Offer(CancellationToken ct) => await Ask<ShopPayDto>("/api/licence/pay", await Mine(ct), ct);

        public async Task<LicenceStatus> Paid(CancellationToken ct)
        {
            await Ask<JsonElement>("/api/licence/claim", await Mine(ct), ct);
            return await _licence.RenewStored(ct);
        }
    }

    public record StartTrialRequest(string? Phone);

    public static class LicenceDeskEndpoints
    {
        public static WebApplication MapLicenceDeskEndpoints(this WebApplication app)
        {
            var owner = app.MapGroup("/api/licence").RequireAuthorization(p => p.RequireRole("admin")).WithTags("Licence");

            owner.MapPost("/start-trial", (StartTrialRequest request, HttpContext http, LicenceDesk desk, LicenceService licence, AppDbContext db, CancellationToken ct) =>
                OnShopPc(licence, async () =>
                {
                    var id = http.User.FindFirst(ClaimTypes.NameIdentifier)?.Value;
                    var person = id is null ? null : await db.Users.IgnoreQueryFilters().AsNoTracking().Where(u => u.Id == id).Select(u => new { u.DisplayName, u.Email }).FirstOrDefaultAsync(ct);
                    return Results.Ok(licence.Describe(await desk.StartTrial(request.Phone, person?.DisplayName, person?.Email ?? http.User.Identity?.Name, ct)));
                }))
                .WithName("StartTrialHere").WithSummary("Shop PC: start the 30-day free trial with the owner's mobile number");

            owner.MapGet("/buy", (LicenceDesk desk, LicenceService licence, CancellationToken ct) => OnShopPc(licence, async () => Results.Ok(await desk.Offer(ct))))
                .WithName("GetLicencePrice").WithSummary("Shop PC: what a year costs, with the UPI link and its QR code");

            owner.MapPost("/paid", (LicenceDesk desk, LicenceService licence, CancellationToken ct) => OnShopPc(licence, async () => Results.Ok(licence.Describe(await desk.Paid(ct)))))
                .WithName("LicencePaid").WithSummary("Shop PC: the owner paid by UPI; the year counts at once");
            return app;
        }

        private static async Task<IResult> OnShopPc(LicenceService licence, Func<Task<IResult>> action)
        {
            if (!licence.Required) return Results.NotFound();
            try { return await action(); }
            catch (ArgumentException e) { return Results.BadRequest(new { message = e.Message }); }
        }
    }
}
