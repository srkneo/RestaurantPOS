using System.Text.Json;

namespace AllInOnePOS.Core;

// One program, two editions (owner, 21 Dec 2026): the installer puts edition.json next to the program. Name, icon, folder
// and first page follow from it, so both can be on one PC. Shop: the edition whose server runs on this same PC (WIN2).
public sealed record Edition(string Key, string Name, string StartPath, bool Shop, string Server)
{
    public const string Cloud = "https://vyompos.in";
    public const string File = "edition.json";
    // Shop PC only: written by pos-shop into the program folder, two levels above the app (<version>\app).
    public const string AddressFile = "address.txt";

    public string Folder => $"AllInOnePOS.{char.ToUpperInvariant(Key[0])}{Key[1..]}{(Shop ? ".Shop" : "")}";

    // The installer on the release page that updates this edition, for example AllInOnePOS-Grocery-Setup-3.2.1.exe.
    public string InstallerName(string version) => $"AllInOnePOS-{char.ToUpperInvariant(Key[0])}{Key[1..]}{(Shop ? "-ShopPC" : "")}-Setup-{version}.exe";

    public static Edition Of(string? key, bool shop = false, string? server = null)
    {
        var grocery = string.Equals(key?.Trim(), "grocery", StringComparison.OrdinalIgnoreCase);
        var address = ServerAddress.Read(server).Origin ?? Cloud;
        return grocery
            ? new Edition("grocery", "AllInOne POS Grocery", "/retail/billing", shop, address)
            : new Edition("restaurant", "AllInOne POS Restaurant", "/pos", shop, address);
    }

    // A missing or damaged file, or an edition nobody knows, is the restaurant edition on the cloud: the app always starts.
    public static Edition Parse(string? json)
    {
        try
        {
            var file = JsonSerializer.Deserialize<EditionFile>(json ?? "", Json.Options);
            return Of(file?.Edition, file?.Shop ?? false, file?.Server);
        }
        catch (JsonException)
        {
            return Of(null);
        }
    }

    // The app on a shop PC opens that PC's own server and no other.
    public Edition At(string? address) => Shop ? this with { Server = ServerAddress.Read(address).Origin ?? "http://localhost" } : this;

    private sealed record EditionFile(string? Edition, bool Shop, string? Server);
}
