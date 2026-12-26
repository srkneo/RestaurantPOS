using AllInOnePOS.Core;

namespace AllInOnePOS.Shell;

// WINUP1 (owner, 26 Dec 2026: "after clicking yes nothing happens"): shows how far the download of an update is. It stands beside the POS
// and stops nobody: billing goes on behind it. Cancel, Esc or the cross stops the download.
internal sealed class UpdateForm : Form
{
    private const int Megabyte = 1024 * 1024;
    private readonly ProgressBar _bar = new() { Width = 420, Height = 22, Maximum = 100 };
    private readonly Label _line = Words(true);
    private readonly Label _next = Words(false);
    private readonly Button _cancel;
    private readonly CancellationTokenSource _stop = new();
    private readonly UpdateOffer _offer;
    private readonly string _language;
    private long _shown = -1;

    public CancellationToken Stop => _stop.Token;

    public UpdateForm(string language, string title, UpdateOffer offer, bool shop)
    {
        (_language, _offer) = (language, offer);
        Text = title;
        Font = new Font("Segoe UI", 10.5f);
        FormBorderStyle = FormBorderStyle.FixedDialog;
        StartPosition = FormStartPosition.CenterScreen;
        MaximizeBox = MinimizeBox = ShowInTaskbar = false;
        AutoSize = true;
        AutoSizeMode = AutoSizeMode.GrowAndShrink;
        Padding = new Padding(16);
        _next.Text = Texts.Get(shop ? "update.goOnShop" : "update.goOn", language);
        _cancel = new Button { Text = Texts.Get("cancel", language), AutoSize = true, Padding = new Padding(10, 4, 10, 4), Anchor = AnchorStyles.Right };
        _cancel.Click += (_, _) => Close();
        var page = new TableLayoutPanel { AutoSize = true, ColumnCount = 1, Dock = DockStyle.Fill };
        page.Controls.AddRange([_line, _bar, _next, _cancel]);
        Controls.Add(page);
        CancelButton = _cancel;
        Step(0);
    }

    public void Step(long bytes)
    {
        var now = bytes / Megabyte;
        if (IsDisposed || now == _shown) return;
        _shown = now;
        _line.Text = Texts.Get("update.loading", _language, _offer.Version, now, Math.Max(1, _offer.Size / Megabyte));
        _bar.Value = (int)Math.Clamp(bytes * 100 / _offer.Size, 0, 100);
    }

    // The file is complete. From here Windows has the word; there is nothing left to cancel.
    public void Ready(bool shop)
    {
        if (IsDisposed) return;
        _bar.Value = 100;
        _cancel.Enabled = false;
        if (!shop) return;
        _line.Text = Texts.Get("update.asks", _language);
        _next.Text = "";
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        _stop.Cancel();
        base.OnFormClosed(e);
    }

    private static Label Words(bool strong) => new()
    {
        AutoSize = true, MaximumSize = new Size(420, 0), Margin = new Padding(3, 4, 3, 10), Font = new Font("Segoe UI", 10.5f, strong ? FontStyle.Bold : FontStyle.Regular),
    };
}
