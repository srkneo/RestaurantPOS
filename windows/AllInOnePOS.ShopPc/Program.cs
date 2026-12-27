using System.Reflection;
using AllInOnePOS.Core.Shop;
using AllInOnePOS.ShopPc;

// pos-shop install --edition grocery --app "C:\Program Files\AllInOnePOS.Grocery.Shop" --message <file for the last line>
// pos-shop restore "E:\pos-backups\pos-20261222-030000.dump"
// pos-shop uninstall --edition grocery [--delete-data]
// Exit code 0: done, 1: failed (the last line of the output says why), 2: the update did not start and the old version runs.
var home = Environment.GetEnvironmentVariable("POS_SHOP_HOME")
    ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "AllInOnePOS");
var version = Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "0.0.0";
var app = Value("--app") ?? Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", ".."));

// Removing everything deletes the folder of the log too, and Windows deletes no file that is open: then the log is in the Temp folder.
var log = args.Contains("--delete-data") ? Path.Combine(Path.GetTempPath(), "allinone-pos-removed.log") : Path.Combine(home, "logs", "setup.log");
using var pc = new WindowsPc(log, Value("--message"));
var edition = Value("--edition") ?? "restaurant";
var installer = new ShopInstaller(pc, new ShopFolders(app, home));
try
{
    switch (args.FirstOrDefault())
    {
        case "install":
            if (Value("--help-ai") is { } ai) installer.ChooseHelpAi(ai == "yes");
            var result = installer.Install(edition, Value("--version") ?? version);
            pc.Say(result == ShopResult.Installed ? "The POS is running." : "The update did not start, so the version before is running again. Nothing is lost.");
            return result == ShopResult.Installed ? 0 : 2;
        case "restore" when args.Length > 1:
            pc.Say($"The backup is in the POS. The data from before is kept in {installer.Restore(args[1])}");
            return 0;
        case "stop":
            installer.Stop(edition);
            return 0;
        case "uninstall":
            installer.Uninstall(edition, args.Contains("--delete-data"));
            pc.Say("The POS services are removed.");
            return 0;
        default:
            Console.WriteLine("pos-shop install --edition grocery|restaurant | restore <backup file> | uninstall --edition grocery|restaurant [--delete-data]");
            return 1;
    }
}
catch (Exception problem) when (problem is ShopException or IOException or UnauthorizedAccessException or InvalidOperationException or System.ComponentModel.Win32Exception)
{
    pc.Say(problem is UnauthorizedAccessException ? "Run this as administrator. " + problem.Message : problem.Message);
    return 1;
}

string? Value(string name)
{
    var at = Array.IndexOf(args, name);
    return at >= 0 && at + 1 < args.Length ? args[at + 1] : null;
}
