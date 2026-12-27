using System;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Configuration;

namespace POSSystem.Platform
{
    public record BackupStatusDto(bool Available, string? CheckedAt, string? BackupAt, string? LastCopiedAt, string? Target,
        string? Result, string? Message, bool Warning, bool Requested, int? EveryDays = null);

    public record BackupEveryRequest(int Days);

    // The app's side of backups on a shop PC. deploy/copy-backup.sh copies each nightly backup to a USB disk or NAS and
    // writes update/backup-status.json; "Back up now" leaves update/backup-request for it.
    public class ShopBackups
    {
        // BKEVERY1 (owner, 26 Dec 2026): the admin of a Windows shop PC chooses every day, 2 days, week or month (30 days).
        public static readonly int[] Choices = [1, 2, 7, 30];
        private const string EveryFile = "backup-every";
        private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

        private sealed record FileStatus(string? CheckedAt, string? BackupAt, string? LastCopiedAt, string? Target, string? Result, string? Message);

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
            var path = Path.Combine(Folder, EveryFile);
            File.WriteAllText(path + ".tmp", days.ToString(CultureInfo.InvariantCulture), new UTF8Encoding(false));
            File.Move(path + ".tmp", path, overwrite: true);
            return Describe();
        }

        public BackupStatusDto Describe()
        {
            int? every = CanChoose ? EveryDays(_config) : null;
            if (!Available) return new BackupStatusDto(false, null, null, null, null, null, null, false, false);
            var requested = File.Exists(Path.Combine(Folder, "backup-request"));
            var s = Read();
            // Nothing written yet: the copy script has not run once, so there is nothing to warn about.
            if (s is null) return new BackupStatusDto(true, null, null, null, null, null, null, false, requested, every);
            var warning = TooOld(s.BackupAt) || TooOld(s.LastCopiedAt);
            return new BackupStatusDto(true, Blank(s.CheckedAt), Blank(s.BackupAt), Blank(s.LastCopiedAt), Blank(s.Target),
                Blank(s.Result), Blank(s.Message), warning, requested, every);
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
            if (string.IsNullOrWhiteSpace(isoTime)) return true;
            if (!DateTime.TryParse(isoTime, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var at)) return true;
            return _time.GetUtcNow().UtcDateTime - at > WarnAfter;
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
