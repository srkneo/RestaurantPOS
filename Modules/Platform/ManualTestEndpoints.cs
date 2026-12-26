using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Claims;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Platform
{
    public record SaveTestResult(string? Result, string? Note, string? Device);
    public record OldTestResult(string? Result, string? Notes);
    public record OldTestResults(Dictionary<string, OldTestResult>? Results);
    public record TestResultDto(string Id, string Result, string? Note, string? By, string? Device, string Version, DateTime At);

    // TESTS1 (owner, 26 Dec 2026): the manual tests of every version on one page of the platform login, so that she tests on any phone or PC and all
    // of them show the same results. The tests are files (docs/manual-tests, one for each version); the results are in the database.
    public static class ManualTestEndpoints
    {
        private const int LongestNote = 1000;
        private static readonly string[] Allowed = { "", "Pass", "Fail", "Blocked" };
        private static readonly object Reading = new();
        private static (string Json, HashSet<string> Ids)? _cases;

        // All versions in one list, the newest first. The files change only with a new version, so they are read once.
        public static (string Json, HashSet<string> Ids) Cases(string contentRoot)
        {
            lock (Reading)
            {
                if (_cases is { } known) return known;
                var folder = new[] { contentRoot, AppContext.BaseDirectory }.Select(root => Path.Combine(root, "docs", "manual-tests")).FirstOrDefault(Directory.Exists);
                var files = folder is null ? Array.Empty<string>() : Directory.GetFiles(folder, "v*.json");
                var texts = files.OrderByDescending(f => System.Version.Parse(Path.GetFileNameWithoutExtension(f)[1..])).Select(File.ReadAllText).ToList();
                var ids = new HashSet<string>(StringComparer.Ordinal);
                foreach (var text in texts)
                {
                    using var document = JsonDocument.Parse(text);
                    foreach (var section in document.RootElement.GetProperty("sections").EnumerateArray())
                        foreach (var test in section.GetProperty("tests").EnumerateArray()) ids.Add(test.GetProperty("id").GetString()!);
                }
                var all = ("[" + string.Join(",", texts) + "]", ids);
                if (files.Length > 0) _cases = all;
                return all;
            }
        }

        public static WebApplication MapManualTestEndpoints(this WebApplication app)
        {
            var group = app.MapGroup("/api/platform/tests").RequireAuthorization(p => p.RequireRole(AuthSetup.PlatformRole)).WithTags("Platform");

            group.MapGet("/cases", (IWebHostEnvironment env) => Results.Content(Cases(env.ContentRootPath).Json, "application/json; charset=utf-8"))
                .WithName("GetManualTests").WithSummary("The manual tests of every version, the newest version first");

            group.MapGet("/", async (AppDbContext db, IConfiguration config, CancellationToken ct) =>
            {
                var newest = db.ManualTestResults.GroupBy(r => r.CaseId).Select(g => g.Max(r => r.Id));
                var rows = await db.ManualTestResults.AsNoTracking().Where(r => newest.Contains(r.Id)).OrderBy(r => r.CaseId).ToListAsync(ct);
                return Results.Ok(new { version = config["App:Version"] ?? "", results = rows.Select(ToDto).ToList() });
            })
                .WithName("GetManualTestResults").WithSummary("The newest result of each manual test, with who, where and when");

            group.MapGet("/{id}/history", async (string id, AppDbContext db, CancellationToken ct) =>
                Results.Ok((await db.ManualTestResults.AsNoTracking().Where(r => r.CaseId == id).OrderByDescending(r => r.Id).Take(50).ToListAsync(ct)).Select(ToDto).ToList()))
                .WithName("GetManualTestHistory").WithSummary("Every result of one manual test, the newest first");

            group.MapPut("/{id}", async (string id, SaveTestResult request, AppDbContext db, IWebHostEnvironment env, IConfiguration config, ClaimsPrincipal user, TimeProvider time, CancellationToken ct) =>
            {
                if (!Cases(env.ContentRootPath).Ids.Contains(id)) return Results.NotFound(new { message = "This test is not known." });
                var result = request.Result ?? "";
                if (!Allowed.Contains(result)) return Results.BadRequest(new { message = "The result is Pass, Fail, Blocked or empty." });
                if (request.Note is { Length: > LongestNote }) return Results.BadRequest(new { message = $"Keep the note under {LongestNote} letters." });
                var row = New(id, result, request.Note, request.Device, user, config, time);
                db.ManualTestResults.Add(row);
                await db.SaveChangesAsync(ct);
                return Results.Ok(ToDto(row));
            })
                .WithName("SaveManualTestResult").WithSummary("Save the result of a manual test; the older results stay as history");

            // The old page on the PC kept its results in one browser. A test that already has a result here keeps it.
            group.MapPost("/import", async (OldTestResults request, AppDbContext db, IWebHostEnvironment env, IConfiguration config, ClaimsPrincipal user, TimeProvider time, CancellationToken ct) =>
            {
                var known = Cases(env.ContentRootPath).Ids;
                var here = (await db.ManualTestResults.Select(r => r.CaseId).Distinct().ToListAsync(ct)).ToHashSet(StringComparer.Ordinal);
                var taken = (request.Results ?? new()).Where(r => known.Contains(r.Key) && !here.Contains(r.Key) && Allowed.Contains(r.Value?.Result ?? "")
                    && !(string.IsNullOrEmpty(r.Value?.Result) && string.IsNullOrWhiteSpace(r.Value?.Notes))).ToList();
                foreach (var (id, old) in taken) db.ManualTestResults.Add(New(id, old.Result ?? "", old.Notes, "Old test page", user, config, time));
                await db.SaveChangesAsync(ct);
                return Results.Ok(new { added = taken.Count });
            })
                .WithName("ImportManualTestResults").WithSummary("Take over the results of the old test page");

            return app;
        }

        private static string? Short(string? text, int longest)
        {
            var clean = text?.Trim();
            return string.IsNullOrEmpty(clean) ? null : clean.Length > longest ? clean[..longest] : clean;
        }

        private static ManualTestResult New(string id, string result, string? note, string? device, ClaimsPrincipal user, IConfiguration config, TimeProvider time) => new()
        {
            CaseId = id, Result = result, Note = Short(note, LongestNote), Device = Short(device, 60), Version = Short(config["App:Version"], 30) ?? "",
            By = Short(user.FindFirst("display_name")?.Value ?? user.Identity?.Name, 200), At = time.GetUtcNow().UtcDateTime,
        };

        private static TestResultDto ToDto(ManualTestResult r) => new(r.CaseId, r.Result, r.Note, r.By, r.Device, r.Version, DateTime.SpecifyKind(r.At, DateTimeKind.Utc));
    }
}
