using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Npgsql;

namespace POSSystem.Platform
{
    // WIN2b: backups on a Windows shop PC (Shop:Backups), made by the server itself; on a Docker shop PC deploy/backup.sh and
    // copy-backup.sh do this. Every night at 03:00 (or every 2 days, week or month: ShopBackups.EveryDays), or as soon as the PC is
    // on again, and a few seconds after "Back up now". The last 7 stay on the PC; each backup is copied to the USB disk named POSBACKUP (or Shop:BackupCopy, a folder), which
    // keeps 14. The Licence page and the yellow bar read the same backup-status.json as before.
    public sealed class ShopBackupWorker : BackgroundService
    {
        public const string DiskName = "POSBACKUP";
        private const int KeepHere = 7;
        private const int KeepOnDisk = 14;
        private static readonly TimeSpan Every = TimeSpan.FromSeconds(5);
        private static readonly TimeSpan Night = TimeSpan.FromHours(3);
        private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

        private static readonly TimeSpan TryAgain = TimeSpan.FromHours(1);

        private readonly IConfiguration _config;
        private readonly TimeProvider _time;
        private readonly ILogger<ShopBackupWorker> _logger;
        private DateTimeOffset _failed = DateTimeOffset.MinValue;

        public ShopBackupWorker(IConfiguration config, TimeProvider time, ILogger<ShopBackupWorker> logger)
        {
            _config = config;
            _time = time;
            _logger = logger;
        }

        // For tests: the disks of this PC (name, folder), and what makes the backup file.
        public Func<IEnumerable<(string Name, string Folder)>> Disks { get; set; } = ReadyDisks;
        public Func<string, CancellationToken, Task>? Dump { get; set; }

        private string? Folder => _config["Shop:Backups"];
        private string Status => Path.Combine(ShopUpdates.FolderOf(_config), "backup-status.json");
        private string Request => Path.Combine(ShopUpdates.FolderOf(_config), "backup-request");

        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            if (string.IsNullOrWhiteSpace(Folder)) return;
            using var timer = new PeriodicTimer(Every, _time);
            try
            {
                while (await timer.WaitForNextTickAsync(stoppingToken)) await CheckAsync(stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                // The server stops.
            }
        }

        // One check: a backup when it was asked for or when the chosen number of nights has none yet.
        public async Task<bool> CheckAsync(CancellationToken ct)
        {
            if (!File.Exists(Request))
            {
                if (Newest(Folder!) is { } last && File.GetLastWriteTimeUtc(last) >= LastNightUtc().AddDays(1 - ShopBackups.EveryDays(_config))) return false;
                if (_time.GetUtcNow() - _failed < TryAgain) return false;
            }
            // BKBAR1: the request stays until the work is done, so that the page can show that it is running.
            try
            {
                await BackUpAsync(ct);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or InvalidOperationException or System.ComponentModel.Win32Exception)
            {
                _failed = _time.GetUtcNow();
                _logger.LogError(e, "The backup of this shop PC failed");
                Write("failed", Newest(Folder!), "", "The backup failed. Contact support.", copied: false);
            }
            finally
            {
                File.Delete(Request);
            }
            return true;
        }

        private DateTime LastNightUtc()
        {
            var now = _time.GetLocalNow();
            var night = now.Date + Night;
            if (night > now.DateTime) night = night.AddDays(-1);
            return new DateTimeOffset(night, _time.LocalTimeZone.GetUtcOffset(night)).UtcDateTime;
        }

        private static IEnumerable<string> All(string folder) => Directory.Exists(folder)
            ? Directory.GetFiles(folder, "pos-*.dump").OrderByDescending(f => Path.GetFileName(f), StringComparer.Ordinal) : [];

        private static string? Newest(string folder) => All(folder).FirstOrDefault();

        private async Task BackUpAsync(CancellationToken ct)
        {
            Directory.CreateDirectory(Folder!);
            var file = Path.Combine(Folder!, $"pos-{_time.GetUtcNow():yyyyMMdd-HHmmss}.dump");
            var part = file + ".part";
            try
            {
                await (Dump ?? PgDumpAsync)(part, ct);
                if (!File.Exists(part) || new FileInfo(part).Length == 0) throw new InvalidOperationException("The backup file is empty");
                File.Move(part, file, true);
            }
            finally
            {
                File.Delete(part);
            }
            File.SetLastWriteTimeUtc(file, _time.GetUtcNow().UtcDateTime);
            foreach (var old in All(Folder!).Skip(KeepHere)) File.Delete(old);
            Copy(file);
        }

