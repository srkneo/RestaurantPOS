using System.Globalization;

namespace AllInOnePOS.Core.Shop;

public enum ShopResult
{
    Installed,
    // The new version did not start: the version before is running again, with its data.
    KeptOldVersion,
}

// WIN2b: puts the POS of a shop on this PC after the installer copied the files of a version: database, services, firewall.
// The same steps install, update and repair. Everything the shop has (bills, settings, backups) is in the data folder and is
// never deleted here, except when Uninstall is asked for it by name.
public sealed class ShopInstaller(IShopPc pc, ShopFolders folders)
{
    public const string PosService = "AllInOnePOS";
    public const string DatabaseService = "AllInOnePOS-Database";
    public const string FirewallRule = "AllInOne POS";
    private static readonly TimeSpan StartTime = TimeSpan.FromMinutes(3);

    public ShopResult Install(string edition, string version)
    {
        var settings = Prepare(edition);
        CheckDatabaseVersion(version);
        var before = Current();
        if (before == version) before = null;
        string? backup = null;
        if (before is not null && File.Exists(folders.Server(before)))
        {
            pc.Say("Backing up before the update");
            pc.StopService(PosService);
            try
            {
                backup = Backup(settings, before, "before-" + version);
            }
            catch (ShopException)
            {
                pc.StartService(PosService);
                throw;
            }
        }
        else
        {
            before = null;
        }

        try
        {
            Switch(settings, version, first: before is null);
            File.WriteAllText(folders.CurrentFile, version);
            // For the app on this PC; the settings themselves are only for administrators and the services.
            File.WriteAllText(Path.Combine(folders.App, Edition.AddressFile), settings.Address);
            CleanUp(version, before);
            return ShopResult.Installed;
        }
        catch (ShopException problem) when (before is not null)
        {
            pc.Say($"{problem.Message} Going back to version {before}");
            Switch(settings, before, first: false, restore: backup);
            return ShopResult.KeptOldVersion;
        }
    }

    // The data folder with its rights, and the settings of this shop.
    private ShopSettings Prepare(string edition)
    {
        foreach (var folder in new[] { folders.Home, folders.Data, folders.Backups, folders.Logs, Path.Combine(folders.Home, "keys"), Path.Combine(folders.Home, "update") })
            Directory.CreateDirectory(folder);
        // Only Windows itself, administrators and the two services read the bills and passwords. The database set-up drops its
        // administrator rights, so the person installing is named too.
        Must("icacls", [folders.Home, "/inheritance:r", "/grant", "*S-1-5-18:(OI)(CI)F", "*S-1-5-32-544:(OI)(CI)F", "*S-1-5-20:(OI)(CI)M", $"{pc.UserName}:(OI)(CI)F"], "protect the data folder");

        if (!File.Exists(folders.Settings))
        {
            var made = ShopSettings.Create(edition, pc.IsPortFree);
            File.WriteAllText(folders.Settings, made.ToJson(folders.Home));
            return made;
        }
        var settings = ShopSettings.Read(File.ReadAllText(folders.Settings))
            ?? throw new ShopException($"The settings file {folders.Settings} is damaged. Contact support; the bills are safe.");
        if (settings.Edition != edition)
            throw new ShopException($"This PC already has the {Edition.Of(settings.Edition).Name} shop edition. Remove it first: one PC runs one shop.");
        return settings;
    }

    private string? Current() => File.Exists(folders.CurrentFile) ? File.ReadAllText(folders.CurrentFile).Trim() : null;

    // The files of a database belong to one main version of PostgreSQL; another one cannot open them.
    private void CheckDatabaseVersion(string version)
    {
        var mark = Path.Combine(folders.Data, "PG_VERSION");
        if (!File.Exists(mark)) return;
        var have = File.ReadAllText(mark).Trim();
        var program = pc.Run(folders.Postgres(version, "postgres"), ["--version"]).Output;
        if (!program.Contains($" {have}.", StringComparison.Ordinal))
            throw new ShopException($"This version needs another database version ({program.Trim()}; this PC has {have}). Nothing was changed. Contact support.");
    }

