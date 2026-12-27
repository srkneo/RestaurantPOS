using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using Microsoft.Extensions.Configuration;

namespace POSSystem.Platform
{
    public record DeviceLink(string Url, string Qr);
    public record ShopAddressDto(bool Available, string? Address, DeviceLink? Till, DeviceLink? Kitchen, IReadOnlyList<string> Others);

    // CONNECT1 (owner, 26 Dec 2026: "can we make this typing of ip easy for the customer"): the address of a Windows shop PC in the
    // shop's network, as QR codes, so that a phone or tablet opens the POS or the kitchen screen without typing a number.
    public static class ShopAddress
    {
        // For tests: the addresses of this PC, each with "has a router".
        public static IEnumerable<(IPAddress Address, bool Router)> OfThisPc()
        {
            foreach (var card in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (card.OperationalStatus != OperationalStatus.Up || card.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel) continue;
                var about = card.GetIPProperties();
                var router = about.GatewayAddresses.Any(g => g.Address.AddressFamily == AddressFamily.InterNetwork && !g.Address.Equals(IPAddress.Any));
                foreach (var one in about.UnicastAddresses) yield return (one.Address, router);
            }
        }

        // A card with a router is the Wi-Fi or the cable of the shop; the ones without belong to programs (WSL, virtual PCs).
        // Without any router (a switch and no internet) every private address is a candidate.
        public static IReadOnlyList<string> Pick(IEnumerable<(IPAddress Address, bool Router)> found, int port)
        {
            var mine = found.Where(f => f.Address.AddressFamily == AddressFamily.InterNetwork && IsPrivate(f.Address)).ToList();
            if (mine.Any(f => f.Router)) mine = mine.Where(f => f.Router).ToList();
            return mine.Select(f => port == 80 ? $"http://{f.Address}" : $"http://{f.Address}:{port}").Distinct().ToList();
        }

        private static bool IsPrivate(IPAddress address)
        {
            var b = address.GetAddressBytes();
            return b[0] == 10 || (b[0] == 172 && b[1] is >= 16 and <= 31) || (b[0] == 192 && b[1] == 168);
        }

        // Only on a Windows shop PC (Shop:Port); a Docker shop PC would see the address of its container.
        public static ShopAddressDto Describe(IConfiguration config, bool shopPc, IEnumerable<(IPAddress, bool)> found)
        {
            if (!shopPc || config.GetValue<int?>("Shop:Port") is not { } port) return new(false, null, null, null, []);
            var all = Pick(found, port);
            return all.Count == 0 ? new(true, null, null, null, []) : new(true, all[0], Link(all[0] + "/login"), Link(all[0] + "/pair"), all.Skip(1).ToList());
        }

        private static DeviceLink Link(string url)
        {
            using var generator = new QRCoder.QRCodeGenerator();
            using var data = generator.CreateQrCode(url, QRCoder.QRCodeGenerator.ECCLevel.M);
            return new(url, new QRCoder.SvgQRCode(data).GetGraphic(6));
        }
    }
}
