using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // WIN2b: the nightly backup of a Windows shop PC and its copy on the USB disk, with a played clock, disk and pg_dump.
    public sealed class ShopBackupWorkerTests : IDisposable
    {
        private sealed class Clock : TimeProvider
        {
            public DateTimeOffset Now = new(2026, 12, 22, 5, 0, 0, TimeSpan.Zero);
            public override DateTimeOffset GetUtcNow() => Now;
            public override TimeZoneInfo LocalTimeZone => TimeZoneInfo.CreateCustomTimeZone("IST", TimeSpan.FromMinutes(330), "IST", "IST");
        }

        private readonly string _root = Path.Combine(Path.GetTempPath(), "win2b-" + Guid.NewGuid().ToString("N"));
        private readonly Clock _clock = new();
        private readonly ShopBackupWorker _worker;
        private bool _disk = true;
        private string _data = "bills";

        public ShopBackupWorkerTests()
        {
            Directory.CreateDirectory(In("usb"));
            Directory.CreateDirectory(In("update"));
            var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Shop:Backups"] = In("backups"), ["Updates:Folder"] = In("update")
            }).Build();
            _worker = new ShopBackupWorker(config, _clock, NullLogger<ShopBackupWorker>.Instance)
            {
                Disks = () => _disk ? [("WINDOWS", _root), ("posbackup", In("usb"))] : [("WINDOWS", _root)],
                Dump = (file, _) => _data == "error" ? throw new InvalidOperationException("no database") : File.WriteAllTextAsync(file, _data)
            };
        }

        public void Dispose() => Directory.Delete(_root, true);

        private string In(string name) => Path.Combine(_root, name);
        private string[] Backups(string folder) => Directory.Exists(folder) ? Directory.GetFiles(folder).Select(f => Path.GetFileName(f)).Order().ToArray() : [];
        private JsonElement Status => JsonDocument.Parse(File.ReadAllText(Path.Combine(In("update"), "backup-status.json"))).RootElement;
        private string Text(string field) => Status.GetProperty(field).GetString()!;

        [Fact]
        public async Task WIN2b_Backs_Up_Once_A_Night_And_Copies_To_The_Usb_Disk()
        {
            // 10:30 in India and no backup yet: made at once.
            Assert.True(await _worker.CheckAsync(CancellationToken.None));
            Assert.Equal(["pos-20261222-050000.dump"], Backups(In("backups")));
            Assert.Equal(["pos-20261222-050000.dump"], Backups(Path.Combine(In("usb"), "pos-backups")));
            Assert.Equal(("copied", "USB disk", "2026-12-22T05:00:00Z"), (Text("result"), Text("target"), Text("lastCopiedAt")));

            // The rest of the day nothing; after 03:00 in India (21:30 UTC) the next one.
            _clock.Now = new DateTimeOffset(2026, 12, 22, 21, 29, 0, TimeSpan.Zero);
            Assert.False(await _worker.CheckAsync(CancellationToken.None));
            _clock.Now = _clock.Now.AddMinutes(2);
            Assert.True(await _worker.CheckAsync(CancellationToken.None));
            Assert.Equal(2, Backups(In("backups")).Length);
        }

        // BKEVERY1: every day, 2 days, week or month; anything else in the file means every day.
        [Theory]
        [InlineData("1", 1)]
        [InlineData("2", 2)]
        [InlineData("7", 7)]
        [InlineData("30", 30)]
        [InlineData("0", 1)]
        [InlineData("365", 1)]
        [InlineData("never", 1)]
        public async Task BKEVERY1_Backs_Up_As_Often_As_Chosen(string chosen, int days)
        {
            _clock.Now = new DateTimeOffset(2026, 12, 22, 21, 31, 0, TimeSpan.Zero); // 03:01 in India
            File.WriteAllText(Path.Combine(In("update"), "backup-every"), chosen);
            Assert.True(await _worker.CheckAsync(CancellationToken.None));
            var first = _clock.Now;
            for (var night = 1; night < days; night++)
            {
                _clock.Now = first.AddDays(night);
                Assert.False(await _worker.CheckAsync(CancellationToken.None));
            }
            _clock.Now = first.AddDays(days).AddMinutes(-3);
            Assert.False(await _worker.CheckAsync(CancellationToken.None));
            _clock.Now = first.AddDays(days);
            Assert.True(await _worker.CheckAsync(CancellationToken.None));

            // Switched off for a long time: made as soon as it is on; and Back up now does not wait for the day.
            _clock.Now = first.AddDays(days * 3).AddHours(6);
            Assert.True(await _worker.CheckAsync(CancellationToken.None));
            File.WriteAllText(Path.Combine(In("update"), "backup-request"), "now");
            _clock.Now = _clock.Now.AddMinutes(1);
            Assert.True(await _worker.CheckAsync(CancellationToken.None));
        }

        [Fact]
        public async Task WIN2b_Back_Up_Now_Works_Any_Time()
        {
            await _worker.CheckAsync(CancellationToken.None);
            _clock.Now = _clock.Now.AddMinutes(10);
            File.WriteAllText(Path.Combine(In("update"), "backup-request"), "now");
            Assert.True(await _worker.CheckAsync(CancellationToken.None));
            Assert.False(File.Exists(Path.Combine(In("update"), "backup-request")));
            Assert.Equal(2, Backups(In("backups")).Length);
            Assert.False(await _worker.CheckAsync(CancellationToken.None));
        }

        // BKBAR1: the page shows the moving bar while the request is there; a failed backup does not leave it there for ever.
        [Theory]
        [InlineData(true)]
        [InlineData(false)]
        public async Task BKBAR1_The_Request_Stays_Until_The_Backup_Is_Done(bool works)
        {
            var request = Path.Combine(In("update"), "backup-request");
            File.WriteAllText(request, "now");
            var seen = false;
            _worker.Dump = async (file, ct) =>
            {
                seen = File.Exists(request);
                if (!works) throw new InvalidOperationException("no");
                await File.WriteAllTextAsync(file, "bills", ct);
            };
            Assert.True(await _worker.CheckAsync(CancellationToken.None));
            Assert.True(seen);
            Assert.False(File.Exists(request));
            Assert.Equal(works ? "copied" : "failed", Text("result"));
        }

        [Fact]
        public async Task WIN2b_Keeps_Seven_Here_And_Fourteen_On_The_Disk()
        {
            for (var day = 0; day < 20; day++)
            {
                await _worker.CheckAsync(CancellationToken.None);
                _clock.Now = _clock.Now.AddDays(1);
            }
            Assert.Equal(7, Backups(In("backups")).Length);
            var disk = Backups(Path.Combine(In("usb"), "pos-backups"));
            Assert.Equal((14, "pos-20270110-050000.dump"), (disk.Length, disk[^1]));
        }

        [Fact]
        public async Task WIN2b_Without_The_Disk_The_Last_Copy_Stays_Known()
        {
            await _worker.CheckAsync(CancellationToken.None);
            _disk = false;
            _clock.Now = _clock.Now.AddDays(1);
            await _worker.CheckAsync(CancellationToken.None);
            Assert.Equal(("no-disk", "2026-12-22T05:00:00Z", "2026-12-23T05:00:00Z"), (Text("result"), Text("lastCopiedAt"), Text("backupAt")));
            Assert.Contains("POSBACKUP", Text("message"));
        }

        [Theory]
        [InlineData("error")]
        [InlineData("")]
        public async Task WIN2b_A_Failed_Backup_Is_Told_And_Leaves_No_Half_File(string data)
        {
            await _worker.CheckAsync(CancellationToken.None);
            _data = data;
            _clock.Now = _clock.Now.AddDays(1);
            Assert.True(await _worker.CheckAsync(CancellationToken.None));
            Assert.Equal("failed", Text("result"));
            Assert.Equal("2026-12-22T05:00:00Z", Text("backupAt"));
            Assert.Equal(["pos-20261222-050000.dump"], Backups(In("backups")));

            // Not every 2 minutes again, but after an hour, or at once when the owner asks.
            _data = "bills";
            _clock.Now = _clock.Now.AddMinutes(2);
            Assert.False(await _worker.CheckAsync(CancellationToken.None));
            _clock.Now = _clock.Now.AddHours(1);
            Assert.True(await _worker.CheckAsync(CancellationToken.None));
            Assert.Equal("copied", Text("result"));
        }
    }
}
