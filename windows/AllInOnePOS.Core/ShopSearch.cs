using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;

namespace AllInOnePOS.Core;

public sealed record FoundShop(string Name, string Address);

// WIN2c: a till finds the shop PC by itself: it asks the shop's network once, and the shop PC answers with the name of the
// business and its port (Modules/Platform/ShopAnswer.cs). Nobody has to type an IP address.
public static class ShopSearch
{
    public const int Port = 47815;
    public const string Question = "AllInOnePOS?";

    public static FoundShop? Read(byte[] answer, IPAddress from)
    {
        try
        {
            var text = JsonSerializer.Deserialize<Answer>(answer, Json.Options);
            if (text?.Pos != "AllInOnePOS" || text.Port is < 1 or > 65535) return null;
            var name = text.Name?.Trim() ?? "";
            return new(name.Length > 60 ? name[..60] : name, ServerAddress.Read(text.Port == 80 ? $"http://{from}" : $"http://{from}:{text.Port}").Origin!);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    public static async Task<FoundShop?> Find(TimeSpan time, IPAddress? network = null)
    {
        using var udp = new UdpClient(AddressFamily.InterNetwork) { EnableBroadcast = true };
        using var stop = new CancellationTokenSource(time);
        try
        {
            await udp.SendAsync(Encoding.ASCII.GetBytes(Question), new IPEndPoint(network ?? IPAddress.Broadcast, Port), stop.Token);
            while (true)
            {
                var answer = await udp.ReceiveAsync(stop.Token);
                if (Read(answer.Buffer, answer.RemoteEndPoint.Address) is { } shop) return shop;
            }
        }
        catch (Exception e) when (e is OperationCanceledException or SocketException)
        {
            return null;
        }
    }

    private sealed record Answer(string? Pos, string? Name, int Port);
}
