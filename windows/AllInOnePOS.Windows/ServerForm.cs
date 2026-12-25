using AllInOnePOS.Core;

namespace AllInOnePOS.Shell;

// Asks for the POS address; only opened from the tray menu, because the installer already knows the right one.
internal sealed class ServerForm : Form
{
    private readonly TextBox _box = new() { Width = 420 };
    private readonly Label _problem = new() { AutoSize = true, MaximumSize = new Size(420, 0), ForeColor = Color.FromArgb(176, 32, 32) };
    private readonly Label _found = new() { AutoSize = true, MaximumSize = new Size(420, 0), Font = new Font("Segoe UI", 10.5f, FontStyle.Bold) };
    private readonly string _language;

    public string? Address { get; private set; }

    public ServerForm(string language, string current)
    {
        _language = language;
        string T(string key) => Texts.Get(key, language);
        Text = T("server.title");
        Font = new Font("Segoe UI", 10.5f);
        FormBorderStyle = FormBorderStyle.FixedDialog;
        StartPosition = FormStartPosition.CenterParent;
        MaximizeBox = MinimizeBox = ShowInTaskbar = false;
        AutoSize = true;
        AutoSizeMode = AutoSizeMode.GrowAndShrink;
        Padding = new Padding(16);
        _box.Text = current;
        var find = new Button { Text = T("server.find"), AutoSize = true, Padding = new Padding(10, 4, 10, 4) };
        find.Click += async (_, _) => await Find(find);
        var save = new Button { Text = T("server.save"), AutoSize = true, Padding = new Padding(10, 4, 10, 4) };
        var cancel = new Button { Text = T("cancel"), AutoSize = true, Padding = new Padding(10, 4, 10, 4), DialogResult = DialogResult.Cancel };
        save.Click += (_, _) => Check();
        var buttons = new FlowLayoutPanel { AutoSize = true, FlowDirection = FlowDirection.RightToLeft, Dock = DockStyle.Fill };
        buttons.Controls.AddRange([cancel, save, find]);
        var page = new TableLayoutPanel { AutoSize = true, ColumnCount = 1, Dock = DockStyle.Fill };
        page.Controls.AddRange([new Label { Text = T("server.hint"), AutoSize = true, MaximumSize = new Size(420, 0), Margin = new Padding(3, 0, 3, 10) }, _box, _found, _problem, buttons]);
        Controls.Add(page);
        (AcceptButton, CancelButton) = (save, cancel);
    }

    private async Task Find(Button button)
    {
        button.Enabled = false;
        _problem.Text = "";
        var shop = await ShopSearch.Find(TimeSpan.FromSeconds(3));
        if (IsDisposed) return;
        button.Enabled = true;
        if (shop is null)
        {
            _problem.Text = Texts.Get("server.none", _language);
            return;
        }
        _box.Text = shop.Address;
        _found.Text = shop.Name;
    }

    private void Check()
    {
        var (origin, problem) = ServerAddress.Read(_box.Text);
        _problem.Text = problem is null ? "" : Texts.Get(problem, _language);
        if (origin is null) return;
        Address = origin;
        DialogResult = DialogResult.OK;
    }
}
