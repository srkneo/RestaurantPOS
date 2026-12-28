using System.Diagnostics;
using System.Globalization;
using AllInOnePOS.Core;
using AllInOnePOS.Core.Shop;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace AllInOnePOS.Shell;

// The window: the web app of the POS server, without a browser bar. No screen, price or rule of the POS lives here; a fix in
// the web app is in this window as soon as the server has it.
internal sealed class MainForm : Form
{
    private const int RetrySeconds = 5;

    private readonly Edition _edition;
    private readonly string _folder;
    private readonly WebView2 _web = new() { Dock = DockStyle.Fill };
    private readonly NotifyIcon _tray = new();
    private readonly System.Windows.Forms.Timer _retry = new() { Interval = RetrySeconds * 1000 };
    private AppSettings _settings;
    private string? _pageScript;
    private PrintBridge? _prints;
    private readonly Updater _updater;
    private readonly HttpClient _probe = new() { Timeout = TimeSpan.FromSeconds(4) };
    private UpdateForm? _update;
    private System.Threading.Timer? _cloud;
    private bool _looked;
    private bool _offline;
    private FormWindowState _before = FormWindowState.Maximized;

    public MainForm(Edition edition, AppSettings settings, string folder)
    {
        (_edition, _settings, _folder) = (edition, settings, folder);
        _updater = new Updater(edition, folder);
        Text = edition.Name;
        Icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath!);
        BackColor = Color.FromArgb(244, 247, 245);
        MinimumSize = new Size(360, 480);
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(1200, 760);
        WindowState = FormWindowState.Maximized;
        Controls.Add(_web);
        _retry.Tick += async (_, _) => await TryAgain();
        _web.KeyDown += OnKey;
        BuildTray();
        if (settings.FullScreen) SetFullScreen(true);
        AutoStart.Set(edition, settings.StartWithWindows);
        if (edition.Shop) _cloud = CloudBackups();
    }

    // CLOUDBK1: looks for a new backup every 20 seconds, away from the window, and never twice at the same time.
    private static System.Threading.Timer CloudBackups()
    {
        var copy = new CloudCopy(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "AllInOnePOS"), CloudFolders.Find);
        return new System.Threading.Timer(_ =>
        {
            if (!Monitor.TryEnter(copy)) return;
            try
            {
                copy.Check();
            }
            finally
            {
                Monitor.Exit(copy);
            }
        }, null, TimeSpan.FromSeconds(20), TimeSpan.FromSeconds(20));
    }

    private string Language => Texts.Language(_settings.Language, CultureInfo.CurrentUICulture.Name);
    private string Server => _settings.ServerFor(_edition);
    private string T(string key, params object[] values) => Texts.Get(key, Language, values);

    protected override async void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        try
        {
            await StartWeb();
        }
        catch (Exception problem) when (problem is System.Runtime.InteropServices.COMException or WebView2RuntimeNotFoundException or IOException or UnauthorizedAccessException)
        {
            // WebView2 is there but does not start (a broken Windows update, no room on the disk).
            MessageBox.Show(this, T("webFailed", problem.Message), Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            Close();
        }
    }

    private async Task StartWeb()
    {
        // The sign-in, saved settings and offline orders live in this folder, one for each edition.
        var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(_folder, "web"));
        await _web.EnsureCoreWebView2Async(environment);
        var core = _web.CoreWebView2;
        var s = core.Settings;
        s.UserAgent = PageScript.UserAgent(s.UserAgent, _edition, Program.Version);
        s.IsStatusBarEnabled = false;
        s.AreDevToolsEnabled = false;
        s.IsPasswordAutosaveEnabled = false;
        s.IsGeneralAutofillEnabled = false;
        s.IsSwipeNavigationEnabled = false;
        // F1 to F12, Ctrl+F and Ctrl+P belong to the POS counter here, not to the browser.
        s.AreBrowserAcceleratorKeysEnabled = false;
        _web.ZoomFactor = _settings.Zoom;

        core.NavigationStarting += (_, a) =>
        {
            if (LinkPolicy.Of(a.Uri, Server) == LinkPlace.Here || a.Uri.StartsWith("data:text/html", StringComparison.Ordinal)) return;
            a.Cancel = true;
            OpenOutside(a.Uri);
        };
        core.NewWindowRequested += OnNewWindow;
        core.NavigationCompleted += OnLoaded;
        _prints = new PrintBridge(this, core, _edition.Name);
        core.WebMessageReceived += OnMessage;
        core.PermissionRequested += (_, a) =>
        {
            var ours = ServerAddress.SameOrigin(a.Uri, Server);
            a.State = ours && a.PermissionKind is CoreWebView2PermissionKind.Camera or CoreWebView2PermissionKind.Notifications or CoreWebView2PermissionKind.ClipboardRead
                ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny;
        };
        core.ProcessFailed += (_, a) =>
        {
            if (a.ProcessFailedKind != CoreWebView2ProcessFailedKind.BrowserProcessExited) BeginInvoke(OpenPage);
        };
        await UsePageScript();
        OpenPage();
    }

    private async Task UsePageScript()
    {
        var core = _web.CoreWebView2;
        if (_pageScript is not null) core.RemoveScriptToExecuteOnDocumentCreated(_pageScript);
        _pageScript = await core.AddScriptToExecuteOnDocumentCreatedAsync(PageScript.For(Server, _edition, Program.Version, Printers.List()));
    }

    // The first page of the edition; the web app itself goes on to the right one for the signed-in business.
    private void OpenPage()
    {
        _retry.Stop();
        _web.CoreWebView2?.Navigate(Server + _edition.StartPath);
    }

    private void OnLoaded(object? sender, CoreWebView2NavigationCompletedEventArgs e)
    {
        if (e.IsSuccess)
        {
            // The waiting page itself has loaded: go on waiting.
            if (_offline && _web.Source.Scheme is "about" or "data") return;
            _retry.Stop();
            _offline = false;
            if (!_looked)
            {
                // Once at each start, after the POS is open.
                _looked = true;
                _ = LookForUpdate(false);
            }
            return;
        }
        // Another page was opened meanwhile, or the server answered with an error page of its own: nothing to do.
        // 502 and 503 are the server starting again after an update, so those do get the waiting page.
        if (e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
        if (e.HttpStatusCode is > 0 and < 500 || (e.HttpStatusCode == 0 && e.WebErrorStatus == CoreWebView2WebErrorStatus.Unknown)) return;
        _offline = true;
        _web.CoreWebView2.NavigateToString(OfflinePage.Html(Language, Server, _edition.Shop));
        _retry.Start();
    }

    // Asks the server first, so the waiting page stays still until the POS is really back.
    private async Task TryAgain()
    {
        _retry.Stop();
        var back = false;
        try
        {
            using var answer = await _probe.GetAsync(Server + "/health");
            back = (int)answer.StatusCode < 500;
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException)
        {
            // Still no connection.
        }
        if (IsDisposed || !_offline) return;
        if (back) OpenPage();
        else _retry.Start();
    }

    private void OnMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        string text;
        try
        {
            text = e.TryGetWebMessageAsString();
        }
        catch (ArgumentException)
        {
            return;
        }
        if (_offline)
        {
            if (text == OfflinePage.RetryMessage) _ = TryAgain();
            return;
        }
        // Only the POS's own pages may print; a frame or another site gets no answer.
        if (ServerAddress.SameOrigin(e.Source, Server) && PrintMessage.Read(text) is { } message) _ = _prints?.Answer(message);
    }

    private void OnNewWindow(object? sender, CoreWebView2NewWindowRequestedEventArgs e)
    {
        e.Handled = true;
        if (LinkPolicy.Of(e.Uri, Server) != LinkPlace.Here)
        {
            OpenOutside(e.Uri);
            return;
        }
        // The print window, the customer screen and other pages of the POS get a window of their own in this app.
        var wait = e.GetDeferral();
        var child = new ChildForm(this, _web.CoreWebView2.Environment, Server, OpenOutside);
        child.Show();
        _ = child.Take(e, wait);
    }

    private static void OpenOutside(string address)
    {
        if (LinkPolicy.Of(address, "https://nowhere.invalid") != LinkPlace.Browser) return;
        try
        {
            Process.Start(new ProcessStartInfo(address) { UseShellExecute = true })?.Dispose();
        }
        catch (System.ComponentModel.Win32Exception)
        {
            // No program for this kind of link on this PC.
        }
    }

    private void OnKey(object? sender, KeyEventArgs e)
    {
        switch (e.KeyData)
        {
            case Keys.F11: SetFullScreen(FormBorderStyle != FormBorderStyle.None); break;
            case Keys.Control | Keys.F5: OpenPageAgain(); break;
            case Keys.Control | Keys.Oemplus or Keys.Control | Keys.Add: SetZoom(_web.ZoomFactor + 0.1); break;
            case Keys.Control | Keys.OemMinus or Keys.Control | Keys.Subtract: SetZoom(_web.ZoomFactor - 0.1); break;
            case Keys.Control | Keys.D0 or Keys.Control | Keys.NumPad0: SetZoom(1); break;
            default: return;
        }
        e.Handled = true;
    }

    private void OpenPageAgain()
    {
        if (_offline) OpenPage();
        else _web.CoreWebView2?.Reload();
    }

    private void SetZoom(double zoom)
    {
        _web.ZoomFactor = AppSettings.CheckZoom(zoom);
        Keep(_settings with { Zoom = _web.ZoomFactor });
    }

    private void SetFullScreen(bool on)
    {
        if (on && FormBorderStyle != FormBorderStyle.None) _before = WindowState;
        SuspendLayout();
        WindowState = FormWindowState.Normal;
        FormBorderStyle = on ? FormBorderStyle.None : FormBorderStyle.Sizable;
        WindowState = on ? FormWindowState.Maximized : _before;
        ResumeLayout();
        if (_settings.FullScreen != on) Keep(_settings with { FullScreen = on });
    }

    private void Keep(AppSettings settings)
    {
        _settings = settings;
        settings.Save(Path.Combine(_folder, "settings.json"));
    }

    public void BringForward()
    {
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Maximized;
        Show();
        Activate();
    }

    private void BuildTray()
    {
        _tray.Icon = Icon;
        _tray.Text = _edition.Name;
        _tray.ContextMenuStrip = new ContextMenuStrip();
        // Built each time it opens, so it is always in the chosen language and shows today's ticks.
        _tray.ContextMenuStrip.Opening += (_, a) => { FillMenu(_tray.ContextMenuStrip.Items); a.Cancel = false; };
        _tray.DoubleClick += (_, _) => BringForward();
        _tray.Visible = true;
        FillMenu(_tray.ContextMenuStrip.Items);
    }

    private void FillMenu(ToolStripItemCollection items)
    {
        items.Clear();
        void Add(string key, Action action, bool ticked = false) =>
            items.Add(new ToolStripMenuItem(T(key), null, (_, _) => action()) { Checked = ticked });
        Add("open", BringForward);
        items.Add(new ToolStripSeparator());
        Add("fullScreen", () => SetFullScreen(FormBorderStyle != FormBorderStyle.None), FormBorderStyle == FormBorderStyle.None);
        Add("zoomIn", () => SetZoom(_web.ZoomFactor + 0.1));
        Add("zoomOut", () => SetZoom(_web.ZoomFactor - 0.1));
        Add("zoomReset", () => SetZoom(1));
        Add("reload", OpenPageAgain);
        items.Add(new ToolStripSeparator());
        Add("printer", () => { BringForward(); _web.CoreWebView2?.Navigate(Server + "/printer"); });
        var languages = new ToolStripMenuItem(T("language"));
        foreach (var (key, name) in new[] { ("en", "English"), ("gu", "ગુજરાતી"), ("hi", "हिन्दी") })
            languages.DropDownItems.Add(new ToolStripMenuItem(name, null, (_, _) => Keep(_settings with { Language = key })) { Checked = Language == key });
        items.Add(languages);
        Add("startWithWindows", ToggleAutoStart, _settings.StartWithWindows);
        if (!_edition.Shop) Add("server", ChangeServer);
        Add("update", () => _ = LookForUpdate(true));
        Add("about", () => MessageBox.Show(this, $"{_edition.Name} {Program.Version}\n{Server}\n\nVyom Solutions", T("about")));
        items.Add(new ToolStripSeparator());
        Add("exit", Close);
    }

    private void ToggleAutoStart()
    {
        Keep(_settings with { StartWithWindows = !_settings.StartWithWindows });
        AutoStart.Set(_edition, _settings.StartWithWindows);
    }

    // asked: from the menu, so the user also hears that there is nothing new. At the start a version is offered only once;
    // after No it stays in the menu. On a shop PC the same installer updates the server too.
    private async Task LookForUpdate(bool asked)
    {
        if (_update is { IsDisposed: false })
        {
            _update.Activate();
            return;
        }
        var offer = await _updater.Look(Server);
        if (IsDisposed || _update is { IsDisposed: false }) return;
        if (offer is null || (!asked && offer.Version == _settings.SkippedVersion))
        {
            if (asked) MessageBox.Show(this, T("update.none"), Text, MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }
        if (MessageBox.Show(this, T(_edition.Shop ? "update.shop" : "update.ready", offer.Version), Text, MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes)
        {
            Keep(_settings with { SkippedVersion = offer.Version });
            return;
        }
        // Yes was pressed: from now on the person sees that something happens (WINUP1).
        var window = _update = new UpdateForm(Language, Text, offer, _edition.Shop);
        window.Show(this);
        var end = await _updater.Install(offer, window.Step, () => window.Ready(_edition.Shop), window.Stop);
        if (IsDisposed) return;
        if (!window.IsDisposed) window.Close();
        if (end == UpdateEnd.Started) Close();
        else if (end != UpdateEnd.Stopped) MessageBox.Show(this, T(end == UpdateEnd.NotAllowed ? "update.notAllowed" : "update.failed"), Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }

    private async void ChangeServer()
    {
        BringForward();
        using var ask = new ServerForm(Language, Server);
        if (ask.ShowDialog(this) != DialogResult.OK || ask.Address is null || ask.Address == Server) return;
        Keep(_settings with { Server = ask.Address == _edition.Server ? null : ask.Address });
        _offline = false;
        if (_web.CoreWebView2 is null) return;
        await UsePageScript();
        OpenPage();
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        _tray.Visible = false;
        _tray.Dispose();
        _retry.Dispose();
        _prints?.Dispose();
        _probe.Dispose();
        _cloud?.Dispose();
        base.OnFormClosed(e);
    }
}