    private void Switch(ShopSettings settings, string version, bool first, string? restore = null)
    {
        pc.StopService(PosService);
        pc.StopService(DatabaseService);
        if (!File.Exists(Path.Combine(folders.Data, "PG_VERSION"))) CreateDatabaseFiles(settings, version);

        pc.Say("Starting the database");
        Service(DatabaseService, "AllInOne POS database", $"\"{folders.Postgres(version, "pg_ctl")}\" runservice -N \"{DatabaseService}\" -D \"{folders.Data}\" -w", null);
        pc.StartService(DatabaseService);
        WaitForDatabase(settings, version);
        if (restore is not null) Fill(settings, version, restore);
        else if (first) CreateDatabase(settings, version);
        // Before the service: Windows waits only 30 seconds for a service, and making every table takes longer on a slow PC.
        pc.Say("Preparing the data");
        Must(folders.Server(version), ["--shop", folders.Home, "--prepare"], $"prepare the data for version {version}");

        pc.Say($"Starting the POS, version {version}");
        Service(PosService, "AllInOne POS", $"\"{folders.Server(version)}\" --shop \"{folders.Home}\"", DatabaseService);
        // The tills and kitchen screens of the shop; never the internet.
        pc.Run("netsh", ["advfirewall", "firewall", "delete", "rule", $"name={FirewallRule}"]);
        Must("netsh", ["advfirewall", "firewall", "add", "rule", $"name={FirewallRule}", "dir=in", "action=allow", "protocol=TCP", $"localport={settings.Port}", "remoteip=localsubnet", "profile=any"], "open the firewall for the shop network");
        pc.Run("netsh", ["advfirewall", "firewall", "add", "rule", $"name={FirewallRule}", "dir=in", "action=allow", "protocol=UDP", $"localport={ShopSearch.Port}", "remoteip=localsubnet", "profile=any"]);
        pc.StartService(PosService);
        if (!pc.WaitForPos(settings.Address, StartTime)) throw new ShopException($"The POS (version {version}) did not start.");
    }

    private void CreateDatabaseFiles(ShopSettings settings, string version)
    {
        pc.Say("Making the database");
        // Left by a set-up that was stopped half way: without PG_VERSION there is no database in it.
        Directory.Delete(folders.Data, true);
        Directory.CreateDirectory(folders.Data);
        var password = Path.Combine(folders.Home, "first.txt");
        try
        {
            File.WriteAllText(password, settings.DatabasePassword);
            Must(folders.Postgres(version, "initdb"), ["-D", folders.Data, "-U", ShopSettings.DatabaseUser, "-A", "scram-sha-256", $"--pwfile={password}", "-E", "UTF8", "--locale=C", "--data-checksums"], "make the database");
        }
        finally
        {
            File.Delete(password);
        }
        File.AppendAllText(Path.Combine(folders.Data, "postgresql.conf"), $"""

            # AllInOne POS: only this PC reaches the database; one log file for each day of the week.
            listen_addresses = '127.0.0.1'
            port = {settings.DatabasePort}
            shared_buffers = 256MB
            logging_collector = on
            log_directory = '{folders.Logs.Replace('\\', '/')}'
            log_filename = 'database-%a.log'
            log_truncate_on_rotation = on
            log_rotation_age = 1d
            log_rotation_size = 0
            log_min_duration_statement = 500
            log_parameter_max_length = 0
            log_parameter_max_length_on_error = 0

            """.ReplaceLineEndings("\n"));
    }

    private void Service(string name, string title, string command, string? needs)
    {
        pc.SetService(name, title, command, needs);
        // Started again by Windows after a crash.
        pc.Run("sc", ["failure", name, "reset=", "86400", "actions=", "restart/5000/restart/5000/restart/60000"]);
    }

    private void WaitForDatabase(ShopSettings settings, string version)
    {
        for (var i = 0; i < 60; i++)
        {
            if (Database(settings, version, "pg_isready", ["-d", "postgres"]).Code == 0) return;
            pc.Wait(TimeSpan.FromSeconds(1));
        }
        throw new ShopException("The database did not start.");
    }

    private Ran Database(ShopSettings settings, string version, string tool, IReadOnlyList<string> arguments) =>
        pc.Run(folders.Postgres(version, tool), ["-h", "127.0.0.1", "-p", settings.DatabasePort.ToString(CultureInfo.InvariantCulture), "-U", ShopSettings.DatabaseUser, .. arguments], settings.DatabasePassword);

    private void MustDatabase(ShopSettings settings, string version, string tool, IReadOnlyList<string> arguments, string what)
    {
        var ran = Database(settings, version, tool, arguments);
        if (ran.Code != 0) throw new ShopException($"Could not {what}: {Last(ran.Output)}");
    }

    private void CreateDatabase(ShopSettings settings, string version)
    {
        var ran = Database(settings, version, "createdb", ["--maintenance-db=postgres", ShopSettings.Database]);
        if (ran.Code != 0 && !ran.Output.Contains("already exists", StringComparison.Ordinal)) throw new ShopException($"Could not make the database: {Last(ran.Output)}");
    }

