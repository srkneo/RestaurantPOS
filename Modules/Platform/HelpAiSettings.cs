using System;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace POSSystem.Platform
{
    // A file that the shop PC downloads: the program that runs the model, or the model itself.
    public record HelpAiFile(string Name, string Licence, string Url, string File, long Bytes, string Sha256);

    // HELP2 (owner, 24 Dec 2026): the one settings file of the AI helper, help-ai.json. The server reads it, and also the installer
    // (build-shop.ps1) and the measuring program (windows/tools/help-ai-test). "released" stays false until the model was measured:
    // until then no shop PC offers or downloads anything.
    public record HelpAiSettings(bool Released, HelpAiFile Program, HelpAiFile Model, string Start, string[] Arguments, int MinMemoryGb, int MinFreeDiskGb,
        int Titles, int Seconds, int StopAfterMinutes, string Instructions)
    {
        private const string Resource = "help-ai.json";
        private static readonly string[] FreeLicences = { "Apache-2.0", "MIT" };
        private static readonly Regex Sha = new("^[0-9a-f]{64}$", RegexOptions.CultureInvariant);

        public static HelpAiSettings Current { get; } = Read();

        public HelpAiFile[] Files => new[] { Program, Model };
        // What a shop downloads once, in GB with one digit.
        public decimal Gigabytes => Math.Round(Files.Sum(f => f.Bytes) / 1_000_000_000m, 1);

        private static HelpAiSettings Read()
        {
            using var stream = typeof(HelpAiSettings).Assembly.GetManifestResourceStream(Resource) ?? throw new FileNotFoundException(Resource);
            return JsonSerializer.Deserialize<HelpAiSettings>(stream, JsonSerializerOptions.Web)!;
        }

        // Why this file may not be released yet, or null. A test holds the file that goes out to it.
        public string? Problem()
        {
            foreach (var f in Files)
            {
                if (!FreeLicences.Contains(f.Licence)) return $"{f.Name}: only Apache-2.0 or MIT.";
                if (!Uri.TryCreate(f.Url, UriKind.Absolute, out var url) || url.Scheme != Uri.UriSchemeHttps) return $"{f.Name}: no https address.";
                if (f.Bytes <= 0 || !Sha.IsMatch(f.Sha256)) return $"{f.Name}: size or SHA-256 is missing.";
                if (f.File != Path.GetFileName(f.File) || f.File.Length == 0) return $"{f.Name}: the file has no plain name.";
            }
            return null;
        }
    }
}
