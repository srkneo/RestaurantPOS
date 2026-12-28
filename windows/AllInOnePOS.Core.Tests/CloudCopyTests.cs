using System.Text.Json;
using AllInOnePOS.Core.Shop;
using Xunit;

namespace AllInOnePOS.Core.Tests;

// CLOUDBK1: the newest backup in the owner's own OneDrive or Google Drive folder.
public sealed class CloudCopyTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "cloudbk-" + Guid.NewGuid().ToString("N"));
    private readonly CloudCopy _copy;
    private DateTime _now = new(2026, 12, 27, 4, 0, 0, DateTimeKind.Utc);
    private string? _drive;

    public CloudCopyTests()
    {
        foreach (var folder in new[] { "home/update", "home/backups", "drive" }) Directory.CreateDirectory(In(folder));
        _drive = In("drive");
        _copy = new CloudCopy(In("home"), place => place == "google" ? _drive : null, () => _now);
    }

    public void Dispose() => Directory.Delete(_root, true);

    private string In(string name) => Path.Combine(_root, name);
    private void Choose(string place) => File.WriteAllText(In("home/update/backup-cloud"), place);
    private void Backup(string name, string text = "bills") => File.WriteAllText(In("home/backups/" + name), text);
    private string[] Copies()
    {
        var folder = Path.Combine(In("drive"), CloudCopy.Folder, Environment.MachineName);
        return Directory.Exists(folder) ? Directory.GetFiles(folder).Select(f => Path.GetFileName(f)!).Order(StringComparer.Ordinal).ToArray() : [];
    }
    private string? Status(string field) => JsonDocument.Parse(File.ReadAllText(In("home/update/backup-cloud-status.json"))).RootElement.TryGetProperty(field, out var text) ? text.GetString() : null;

    [Fact]
    public void The_newest_backup_is_copied_once()
    {
        Backup("pos-20261225-213000.dump", "old");
        Backup("pos-20261226-213000.dump", "new");
        Backup("before-3.2.5.dump");
        Choose("google");
        Assert.True(_copy.Check());
        Assert.Equal(["pos-20261226-213000.dump"], Copies());
        Assert.Equal("new", File.ReadAllText(Path.Combine(In("drive"), CloudCopy.Folder, Environment.MachineName, Copies()[0])));
        Assert.Equal(("google", "copied", "2026-12-27T04:00:00Z"), (Status("place"), Status("state"), Status("copiedAt")));
        Assert.False(_copy.Check());

        // The next night; and 14 stay.
        for (var i = 1; i <= 20; i++)
        {
            Backup($"pos-202701{i:00}-213000.dump");
            Assert.True(_copy.Check());
        }
        Assert.Equal((14, "pos-20270107-213000.dump"), (Copies().Length, Copies()[0]));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("none")]
    [InlineData("..")]
    [InlineData("dropbox")]
    public void Nothing_is_copied_that_was_not_chosen(string? choice)
    {
        Backup("pos-20261226-213000.dump");
        if (choice is not null) Choose(choice);
        Assert.False(_copy.Check());
        Assert.Empty(Copies());
        Assert.False(File.Exists(In("home/update/backup-cloud-status.json")));
    }

    [Fact]
    public void Without_a_backup_or_a_shop_there_is_nothing_to_do()
    {
        Choose("google");
        Assert.False(_copy.Check());
        Assert.False(new CloudCopy(In("nowhere"), _ => _drive).Check());
    }

    [Fact]
    public void A_missing_drive_is_said_and_the_copy_follows_when_it_is_there()
    {
        Backup("pos-20261226-213000.dump");
        Choose("onedrive");
        Assert.False(_copy.Check());
        Assert.Equal(("onedrive", "not-found", null), (Status("place"), Status("state"), Status("copiedAt")));
        Choose("google");
        Assert.True(_copy.Check());

        _drive = null;
        Backup("pos-20261227-213000.dump");
        Assert.False(_copy.Check());
        // The last good copy stays known.
        Assert.Equal(("not-found", "2026-12-27T04:00:00Z"), (Status("state"), Status("copiedAt")));
        _drive = In("drive");
        Assert.True(_copy.Check());
        Assert.Equal(2, Copies().Length);
    }

    [Fact]
    public void A_copy_that_fails_is_tried_again_after_ten_minutes()
    {
        Backup("pos-20261226-213000.dump");
        Choose("google");
        // A file where the folder should be: like a drive that takes nothing.
        File.WriteAllText(In("drive/" + CloudCopy.Folder), "x");
        Assert.False(_copy.Check());
        Assert.Equal("failed", Status("state"));
        File.Delete(In("drive/" + CloudCopy.Folder));
        _now = _now.AddMinutes(9);
        Assert.False(_copy.Check());
        _now = _now.AddMinutes(2);
        Assert.True(_copy.Check());
    }

    [Fact]
    public void A_damaged_status_file_is_written_new()
    {
        Backup("pos-20261226-213000.dump");
        Choose("google");
        File.WriteAllText(In("home/update/backup-cloud-status.json"), "{");
        Assert.True(_copy.Check());
        Assert.Equal("copied", Status("state"));
    }

    [Theory]
    [InlineData("Google Drive", "My Drive|Shared drives|.shortcut-targets-by-id", "My Drive")]
    [InlineData("shop@gmail.com - Google Drive", ".Encrypted|Shared drives|मेरी ड्राइव", "मेरी ड्राइव")]
    [InlineData("Google Drive", "Shared drives|.tmp", null)]
    [InlineData("WINDOWS", "My Drive", null)]
    public void The_disk_of_google_drive_is_found_by_its_name(string label, string folders, string? expected)
    {
        foreach (var folder in folders.Split('|')) Directory.CreateDirectory(In("g/" + folder));
        var found = CloudCopy.GoogleFolder([("DATA", In("drive")), (label, In("g"))], In("user"), running: true);
        Assert.Equal(expected, found is null ? null : Path.GetFileName(found));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void The_folder_of_google_drive_counts_only_while_it_runs(bool running)
    {
        Directory.CreateDirectory(In("user/My Drive"));
        Assert.Equal(running, CloudCopy.GoogleFolder([], In("user"), running) is not null);
    }
}
