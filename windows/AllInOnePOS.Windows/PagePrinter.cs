using System.Globalization;
using AllInOnePOS.Core;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace AllInOnePOS.Shell;

// WIN1b: prints a page through a printer's own Windows driver without a print window (an office printer, or a receipt
// printer that does not understand ESC/POS). The page is loaded in a small web view that nobody sees.
internal sealed class PagePrinter(Control owner, CoreWebView2Environment environment) : IDisposable
{
    private WebView2? _page;

    public async Task Print(string printer, string html, double widthMm, bool receipt)
    {
        var core = await Page();
        var loaded = new TaskCompletionSource<bool>();
        void Done(object? sender, CoreWebView2NavigationCompletedEventArgs e) => loaded.TrySetResult(e.IsSuccess);
        core.NavigationCompleted += Done;
        try
        {
            core.NavigateToString(html);
            if (!await loaded.Task.WaitAsync(TimeSpan.FromSeconds(15))) throw new PrintException(PrintMessage.Failed, "The page to print did not load");
        }
        finally
        {
            core.NavigationCompleted -= Done;
        }

        var settings = environment.CreatePrintSettings();
        settings.PrinterName = printer;
        settings.ShouldPrintBackgrounds = true;
        settings.ShouldPrintHeaderAndFooter = false;
        if (receipt)
        {
            var height = await core.ExecuteScriptAsync("document.documentElement.scrollHeight");
            settings.MediaSize = CoreWebView2PrintMediaSize.Custom;
            settings.PageWidth = RollPaper.WidthInches(widthMm);
            settings.PageHeight = RollPaper.HeightInches(double.TryParse(height, CultureInfo.InvariantCulture, out var pixels) ? pixels : 0, widthMm);
            settings.MarginTop = settings.MarginBottom = settings.MarginLeft = settings.MarginRight = 0;
        }
        // A printer driver that asks something in a hidden window would never answer.
        var result = await core.PrintAsync(settings).WaitAsync(TimeSpan.FromSeconds(25));
        if (result == CoreWebView2PrintStatus.PrinterUnavailable) throw new PrintException(PrintMessage.Offline, "The printer is not available");
        if (result != CoreWebView2PrintStatus.Succeeded) throw new PrintException(PrintMessage.Failed, "Windows could not print the page");
    }

    private async Task<CoreWebView2> Page()
    {
        if (_page is null)
        {
            _page = new WebView2 { Size = new Size(400, 600), Location = new Point(-2000, 0), TabStop = false };
            owner.Controls.Add(_page);
            await _page.EnsureCoreWebView2Async(environment);
            _page.CoreWebView2.Settings.IsScriptEnabled = false;
            _page.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
            _page.CoreWebView2.NewWindowRequested += (_, a) => a.Handled = true;
        }
        return _page.CoreWebView2;
    }

    public void Dispose() => _page?.Dispose();
}
