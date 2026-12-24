using AllInOnePOS.Core;
using Microsoft.Win32;

namespace AllInOnePOS.Shell;

// Start with Windows, for this Windows user only (no administrator needed).
internal static class AutoStart
{
    private const string Run = @"Software\Microsoft\Windows\CurrentVersion\Run";

    public static void Set(Edition edition, bool on)
    {
        try
        {
            using var key = Registry.CurrentUser.CreateSubKey(Run);
            if (on) key.SetValue(edition.Folder, $"\"{Environment.ProcessPath}\"");
            else key.DeleteValue(edition.Folder, false);
        }
        catch (Exception e) when (e is UnauthorizedAccessException or IOException or System.Security.SecurityException)
        {
            // A locked-down PC: the app works, it only has to be opened by hand.
        }
    }
}
