using AllInOnePOS.Core;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace AllInOnePOS.Shell;

// A second window of the POS (print window, customer screen). It has no bridge to this PC: only the main window prints.
internal sealed class ChildForm : Form
{
    private readonly WebView2 _web = new() { Dock = DockStyle.Fill };
    private readonly CoreWebView2Environment _environment;
    private readonly string _server;
    private readonly Action<string> _openOutside;

    public ChildForm(Form main, CoreWebView2Environment environment, string server, Action<string> openOutside)
    {
        (_environment, _server, _openOutside) = (environment, server, openOutside);
        Text = main.Text;
        Icon = main.Icon;
        Size = new Size(900, 700);
        StartPosition = FormStartPosition.CenterScreen;
        Controls.Add(_web);
    }

    public async Task Take(CoreWebView2NewWindowRequestedEventArgs request, CoreWebView2Deferral wait)
    {
        try
        {
            await _web.EnsureCoreWebView2Async(_environment);
            var core = _web.CoreWebView2;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.WindowCloseRequested += (_, _) => Close();
            core.DocumentTitleChanged += (_, _) => Text = core.DocumentTitle;
            core.NavigationStarting += (_, a) =>
            {
                if (LinkPolicy.Of(a.Uri, _server) == LinkPlace.Here) return;
                a.Cancel = true;
                _openOutside(a.Uri);
            };
            core.NewWindowRequested += (_, a) => { a.Handled = true; _openOutside(a.Uri); };
            request.NewWindow = core;
        }
        finally
        {
            wait.Complete();
        }
    }
}
