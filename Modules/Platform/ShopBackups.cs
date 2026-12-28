using System;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Configuration;

namespace POSSystem.Platform
{
    public record BackupStatusDto(bool Available, string? CheckedAt, string? BackupAt, string? LastCopiedAt, string? Target,
        string? Result, string? Message, bool Warning, bool Requested, int? EveryDays = null,
        string? Cloud = null, string? CloudState = null, string? CloudCopiedAt = null);

    public record BackupEveryRequest(int Days);
    public record BackupCloudRequest(string? Place);

    // The app's side of backups on a shop PC. deploy/copy-backup.sh copies each nightly backup to a USB disk or NAS and
    // writes update/backup-status.json; "Back up now" leaves update/backup-request for it.
    public class ShopBackups
    {
        // BKEVERY1 (owner, 26 Dec 2026): the admin of a Windows shop PC chooses every day, 2 days, week or month (30 days).
        public static readonly int[] Choices = [1, 2, 7, 30];
        private const string EveryFile = "backup-every";
        // CLOUDBK1 (owner, 27 Dec 2026): the owner's own OneDrive or Google Drive in place of, or beside, the USB disk. The server cannot
        // see the drives of a Windows user, so the POS window copies (windows/AllInOnePOS.Core/Shop/CloudCopy.cs) and writes what came out of it.
        public static readonly string[] CloudPlaces = ["none", "onedrive", "google"];
        private const string CloudFile = "backup-cloud";
        private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

        private sealed record FileStatus(string? CheckedAt, string? BackupAt, string? LastCopiedAt, string? Target, string? Result, string? Message);

        private sealed record CloudStatus(string? Place, string? File, string? State, string? CopiedAt);

        private readonly IConfiguration _config;
        private readonly LicenceService _licence;
        private readonly TimeProvider _time;

        public ShopBackups(IConfiguration config, LicenceService licence, TimeProvider time)
        {
            _config = config;
            _licence = licence;
            _time = time;
        }

        private string Folder => ShopUpdates.FolderOf(_config);

        public bool Available => _licence.Required && Directory.Exists(Folder);

        // The owner is warned when the newest backup, or the newest copy off the PC, is a day later than it should be.
        public TimeSpan WarnAfter => TimeSpan.FromDays(EveryDays(_config) + 1);

        // On a Docker shop PC the script makes a backup every night; only the worker of a Windows shop PC reads the choice.
        private bool CanChoose => !string.IsNullOrWhiteSpace(_config["Shop:Backups"]);

        // A missing or unreadable choice means every day.
        public static int EveryDays(IConfiguration config)
        {
            if (string.IsNullOrWhiteSpace(config["Shop:Backups"])) return 1;
            try
            {
                var file = Path.Combine(ShopUpdates.FolderOf(config), EveryFile);
                return File.Exists(file) && int.TryParse(File.ReadAllText(file).Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out var days)
                    && Array.IndexOf(Choices, days) >= 0 ? days : 1;
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                return 1;
            }
        }

        public BackupStatusDto SetEvery(int days)
        {
            if (!Available || !CanChoose) throw new ArgumentException("Backups from here work only on a shop PC.");
            if (Array.IndexOf(Choices, days) < 0) throw new ArgumentException("Choose every day, every 2 days, every week or every month.");
            Save(EveryFile, days.ToString(CultureInfo.InvariantCulture));
            return Describe();
        }

        public BackupStatusDto SetCloud(string? place)
        {
            if (!Available || !CanChoose) throw new ArgumentException("Backups from here work only on a shop PC.");
            if (Array.IndexOf(CloudPlaces, place) < 0) throw new ArgumentException("Choose OneDrive, Google Drive or only the USB disk.");
            Save(CloudFile, place!);
            return Describe();
        }

        private void Save(string name, string text)
        {
            var path = Path.Combine(Folder, name);
            File.WriteAllText(path + ".tmp", text, new UTF8Encoding(false));
            File.Move(path + ".tmp", path, overwrite: true);
        }

        // The chosen place, how the copy of the newest backup went ("waiting" until the POS window has looked), and the last good copy there.
        private (string? Place, string? State, string? CopiedAt) Cloud()
        {
            if (!CanChoose) return (null, null, null);
            try
            {
                var file = Path.Combine(Folder, CloudFile);
                var place = File.Exists(file) ? File.ReadAllText(file).Trim() : "none";
                if (place == "none" || Array.IndexOf(CloudPlaces, place) < 0) return ("none", null, null);
                var status = Path.Combine(Folder, CloudFile + "-status.json");
                var s = File.Exists(status) ? JsonSerializer.Deserialize<CloudStatus>(File.ReadAllText(status), Json) : null;
                if (s?.Place != place) return (place, "waiting", null);
                var backups = _config["Shop:Backups"]!;
                var newest = Directory.Exists(backups) ? Directory.GetFiles(backups, "pos-*.dump").Select(Path.GetFileName).Max(StringComparer.Ordinal) : null;
                return (place, newest is null || s.File == newest ? s.State : "waiting", Blank(s.CopiedAt));
            }
            catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException)
            {
                return ("none", null, null);
            }
        }

        private static DateTime? Time(string? isoTime) =>
            DateTime.TryParse(isoTime, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var at) ? at : null;

        public BackupStatusDto Describe()
        {
            int? every = CanChoose ? EveryDays(_config) : null;
            if (!Available) return new BackupStatusDto(false, null, null, null, null, null, null, false, false);
            var requested = File.Exists(Path.Combine(Folder, "backup-request"));
            var s = Read();
            var (place, state, cloudAt) = Cloud();
            // Nothing written yet: the copy script has not run once, so there is nothing to warn about.
            if (s is null) return new BackupStatusDto(true, null, null, null, null, null, null, false, requested, every, place, state, cloudAt);
            // A copy in the cloud folder is a copy off this PC like the one on the USB disk; then the missing disk is no news.
            var inCloud = Time(cloudAt) is { } cloud && !(Time(s.LastCopiedAt) > cloud);
            var copiedAt = inCloud ? cloudAt : s.LastCopiedAt;
            var warning = TooOld(s.BackupAt) || TooOld(copiedAt);
            var message = s.Result == "no-disk" && place is "onedrive" or "google" ? null : s.Message;
            return new BackupStatusDto(true, Blank(s.CheckedAt), Blank(s.BackupAt), Blank(copiedAt), Blank(s.Target),
                Blank(s.Result), Blank(message), warning, requested, every, place, state, cloudAt);
        }

        // "Back up now": the copy script looks for this file every 2 minutes, makes a fresh backup and copies it.
        public BackupStatusDto RequestNow()
        {
            if (!Available) throw new ArgumentException("Backups from here work only on a shop PC.");
            var path = Path.Combine(Folder, "backup-request");
            File.WriteAllText(path + ".tmp", DateTime.UtcNow.ToString("o") + "\n", new UTF8Encoding(false));
            File.Move(path + ".tmp", path, overwrite: true);
            return Describe();
        }

        private bool TooOld(string? isoTime)
        {
            return Time(isoTime) is not { } at || _time.GetUtcNow().UtcDateTime - at > WarnAfter;
        }

        private static string? Blank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value;

        private FileStatus? Read()
        {
            var file = Path.Combine(Folder, "backup-status.json");
            try
            {
                return File.Exists(file) ? JsonSerializer.Deserialize<FileStatus>(File.ReadAllText(file), Json) : null;
            }
            catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException)
            {
                return null;
            }
        }
    }
}
