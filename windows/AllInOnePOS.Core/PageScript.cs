using System.Text.Json;

namespace AllInOnePOS.Core;

public sealed record PrinterInfo(string Name, bool IsDefault, bool Receipt)
{
    private static readonly string[] Hints = ["pos-58", "pos-80", "pos58", "pos80", "thermal", "receipt", "tm-t", "tm-m", "tsp", "rp-", "rp3", "xp-", "58mm", "80mm", "escpos"];

    // A name that looks like a receipt printer (Epson TM, Rugtek RP, Xprinter XP, "Thermal Printer"), to offer it first.
    public static bool LooksLikeReceipt(string name) => Hints.Any(h => name.Contains(h, StringComparison.OrdinalIgnoreCase));

    public static List<PrinterInfo> Order(IEnumerable<string> names, string? defaultName) => names
        .Where(n => !string.IsNullOrWhiteSpace(n)).Distinct(StringComparer.OrdinalIgnoreCase)
        .Select(n => new PrinterInfo(n, string.Equals(n, defaultName, StringComparison.OrdinalIgnoreCase), LooksLikeReceipt(n)))
        .OrderByDescending(p => p.Receipt).ThenByDescending(p => p.IsDefault).ThenBy(p => p.Name, StringComparer.OrdinalIgnoreCase).ToList();
}

// Runs before the page's own scripts, only on the POS server's pages: tells the web app that it is inside the Windows app.
public static class PageScript
{
    public static string For(string origin, Edition edition, string version, IReadOnlyList<PrinterInfo> printers)
    {
        var info = JsonSerializer.Serialize(new { platform = "windows", version, edition = edition.Key, shop = edition.Shop, printers }, Json.Options);
        return $"if (location.origin === {JsonSerializer.Serialize(origin)} && window === window.top) "
            + $"Object.defineProperty(window, 'allInOnePos', {{ value: Object.freeze({info}), configurable: false }});";
    }

    public static string UserAgent(string browser, Edition edition, string version) => $"{browser} AllInOnePOS-Windows/{version} ({edition.Key})";
}
