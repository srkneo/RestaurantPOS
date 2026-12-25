using System.Text.Json;

namespace AllInOnePOS.Core;

// What this PC remembers, in %LOCALAPPDATA%\AllInOnePOS.<edition>\settings.json. Never a password: the sign-in stays in the
// web page's own cookie.
public sealed record AppSettings
{
    public string? Server { get; init; }
    public bool FullScreen { get; init; }
    public bool StartWithWindows { get; init; } = true;
    public double Zoom { get; init; } = 1;
    public string? Language { get; init; }
    public string? SkippedVersion { get; init; }

    public const double MinZoom = 0.5;
    public const double MaxZoom = 2;

    // The address to open: the one chosen on this PC, or the edition's own when that is empty or no longer allowed.
    public string ServerFor(Edition edition) => edition.Shop ? edition.Server : ServerAddress.Read(Server).Origin ?? edition.Server;

    public static double CheckZoom(double zoom) => double.IsFinite(zoom) ? Math.Round(Math.Clamp(zoom, MinZoom, MaxZoom), 1) : 1;

    public static AppSettings Load(string file)
    {
        try
        {
            var saved = JsonSerializer.Deserialize<AppSettings>(System.IO.File.ReadAllText(file), Json.Options) ?? new AppSettings();
            return saved with { Zoom = CheckZoom(saved.Zoom), Language = Texts.Known(saved.Language) };
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException)
        {
            // First start, or a file damaged by a power cut: begin again with the defaults.
            return new AppSettings();
        }
    }

    // Written beside the old file and then put in its place, so a power cut never leaves half a file.
    public bool Save(string file)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(file)!);
            var next = file + ".new";
            System.IO.File.WriteAllText(next, JsonSerializer.Serialize(this, Json.Options));
            System.IO.File.Move(next, file, true);
            return true;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return false;
        }
    }
}
