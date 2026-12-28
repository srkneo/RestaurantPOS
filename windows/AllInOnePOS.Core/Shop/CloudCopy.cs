using System.Text.Json;

namespace AllInOnePOS.Core.Shop;

// CLOUDBK1 (owner, 27 Dec 2026: "can the user take the backup in his own OneDrive or Google Drive instead of USB"): the newest backup of
// the shop PC goes into the owner's OneDrive or Google Drive folder. The POS server is a Windows service and cannot see these folders;
// they belong to the person at the PC, so the POS window copies. OneDrive or Google Drive itself then sends the file to the internet.
// The choice and the outcome are files in <home>\update, read and shown by Modules/Platform/ShopBackups.cs.
public sealed class CloudCopy(string home, Func<string, string?> find, Func<DateTime>? utcNow = null)
{
    public const string Folder = "AllInOne POS backups";
    private const int Keep = 14;
    private static readonly TimeSpan TryAgain = TimeSpan.FromMinutes(10);

    private sealed record Status(string? Place, string? File, string? State, string? CopiedAt);

    private readonly string _choice = Path.Combine(home, "update", "backup-cloud");
    private readonly string _status = Path.Combine(home, "update", "backup-cloud-status.json");
    private readonly Func<DateTime> _now = utcNow ?? (() => DateTime.UtcNow);
    private DateTime _failedAt = DateTime.MinValue;

    // One look: true when a backup was copied. Never throws for a folder that is gone, full or closed to this Windows user.
    public bool Check()
    {
        try
        {
            if (!File.Exists(_choice)) return false;
            var place = File.ReadAllText(_choice).Trim();
            if (place is not ("onedrive" or "google")) return false;
            var backup = All(Path.Combine(home, "backups")).FirstOrDefault();
            if (backup is null) return false;

            var name = Path.GetFileName(backup);
            var before = Read();
            if (before?.Place != place) before = null;
            if (before?.State == "copied" && before.File == name) return false;
            if (before?.State == "failed" && before.File == name && _now() - _failedAt < TryAgain) return false;

            var folder = find(place);
            var state = folder is null ? "not-found" : Copy(backup, folder) ? "copied" : "failed";
            if (state == "failed") _failedAt = _now();
            var copiedAt = state == "copied" ? _now().ToString("yyyy-MM-ddTHH:mm:ssZ", System.Globalization.CultureInfo.InvariantCulture) : before?.CopiedAt;
            var now = new Status(place, name, state, copiedAt);
            if (now != before) Write(now);
            return state == "copied";
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            // Another Windows user who may not read the bills, or the PC is busy with this file: the next look tries again.
            return false;
        }
    }

    // Google Drive for desktop: a disk of its own ("Google Drive"), or a folder "My Drive" of the Windows user while the program runs.
    // The folder on the disk has a name in the language of Google Drive; "Shared drives" and hidden ones are not the owner's own.
    public static string? GoogleFolder(IEnumerable<(string Name, string Folder)> disks, string userFolder, bool running)
    {
        foreach (var disk in disks.Where(d => d.Name.Contains("Google Drive", StringComparison.OrdinalIgnoreCase)))
        {
            var folders = Directory.GetDirectories(disk.Folder).Where(f => !Path.GetFileName(f).StartsWith('.')).Order(StringComparer.Ordinal).ToList();
            var mine = folders.Find(f => Path.GetFileName(f) == "My Drive") ?? folders.Find(f => Path.GetFileName(f) != "Shared drives");
            if (mine is not null) return mine;
        }
        return running && Directory.Exists(userFolder) ? Directory.GetDirectories(userFolder, "My Drive*").Order(StringComparer.Ordinal).FirstOrDefault() : null;
    }

    // A folder for each PC, so two shops in one account never remove each other's backups.
    private static bool Copy(string backup, string folder)
    {
        try
        {
            var target = Path.Combine(folder, Folder, Environment.MachineName);
            Directory.CreateDirectory(target);
            var to = Path.Combine(target, Path.GetFileName(backup));
            File.Copy(backup, to + ".part", true);
            File.Move(to + ".part", to, true);
            foreach (var old in All(target).Skip(Keep)) File.Delete(old);
            return true;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            return false;
        }
    }

    private static IEnumerable<string> All(string folder) => Directory.Exists(folder)
        ? Directory.GetFiles(folder, "pos-*.dump").OrderByDescending(f => Path.GetFileName(f), StringComparer.Ordinal) : [];

    private Status? Read()
    {
        try
        {
            return File.Exists(_status) ? JsonSerializer.Deserialize<Status>(File.ReadAllText(_status), Json.Options) : null;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private void Write(Status status)
    {
        File.WriteAllText(_status + ".tmp", JsonSerializer.Serialize(status, Json.Options));
        File.Move(_status + ".tmp", _status, true);
    }
}
