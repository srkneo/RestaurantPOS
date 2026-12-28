using System.Diagnostics;
using AllInOnePOS.Core.Shop;
using Microsoft.Win32;

namespace AllInOnePOS.Shell;

// CLOUDBK1: where OneDrive and Google Drive keep their files for this Windows user. Null: not there, or nobody is signed in to it.
internal static class CloudFolders
{
    public static string? Find(string place)
    {
        try
        {
            return place == "onedrive" ? OneDrive() : Google();
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Security.SecurityException)
        {
            return null;
        }
    }

    // The folder OneDrive exists on every PC; only a signed-in account has it in the registry.
    private static string? OneDrive()
    {
        using var accounts = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\OneDrive\Accounts");
        foreach (var name in accounts?.GetSubKeyNames().OrderByDescending(n => n == "Personal").ToArray() ?? [])
        {
            using var account = accounts!.OpenSubKey(name);
            if (account?.GetValue("UserFolder") is string folder && Directory.Exists(folder)) return folder;
        }
        return null;
    }

    private static string? Google()
    {
        var running = Process.GetProcessesByName("GoogleDriveFS");
        foreach (var one in running) one.Dispose();
        return CloudCopy.GoogleFolder(Disks(), Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), running.Length > 0);
    }

    private static List<(string, string)> Disks()
    {
        var disks = new List<(string, string)>();
        foreach (var drive in DriveInfo.GetDrives())
        {
            try
            {
                if (drive.IsReady) disks.Add((drive.VolumeLabel, drive.RootDirectory.FullName));
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                // A disk that was just taken out.
            }
        }
        return disks;
    }
}
