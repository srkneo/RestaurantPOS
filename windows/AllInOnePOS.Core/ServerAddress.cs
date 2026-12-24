using System.Net;
using System.Net.Sockets;

namespace AllInOnePOS.Core;

// The POS server this PC opens. Over the internet only https; plain http only inside the shop (this PC, a private address
// such as 192.168.1.20, or a PC name), because a shop PC has no certificate.
public static class ServerAddress
{
    public const string Empty = "server.empty";
    public const string Wrong = "server.wrong";
    public const string NeedsHttps = "server.https";
    public const string NoSignIn = "server.noSignIn";

    // Gives the origin ("https://vyompos.in", "http://192.168.1.20:5080") or the key of what is wrong with the text.
    public static (string? Origin, string? Problem) Read(string? text)
    {
        var typed = text?.Trim() ?? "";
        if (typed.Length == 0) return (null, Empty);
        if (typed.Length > 200 || typed.Any(char.IsWhiteSpace) || typed.Contains('\\')) return (null, Wrong);
        var hasScheme = typed.Contains("://", StringComparison.Ordinal);
        if (!Uri.TryCreate(hasScheme ? typed : "https://" + typed, UriKind.Absolute, out var uri) || uri.Host.Length == 0) return (null, Wrong);
        // 192.168.1.20 or shop-pc typed without http:// is a PC in the shop.
        if (!hasScheme && InShop(uri) && Uri.TryCreate("http://" + typed, UriKind.Absolute, out var local)) uri = local;
        if (uri.UserInfo.Length > 0) return (null, NoSignIn);
        if (uri.Scheme != Uri.UriSchemeHttps && uri.Scheme != Uri.UriSchemeHttp) return (null, Wrong);
        if (uri.Scheme == Uri.UriSchemeHttp && !InShop(uri)) return (null, NeedsHttps);
        return (uri.GetLeftPart(UriPartial.Authority).ToLowerInvariant(), null);
    }

    public static bool InShop(Uri uri)
    {
        if (uri.IsLoopback) return true;
        if (IPAddress.TryParse(uri.Host.Trim('[', ']'), out var ip))
        {
            if (ip.AddressFamily == AddressFamily.InterNetworkV6) return ip.IsIPv6LinkLocal || ip.IsIPv6UniqueLocal;
            var b = ip.GetAddressBytes();
            return b[0] == 10 || (b[0] == 172 && b[1] is >= 16 and <= 31) || (b[0] == 192 && b[1] == 168);
        }
        return !uri.Host.Contains('.') || uri.Host.EndsWith(".local", StringComparison.OrdinalIgnoreCase);
    }

    public static bool SameOrigin(string? address, string origin) =>
        Uri.TryCreate(address, UriKind.Absolute, out var uri)
        && string.Equals(uri.GetLeftPart(UriPartial.Authority), origin, StringComparison.OrdinalIgnoreCase);
}

public enum LinkPlace
{
    Here,
    Browser,
    Nowhere,
}

// Where a link opens: the POS inside the app, other sites in the PC's own browser, and anything else (files, scripts) nowhere.
public static class LinkPolicy
{
    private static readonly string[] Outside = ["http", "https", "mailto", "tel", "whatsapp"];

    public static LinkPlace Of(string? address, string origin)
    {
        if (address is null || string.Equals(address, "about:blank", StringComparison.OrdinalIgnoreCase)) return LinkPlace.Here;
        if (!Uri.TryCreate(address, UriKind.Absolute, out var uri)) return LinkPlace.Nowhere;
        if (uri.Scheme == "blob" && uri.OriginalString.StartsWith("blob:" + origin + "/", StringComparison.OrdinalIgnoreCase)) return LinkPlace.Here;
        if (ServerAddress.SameOrigin(address, origin)) return LinkPlace.Here;
        return Outside.Contains(uri.Scheme) ? LinkPlace.Browser : LinkPlace.Nowhere;
    }
}
