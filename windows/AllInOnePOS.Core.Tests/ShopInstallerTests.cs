using System.Text.Json.Nodes;
using AllInOnePOS.Core;
using AllInOnePOS.Core.Shop;
using Xunit;

namespace AllInOnePOS.Core.Tests;

// The set-up of a shop PC, step by step, on a played PC: real folders, no services and no database.
public sealed class ShopInstallerTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "win2b-" + Guid.NewGuid().ToString("N"));
    private readonly ShopFolders _folders;
    private readonly PlayedPc _pc;

    public ShopInstallerTests()
    {
        _folders = new ShopFolders(Path.Combine(_root, "app"), Path.Combine(_root, "home"));
        _pc = new PlayedPc(_folders);
        Files("3.2.2");
    }

    public void Dispose() => Directory.Delete(_root, true);

    private void Files(string version)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(_folders.Server(version))!);
        File.WriteAllText(_folders.Server(version), "exe");
    }

    private ShopInstaller Installer => new(_pc, _folders);
    private string Version => File.ReadAllText(_folders.CurrentFile);

    private sealed class PlayedPc(ShopFolders folders) : IShopPc
    {
        public readonly List<string> Did = [];
        public readonly Dictionary<string, string> Services = [];
        public readonly HashSet<string> Running = [];
        public readonly HashSet<int> Busy = [];
        public Func<string, string, bool> Fails = (_, _) => false;
        public Func<string, bool> Answers = _ => true;
        public string Postgres = "postgres (PostgreSQL) 17.6";

        public Ran Run(string file, IReadOnlyList<string> arguments, string? databasePassword = null)
        {
            var tool = Path.GetFileNameWithoutExtension(file);
            var text = string.Join(' ', arguments);
            Did.Add($"{tool} {text}");
            Assert.DoesNotContain("Aa1 ", text + " ");
            if (tool is "pg_dump" or "dropdb" or "createdb") Assert.Contains(ShopInstaller.DatabaseService, Running);
            if (Fails(tool, text)) return new(1, $"some lines\n{tool} did not work\n");
            if (tool == "initdb")
            {
                File.WriteAllText(Path.Combine(folders.Data, "PG_VERSION"), "17\n");
                File.WriteAllText(Path.Combine(folders.Data, "postgresql.conf"), "# made\n");
            }
            if (tool == "pg_dump") File.WriteAllText(arguments[^1], "backup");
            return new(0, tool == "postgres" ? Postgres : "");
        }

        public bool IsPortFree(int port) => !Busy.Contains(port);
        public bool HasService(string name) => Services.ContainsKey(name);
        public void SetService(string name, string title, string command, string? needs)
        {
            Assert.DoesNotContain(name, Running);
            Services[name] = command;
            Assert.Equal(name == ShopInstaller.PosService ? ShopInstaller.DatabaseService : null, needs);
        }
        public void RemoveService(string name) => Services.Remove(name);
        public void StartService(string name)
        {
            Assert.True(HasService(name));
            Running.Add(name);
        }
        public void StopService(string name) => Running.Remove(name);
        public bool WaitForPos(string address, TimeSpan time) => Running.Contains(ShopInstaller.PosService) && Answers(Services[ShopInstaller.PosService]);
        public void Wait(TimeSpan time) { }
        public string UserName => @"PC\Asha";
        public void Say(string text) => Did.Add("say " + text);
    }

    [Fact]
    public void A_new_pc_gets_a_database_two_services_and_the_firewall()
    {
        Assert.Equal(ShopResult.Installed, Installer.Install("grocery", "3.2.2"));
        Assert.Equal("3.2.2", Version);
        Assert.Contains("--shop", _pc.Services[ShopInstaller.PosService]);
        Assert.Contains(Path.Combine("3.2.2", "pgsql"), _pc.Services[ShopInstaller.DatabaseService]);
        Assert.Equal(2, _pc.Running.Count);
        var order = new[] { "icacls", "initdb", "pg_isready", "createdb", "RestaurantPOS", "netsh advfirewall firewall add" };
        var at = order.Select(step => _pc.Did.FindIndex(d => d.StartsWith(step, StringComparison.Ordinal))).ToList();
        Assert.DoesNotContain(-1, at);
        Assert.Equal(at.Order(), at);
        Assert.Contains(_pc.Did, d => d.Contains("remoteip=localsubnet") && d.Contains("localport=80 "));
        Assert.Contains("listen_addresses = '127.0.0.1'\nport = 5433\n", File.ReadAllText(Path.Combine(_folders.Data, "postgresql.conf")));
        Assert.False(File.Exists(Path.Combine(_folders.Home, "first.txt")));
    }

    [Fact]
    public void The_settings_have_free_ports_and_new_secrets_and_the_server_can_read_them()
    {
        _pc.Busy.UnionWith([80, 5433]);
        Installer.Install("restaurant", "3.2.2");
        var text = File.ReadAllText(_folders.Settings);
        var json = JsonNode.Parse(text)!;
        Assert.Equal("http://*:8080", (string)json["Urls"]!);
        Assert.Contains("Port=5434;", (string)json["ConnectionStrings"]!["DefaultConnection"]!);
        Assert.Equal("restaurant", (string)json["Shop"]!["Edition"]!);
        Assert.Equal("true", (string)json["Licence"]!["Required"]!);
        var settings = ShopSettings.Read(text)!;
        Assert.Equal(("http://localhost:8080", 5434), (settings.Address, settings.DatabasePort));
        Assert.Equal("http://localhost:8080", File.ReadAllText(Path.Combine(_folders.App, Edition.AddressFile)));
        Assert.NotEqual(settings.DatabasePassword, ShopSettings.Create("grocery", _ => true).DatabasePassword);
        Assert.True(settings.SupportPassword.Length > 40);
        // A repair or an update keeps them all, also when the ports are taken by the POS itself.
        _pc.Busy.UnionWith([8080, 5434]);
        Installer.Install("restaurant", "3.2.2");
        Assert.Equal(text, File.ReadAllText(_folders.Settings));
    }

    [Fact]
    public void An_update_backs_up_first_and_keeps_the_version_before()
    {
        Installer.Install("grocery", "3.2.2");
        foreach (var version in new[] { "3.4.0", "3.2.3" }) Files(version);
        _pc.Did.Clear();
        Assert.Equal(ShopResult.Installed, Installer.Install("grocery", "3.2.3"));
        Assert.Equal("3.2.3", Version);
        Assert.Contains("3.2.3", _pc.Services[ShopInstaller.PosService]);
        Assert.True(File.Exists(Path.Combine(_folders.Backups, "before-3.2.3.dump")));
        Assert.True(_pc.Did.FindIndex(d => d.StartsWith("pg_dump")) < _pc.Did.FindIndex(d => d.StartsWith("RestaurantPOS")));
        Assert.DoesNotContain(_pc.Did, d => d.StartsWith("initdb") || d.StartsWith("createdb"));
        Assert.Equal(["3.2.2", "3.2.3"], Directory.GetDirectories(_folders.App).Select(Path.GetFileName).Order());
    }

    [Theory]
    [InlineData("does not answer")]
    [InlineData("cannot prepare the data")]
    public void A_bad_update_goes_back_with_the_data_of_before(string problem)
    {
        Installer.Install("grocery", "3.2.2");
        Files("3.2.3");
        if (problem == "does not answer") _pc.Answers = command => !command.Contains("3.2.3");
        else _pc.Fails = (tool, _) => tool == "RestaurantPOS" && !_pc.Did.Any(d => d.StartsWith("say") && d.Contains("Going back"));
        _pc.Did.Clear();
        Assert.Equal(ShopResult.KeptOldVersion, Installer.Install("grocery", "3.2.3"));
        Assert.Equal("3.2.2", Version);
        Assert.Contains("3.2.2", _pc.Services[ShopInstaller.PosService]);
        Assert.Contains("3.2.2", _pc.Services[ShopInstaller.DatabaseService]);
        Assert.Equal(2, _pc.Running.Count);
        Assert.Contains(_pc.Did, d => d.StartsWith("pg_restore") && d.Contains("before-3.2.3.dump"));
    }

    [Fact]
    public void Without_a_backup_nothing_is_changed()
    {
        Installer.Install("grocery", "3.2.2");
        Files("3.2.3");
        _pc.Fails = (tool, _) => tool == "pg_dump";
        var problem = Assert.Throws<ShopException>(() => Installer.Install("grocery", "3.2.3"));
        Assert.Contains("nothing was changed", problem.Message);
        Assert.Contains("pg_dump did not work", problem.Message);
        Assert.Equal("3.2.2", Version);
        Assert.Contains(ShopInstaller.PosService, _pc.Running);
    }

    [Fact]
    public void Another_edition_another_database_version_or_a_damaged_file_is_refused()
    {
        Installer.Install("grocery", "3.2.2");
        Assert.Contains("AllInOne POS Grocery", Assert.Throws<ShopException>(() => Installer.Install("restaurant", "3.2.2")).Message);
        _pc.Postgres = "postgres (PostgreSQL) 18.1";
        Assert.Contains("this PC has 17", Assert.Throws<ShopException>(() => Installer.Install("grocery", "3.2.2")).Message);
        File.WriteAllText(_folders.Settings, "{ half");
        Assert.Contains("damaged", Assert.Throws<ShopException>(() => Installer.Install("grocery", "3.2.2")).Message);
        Assert.Equal("{ half", File.ReadAllText(_folders.Settings));
        Assert.Equal(2, _pc.Running.Count);
    }

    [Fact]
    public void A_set_up_that_stopped_half_way_starts_again()
    {
        _pc.Fails = (tool, _) => tool == "initdb";
        Assert.Contains("make the database", Assert.Throws<ShopException>(() => Installer.Install("grocery", "3.2.2")).Message);
        File.WriteAllText(Path.Combine(_folders.Data, "half"), "");
        _pc.Fails = (_, _) => false;
        Assert.Equal(ShopResult.Installed, Installer.Install("grocery", "3.2.2"));
        Assert.False(File.Exists(Path.Combine(_folders.Data, "half")));
    }

    [Fact]
    public void A_backup_from_a_usb_disk_comes_back_and_a_wrong_file_changes_nothing()
    {
        Assert.Throws<ShopException>(() => Installer.Restore(Path.Combine(_root, "none.dump")));
        var file = Path.Combine(_root, "pos-20261222-030000.dump");
        File.WriteAllText(file, "backup");
        Installer.Install("grocery", "3.2.2");
        Assert.True(File.Exists(Installer.Restore(file)));
        Assert.Contains(_pc.Did, d => d.StartsWith("dropdb") && d.Contains("--force"));

        _pc.Did.Clear();
        _pc.Fails = (tool, text) => tool == "pg_restore" && text.StartsWith("--list");
        Assert.Contains("not a backup", Assert.Throws<ShopException>(() => Installer.Restore(file)).Message);
        Assert.DoesNotContain(_pc.Did, d => d.StartsWith("dropdb"));
        _pc.Fails = (tool, text) => tool == "pg_restore" && text.EndsWith(file) && !text.StartsWith("--list");
        Assert.Contains("The data from before is back", Assert.Throws<ShopException>(() => Installer.Restore(file)).Message);
        Assert.Contains(ShopInstaller.PosService, _pc.Running);
    }

    [Fact]
    public void Removing_the_refused_other_edition_leaves_the_shop_alone()
    {
        Installer.Install("grocery", "3.2.2");
        Installer.Stop("restaurant");
        Installer.Uninstall("restaurant", true);
        Assert.Equal(2, _pc.Running.Count);
        Assert.True(File.Exists(Path.Combine(_folders.Data, "PG_VERSION")));
        Installer.Stop("grocery");
        Assert.Empty(_pc.Running);
    }

    [Fact]
    public void Removing_the_pos_keeps_the_bills_unless_asked()
    {
        Installer.Install("grocery", "3.2.2");
        Installer.Uninstall("grocery", false);
        Assert.Empty(_pc.Services);
        Assert.Empty(_pc.Running);
        Assert.True(File.Exists(Path.Combine(_folders.Data, "PG_VERSION")));
        // Installed again: the same bills.
        _pc.Did.Clear();
        Assert.Equal(ShopResult.Installed, Installer.Install("grocery", "3.2.2"));
        Assert.DoesNotContain(_pc.Did, d => d.StartsWith("initdb"));
        Installer.Uninstall("grocery", true);
        Assert.False(Directory.Exists(_folders.Home));
    }

    [Fact]
    public void The_tick_for_the_ai_helper_counts_once_and_an_update_does_not_turn_it_around()
    {
        var state = Path.Combine(_folders.HelpAi, "state.json");
        Installer.ChooseHelpAi(true);
        Assert.Equal("{\"wanted\":true}", File.ReadAllText(state));
        Installer.Install("grocery", "3.2.2");
        File.WriteAllText(state, "{\"wanted\":false}"); // removed in Admin
        Files("3.2.4");
        Installer.ChooseHelpAi(true);
        Installer.Install("grocery", "3.2.4");
        Assert.Equal("{\"wanted\":false}", File.ReadAllText(state));
    }

    [Fact]
    public void An_update_keeps_the_model_and_removing_the_pos_takes_it_away_but_not_the_bills()
    {
        Installer.Install("grocery", "3.2.2");
        Installer.ChooseHelpAi(true);
        var model = Path.Combine(_folders.HelpAi, "model.gguf");
        File.WriteAllText(model, "big");
        Files("3.2.4");
        Installer.Install("grocery", "3.2.4");
        Assert.True(File.Exists(model));
        Installer.Uninstall("grocery", false);
        Assert.False(Directory.Exists(_folders.HelpAi));
        Assert.True(File.Exists(Path.Combine(_folders.Data, "PG_VERSION")));
    }
}
