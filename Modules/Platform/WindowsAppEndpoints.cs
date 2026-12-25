using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using POSSystem.Data;

namespace POSSystem.Platform
{
    // WIN1c: the download of the Windows app. The Windows release workflow copies the installers and windows.json (version,
    // and for each installer its edition, file, SHA-256 and size) to the "windows" folder inside the server's app folder
    // (App:AndroidDir); Caddy serves /app/windows/<file>. The About page and the app's own update check read this endpoint.
    // An installer that is missing, half copied or has an odd name is left out; none left, or no file: 404.
    public static class WindowsAppEndpoints
    {
        public const string Folder = "windows";
        public const string ListFile = "windows.json";
        public const string DownloadPath = "/app/windows/";
        private const int MaxListBytes = 16 * 1024;

        private static readonly TimeSpan Time = TimeSpan.FromMilliseconds(100);
        private static readonly Regex ReleaseVersion = new(@"^\d{1,3}\.\d{1,3}\.\d{1,3}$", RegexOptions.CultureInvariant, Time);
        private static readonly Regex FileName = new(@"^AllInOnePOS-[A-Za-z0-9-]{1,40}-\d{1,3}\.\d{1,3}\.\d{1,3}\.exe$", RegexOptions.CultureInvariant, Time);
        private static readonly Regex Hash = new("^[0-9a-f]{64}$", RegexOptions.CultureInvariant, Time);
        private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);

        public record WindowsInstaller(string Edition, bool Shop, string Url, string Sha256, long Size);
        public record WindowsAppRelease(string Version, IReadOnlyList<WindowsInstaller> Installers);

        private sealed record Listed(string? Edition, bool Shop, string? File, string? Sha256, long Size);
        private sealed record ListedRelease(string? Version, List<Listed?>? Installers);

        public static WindowsAppRelease? ReadRelease(string? appFolder)
        {
            if (string.IsNullOrWhiteSpace(appFolder)) return null;
            try
            {
                var folder = Path.Combine(appFolder, Folder);
                var list = new FileInfo(Path.Combine(folder, ListFile));
                if (!list.Exists || list.Length > MaxListBytes) return null;
                var release = JsonSerializer.Deserialize<ListedRelease>(File.ReadAllText(list.FullName), Web);
                if (release?.Version is null || !ReleaseVersion.IsMatch(release.Version)) return null;
                var installers = (release.Installers ?? [])
                    .Where(i => IsComplete(i, folder))
                    .Select(i => new WindowsInstaller(i!.Edition!, i.Shop, DownloadPath + i.File, i.Sha256!, i.Size))
                    .ToList();
                return installers.Count == 0 ? null : new WindowsAppRelease(release.Version, installers);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException)
            {
                return null;
            }
        }

        private static bool IsComplete(Listed? installer, string folder)
        {
            if (installer is not { Edition: "restaurant" or "grocery", File: { } name, Sha256: { } hash }) return false;
            if (!FileName.IsMatch(name) || !Hash.IsMatch(hash)) return false;
            var file = new FileInfo(Path.Combine(folder, name));
            return file.Exists && file.Length > 0 && file.Length == installer.Size;
        }

        public static WebApplication MapWindowsAppEndpoints(this WebApplication app)
        {
            // Open to everyone, like the Android app's version: the app asks before anyone signs in.
            app.MapGet("/api/app/windows", (IConfiguration config) =>
            {
                var release = ReadRelease(config["App:AndroidDir"]);
                return release is null ? Results.NotFound() : Results.Ok(release);
            })
                .AllowAnonymous().RequireRateLimiting(RateLimits.Qr).WithTags("About")
                .WithName("GetWindowsApp").WithSummary("The newest Windows installers on this server (404 when there are none)");
            return app;
        }
    }
}
