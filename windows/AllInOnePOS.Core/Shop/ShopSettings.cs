using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace AllInOnePOS.Core.Shop;

// Something the owner can read; the installer shows it.
public sealed class ShopException(string message) : Exception(message);

// WIN2b: shop.json in the data folder, made once by the installer and never changed by an update: ports, the database
// password and the support password, both random and different on every PC. The server reads the same file (ShopHost.cs).
public sealed record ShopSettings(string Edition, int Port, int DatabasePort, string DatabasePassword, string SupportPassword)
{
    public const string File = "shop.json";
    public const string Database = "restaurant_pos";
    public const string DatabaseUser = "pos";
    // Port 80 gives the tills a short address (http://192.168.1.20). The others are for a PC where a program has it already.
    public static readonly int[] Ports = [80, 8080, 5080, 5081, 5082];
    public static readonly int[] DatabasePorts = [5433, 5434, 5435, 54330, 54331];

    public string Address => Port == 80 ? "http://localhost" : $"http://localhost:{Port}";

    public static ShopSettings Create(string edition, Func<int, bool> isFree)
    {
        int Pick(int[] ports, string what) => ports.FirstOrDefault(isFree) is > 0 and var port
            ? port : throw new ShopException($"No free port for the {what} on this PC. Close other server programs and run the installer again.");
        return new(edition, Pick(Ports, "POS"), Pick(DatabasePorts, "database"), Secret(), "Sp#" + Secret());
    }

    private static string Secret() => Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(24)) + "Aa1";

    public string ToJson(string home) => JsonSerializer.Serialize(new Dictionary<string, object>
    {
        // Every address of this PC, IPv4 and IPv6: tills in the shop open it over the network.
        ["Urls"] = $"http://*:{Port}",
        ["ConnectionStrings"] = new { DefaultConnection = $"Host=127.0.0.1;Port={DatabasePort};Database={Database};Username={DatabaseUser};Password={DatabasePassword};Maximum Pool Size=40" },
        ["Platform"] = new { Email = "support@shop.local", Password = SupportPassword },
        ["DataProtection"] = new { KeysPath = Path.Combine(home, "keys") },
        ["Updates"] = new { Folder = Path.Combine(home, "update") },
        ["Licence"] = new { Required = "true", ServerUrl = Core.Edition.Cloud },
        ["Shop"] = new { Edition, Setup = "true", Backups = Path.Combine(home, "backups"), DatabasePort, DatabasePassword, SupportPassword, Port },
    }, new JsonSerializerOptions { WriteIndented = true });

    public static ShopSettings? Read(string json)
    {
        try
        {
            var shop = JsonNode.Parse(json)?["Shop"];
            return shop is null ? null : new(
                (string)shop["Edition"]!, (int)shop["Port"]!, (int)shop["DatabasePort"]!, (string)shop["DatabasePassword"]!, (string)shop["SupportPassword"]!);
        }
        catch (Exception e) when (e is JsonException or InvalidOperationException or ArgumentNullException or FormatException or NullReferenceException)
        {
            return null;
        }
    }
}

// Where things are. The program folder holds one folder for each version, so an update never touches the running one and
// going back is only pointing the services at the folder before. The data folder is never inside it.
public sealed record ShopFolders(string App, string Home)
{
    public string Data => Path.Combine(Home, "database");
    public string Backups => Path.Combine(Home, "backups");
    public string Logs => Path.Combine(Home, "logs");
    public string Settings => Path.Combine(Home, ShopSettings.File);
    public string CurrentFile => Path.Combine(Home, "version.txt");
    // HELP2: the AI helper of the Help box. The server downloads into it (Modules/Platform/HelpAiFiles.cs); an update leaves it alone.
    public string HelpAi => Path.Combine(Home, "help-ai");

    public string Server(string version) => Path.Combine(App, version, "server", "RestaurantPOS.exe");
    public string Postgres(string version, string tool) => Path.Combine(App, version, "pgsql", "bin", tool + ".exe");
}
