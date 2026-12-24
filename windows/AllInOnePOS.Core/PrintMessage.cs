using System.Text.Json;

namespace AllInOnePOS.Core;

// WIN1b: what a page of the POS may ask the app for, and nothing else: the list of printers, or printing one receipt.
// Bytes is ESC/POS for a receipt printer; Html is a page for the printer's own Windows driver.
public sealed record PrintMessage(string Id, bool WantsList, string Printer, byte[]? Bytes, string? Html, double WidthMm)
{
    public const string Failed = "windowsFailed";
    public const string NoPrinter = "windowsNoPrinter";
    public const string Offline = "windowsOffline";

    public const int MaxBytes = 4 * 1024 * 1024;
    public const int MaxHtml = 1_500_000;
    private const int MaxName = 260;

    // Null when the text is not a message of ours (another library on the page, a broken text): it gets no answer.
    public static PrintMessage? Read(string? text)
    {
        if (string.IsNullOrEmpty(text) || text.Length > (MaxBytes * 4 / 3) + 1000) return null;
        Sent? sent;
        try
        {
            sent = JsonSerializer.Deserialize<Sent>(text, Json.Options);
        }
        catch (JsonException)
        {
            return null;
        }
        if (sent?.Id is not { Length: > 0 and <= 40 } id) return null;
        if (sent.Type == "printers") return new(id, true, "", null, null, 0);
        if (sent.Type != "print" || sent.Printer is not { Length: > 0 and <= MaxName }) return null;
        // One of the two, never both.
        if (sent.Bytes is { Length: > 0 and <= MaxBytes } == sent.Html is { Length: > 0 and <= MaxHtml }) return null;
        return new(id, false, sent.Printer, sent.Bytes, sent.Html, sent.WidthMm is >= 40 and <= 300 ? sent.WidthMm : 80);
    }

    // Only a printer that Windows has: never a file, a share or a port that a page made up.
    public string? NameIn(IEnumerable<string> installed) => installed.FirstOrDefault(n => string.Equals(n, Printer, StringComparison.OrdinalIgnoreCase));

    public static string Done(string id) => JsonSerializer.Serialize(new { id, ok = true }, Json.Options);
    public static string List(string id, IReadOnlyList<PrinterInfo> printers) => JsonSerializer.Serialize(new { id, ok = true, printers }, Json.Options);
    public static string Problem(string id, string code, string? message = null) => JsonSerializer.Serialize(new { id, ok = false, code, message }, Json.Options);

    private sealed record Sent(string? Type, string? Id, string? Printer, byte[]? Bytes, string? Html, double WidthMm);
}

public sealed class PrintException(string code, string message) : Exception(message)
{
    public string Code { get; } = code;
}

// Receipt paper is a roll: the page is as wide as the paper and as long as the receipt.
public static class RollPaper
{
    private const double MmPerInch = 25.4;
    private const double PixelsPerInch = 96;

    public static double WidthInches(double widthMm) => widthMm / MmPerInch;

    // Never shorter than wide (Windows would turn the page), never longer than 3 metres.
    public static double HeightInches(double contentPixels, double widthMm) =>
        Math.Clamp((contentPixels / PixelsPerInch) + 0.2, WidthInches(widthMm) + 0.1, 118);
}
