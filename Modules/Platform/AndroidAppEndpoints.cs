using System;
using System.IO;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using POSSystem.Data;

namespace POSSystem.Platform
{
    // APP1b2: the Android app download. The Android release workflow copies the signed app to the server's app folder
    // (allinone-pos.apk + version.txt, folder App:AndroidDir); Caddy serves /app/allinone-pos.apk from that folder and this
    // endpoint says which version it is. No folder, no app or no release number: 404, and the About page shows no link.
    public static class AndroidAppEndpoints
    {
        public const string DownloadUrl = "/app/allinone-pos.apk";
        public const string ApkFile = "allinone-pos.apk";
        public const string VersionFile = "version.txt";

        private static readonly Regex ReleaseVersion = new(@"^\d{1,3}\.\d{1,3}\.\d{1,3}$", RegexOptions.CultureInvariant, TimeSpan.FromMilliseconds(100));

        public record AndroidAppRelease(string Version, string Url);

        public static AndroidAppRelease? ReadRelease(string? folder)
        {
            if (string.IsNullOrWhiteSpace(folder)) return null;
            try
            {
                var apk = new FileInfo(Path.Combine(folder, ApkFile));
                var versionFile = new FileInfo(Path.Combine(folder, VersionFile));
                if (!apk.Exists || apk.Length == 0 || !versionFile.Exists || versionFile.Length > 64) return null;
                var version = File.ReadAllText(versionFile.FullName).Trim();
                return ReleaseVersion.IsMatch(version) ? new AndroidAppRelease(version, DownloadUrl) : null;
            }
            catch (IOException)
            {
                return null;
            }
            catch (UnauthorizedAccessException)
            {
                return null;
            }
        }

        public static WebApplication MapAndroidAppEndpoints(this WebApplication app)
        {
            // Open to everyone (the app asks before anyone signs in), limited like the guest QR pages.
            app.MapGet("/api/app/android", (IConfiguration config) =>
            {
                var release = ReadRelease(config["App:AndroidDir"]);
                return release is null ? Results.NotFound() : Results.Ok(release);
            })
                .AllowAnonymous().RequireRateLimiting(RateLimits.Qr).WithTags("About")
                .WithName("GetAndroidApp").WithSummary("The newest Android app on this server (404 when there is none)");
            return app;
        }
    }
}