        private void Copy(string file)
        {
            var disk = Disks().Where(d => string.Equals(d.Name, DiskName, StringComparison.OrdinalIgnoreCase)).Select(d => d.Folder).FirstOrDefault();
            var chosen = _config["Shop:BackupCopy"];
            var (target, where) = disk is not null ? (Path.Combine(disk, "pos-backups"), "USB disk")
                : !string.IsNullOrWhiteSpace(chosen) && Directory.Exists(chosen) ? (chosen, "backup folder") : ("", "");
            if (target.Length == 0)
            {
                Write("no-disk", file, "", $"No backup disk found. Plug in the USB disk named {DiskName}.", copied: false);
                return;
            }
            var to = Path.Combine(target, Path.GetFileName(file));
            try
            {
                Directory.CreateDirectory(target);
                File.Copy(file, to + ".part", true);
                File.Move(to + ".part", to, true);
                foreach (var old in All(target).Skip(KeepOnDisk)) File.Delete(old);
                Write("copied", file, where, $"Copied {Path.GetFileName(file)} to the {where}.", copied: true);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                _logger.LogWarning(e, "The backup could not be copied to the {Where}", where);
                Write("failed", file, where, $"Could not copy to the {where}. Is it full or write-protected?", copied: false);
            }
        }

        private static IEnumerable<(string, string)> ReadyDisks()
        {
            foreach (var drive in DriveInfo.GetDrives())
            {
                string? name = null;
                try
                {
                    if (drive.IsReady) name = drive.VolumeLabel;
                }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException)
                {
                    // A disk that was just taken out.
                }
                if (name is not null) yield return (name, drive.RootDirectory.FullName);
            }
        }

        // The last good copy stays in the file until there is a newer one, so the owner is warned when copies stop.
        private void Write(string result, string? backup, string target, string message, bool copied)
        {
            var now = Text(_time.GetUtcNow().UtcDateTime);
            var before = "";
            try
            {
                if (File.Exists(Status)) before = JsonDocument.Parse(File.ReadAllText(Status)).RootElement.GetProperty("lastCopiedAt").GetString() ?? "";
            }
            catch (Exception e) when (e is JsonException or KeyNotFoundException or InvalidOperationException)
            {
                // Written new below.
            }
            var text = JsonSerializer.Serialize(new
            {
                checkedAt = now,
                backupAt = backup is null ? "" : Text(File.GetLastWriteTimeUtc(backup)),
                lastCopiedAt = copied ? now : before,
                target,
                result,
                message
            }, Json);
            Directory.CreateDirectory(Path.GetDirectoryName(Status)!);
            File.WriteAllText(Status + ".tmp", text, new UTF8Encoding(false));
            File.Move(Status + ".tmp", Status, true);
        }

        private static string Text(DateTime utc) => utc.ToString("yyyy-MM-ddTHH:mm:ssZ", System.Globalization.CultureInfo.InvariantCulture);

        private async Task PgDumpAsync(string file, CancellationToken ct)
        {
            var db = new NpgsqlConnectionStringBuilder(_config["ConnectionStrings:DefaultConnection"]);
            var tool = Path.Combine(Path.GetFullPath(_config["Shop:PgBin"] ?? "", AppContext.BaseDirectory), OperatingSystem.IsWindows() ? "pg_dump.exe" : "pg_dump");
            var start = new ProcessStartInfo(tool, ["-h", db.Host!, "-p", db.Port.ToString(System.Globalization.CultureInfo.InvariantCulture), "-U", db.Username!, "-d", db.Database!, "-Fc", "-f", file])
            {
                UseShellExecute = false, CreateNoWindow = true, RedirectStandardError = true
            };
            start.Environment["PGPASSWORD"] = db.Password;
            using var process = Process.Start(start) ?? throw new InvalidOperationException("pg_dump did not start");
            var error = await process.StandardError.ReadToEndAsync(ct);
            await process.WaitForExitAsync(ct);
            if (process.ExitCode != 0) throw new InvalidOperationException("pg_dump failed: " + error.Trim());
        }
    }
}