    private string Backup(ShopSettings settings, string version, string name)
    {
        var file = Path.Combine(folders.Backups, name + ".dump");
        File.Delete(file);
        MustDatabase(settings, version, "pg_dump", ["-d", ShopSettings.Database, "-Fc", "-f", file], "back up the bills, so nothing was changed");
        return file;
    }

    // An empty database with the backup in it: tables a newer version added are gone too.
    private void Fill(ShopSettings settings, string version, string file)
    {
        pc.Say("Putting the data back");
        MustDatabase(settings, version, "dropdb", ["--maintenance-db=postgres", "--if-exists", "--force", ShopSettings.Database], "empty the database");
        CreateDatabase(settings, version);
        MustDatabase(settings, version, "pg_restore", ["-d", ShopSettings.Database, "--no-owner", "--exit-on-error", file], "put the data back");
    }

    // This version and the one before stay on the PC, and the backups of the last three updates.
    private void CleanUp(string version, string? before)
    {
        foreach (var old in Directory.GetFiles(folders.Backups, "before-*.dump").OrderByDescending(File.GetLastWriteTimeUtc).Skip(3)) File.Delete(old);
        if (!Directory.Exists(folders.App)) return;
        foreach (var folder in Directory.GetDirectories(folders.App))
        {
            var name = Path.GetFileName(folder);
            if (!Version.TryParse(name, out _) || name == version || name == before) continue;
            try
            {
                Directory.Delete(folder, true);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                pc.Say($"The old version {name} could not be deleted yet: {e.Message}");
            }
        }
    }

    // HELP2: the tick "Help with AI" of the wizard, for the server that does the download in the background. Only the first time:
    // later the owner adds or removes it in Admin, and an update must not turn that around.
    public void ChooseHelpAi(bool wanted)
    {
        var file = Path.Combine(folders.HelpAi, "state.json");
        if (File.Exists(file)) return;
        Directory.CreateDirectory(folders.HelpAi);
        File.WriteAllText(file, wanted ? "{\"wanted\":true}" : "{\"wanted\":false}");
    }

    // A backup of this or another PC (USB disk) becomes the data of this shop. What was here is backed up first.
    public string Restore(string file)
    {
        if (!File.Exists(file)) throw new ShopException($"There is no backup file {file}.");
        var version = Current() ?? throw new ShopException("Install the POS on this PC first.");
        var settings = ShopSettings.Read(File.ReadAllText(folders.Settings)) ?? throw new ShopException("The settings file is damaged. Contact support.");
        if (pc.Run(folders.Postgres(version, "pg_restore"), ["--list", file]).Code != 0) throw new ShopException("This file is not a backup of the POS.");
        pc.StopService(PosService);
        var kept = Backup(settings, version, "before-restore");
        try
        {
            Fill(settings, version, file);
        }
        catch (ShopException problem)
        {
            Fill(settings, version, kept);
            pc.StartService(PosService);
            throw new ShopException($"{problem.Message} The data from before is back.");
        }
        pc.StartService(PosService);
        if (!pc.WaitForPos(settings.Address, StartTime)) throw new ShopException("The data is back, but the POS did not start. Restart this PC.");
        return kept;
    }

    // Before a repair replaces the files of the running version. Install starts them again.
    public void Stop(string edition)
    {
        if (IsOfOther(edition)) return;
        pc.StopService(PosService);
        pc.StopService(DatabaseService);
    }

    // The installer of the other edition was refused on this PC; repairing or removing it must not touch the shop that is here.
    private bool IsOfOther(string edition) =>
        File.Exists(folders.Settings) && ShopSettings.Read(File.ReadAllText(folders.Settings)) is { } settings && settings.Edition != edition;

    public void Uninstall(string edition, bool deleteData)
    {
        if (IsOfOther(edition)) return;
        foreach (var name in new[] { PosService, DatabaseService })
        {
            if (!pc.HasService(name)) continue;
            pc.StopService(name);
            pc.RemoveService(name);
        }
        pc.Run("netsh", ["advfirewall", "firewall", "delete", "rule", $"name={FirewallRule}"]);
        if (deleteData && Directory.Exists(folders.Home))
        {
            Directory.Delete(folders.Home, true);
            return;
        }
        File.Delete(folders.CurrentFile);
        // The model is big and nobody made it here: it is not one of the things that stay.
        if (Directory.Exists(folders.HelpAi)) Directory.Delete(folders.HelpAi, true);
    }

    private void Must(string file, IReadOnlyList<string> arguments, string what)
    {
        var ran = pc.Run(file, arguments);
        if (ran.Code != 0) throw new ShopException($"Could not {what}: {Last(ran.Output)}");
    }

    private static string Last(string output) => output.Trim().Split('\n')[^1].Trim();
}
