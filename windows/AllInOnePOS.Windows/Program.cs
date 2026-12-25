using System.Reflection;
using AllInOnePOS.Core;
using Microsoft.Web.WebView2.Core;

namespace AllInOnePOS.Shell;

internal static class Program
{
    public static string Version { get; } = Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "0.0.0";

    [STAThread]
    private static void Main()
    {
        ApplicationConfiguration.Initialize();
        var edition = Edition.Parse(ReadText(Edition.File)).At(ReadText(Path.Combine("..", "..", Edition.AddressFile)));
        var folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), edition.Folder);

        // One window for each edition: a second click on the shortcut brings the first one to the front.
        using var only = new SingleApp(edition.Folder);
        if (!only.IsFirst)
        {
            only.ShowFirst();
            return;
        }

        var settings = AppSettings.Load(Path.Combine(folder, "settings.json"));
        var language = Texts.Language(settings.Language, System.Globalization.CultureInfo.CurrentUICulture.Name);
        if (!HasWebView())
        {
            MessageBox.Show(Texts.Get("noWebView", language), edition.Name, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }

        using var window = new MainForm(edition, settings, folder);
        only.OnShow = () => window.BeginInvoke(window.BringForward);
        Application.Run(window);
    }

    private static string? ReadText(string name)
    {
        var file = Path.Combine(AppContext.BaseDirectory, name);
        return File.Exists(file) ? File.ReadAllText(file) : null;
    }

    private static bool HasWebView()
    {
        try
        {
            return !string.IsNullOrEmpty(CoreWebView2Environment.GetAvailableBrowserVersionString());
        }
        catch (WebView2RuntimeNotFoundException)
        {
            return false;
        }
    }
}
