using System.Collections.Generic;
using System.Linq;
using System.Net;
using Microsoft.Extensions.Configuration;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // CONNECT1: the address of the shop PC as a QR code.
    public class ShopAddressTests
    {
        private static (IPAddress, bool) Card(string address, bool router = true) => (IPAddress.Parse(address), router);
        private static IConfiguration Config(string? port) => new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["Shop:Port"] = port }).Build();

        [Fact]
        public void The_wifi_of_the_shop_is_chosen_and_not_the_address_of_a_program()
        {
            var found = new[] { Card("172.28.0.1", false), Card("fe80::1"), Card("127.0.0.1"), Card("169.254.3.4"), Card("49.36.1.2"), Card("192.168.1.11"), Card("10.0.0.7") };
            Assert.Equal(["http://192.168.1.11:8080", "http://10.0.0.7:8080"], ShopAddress.Pick(found, 8080));
            Assert.Equal(["http://192.168.1.11"], ShopAddress.Pick([Card("192.168.1.11")], 80));
            // A switch without a router: every private address may be the right one.
            Assert.Equal(["http://192.168.0.5"], ShopAddress.Pick([Card("192.168.0.5", false), Card("8.8.8.8", false)], 80));
        }

        [Fact]
        public void Each_kind_of_device_has_its_own_code()
        {
            var told = ShopAddress.Describe(Config("8080"), true, [Card("192.168.1.11"), Card("10.0.0.7")]);
            Assert.True(told.Available);
            Assert.Equal("http://192.168.1.11:8080", told.Address);
            Assert.Equal(("http://192.168.1.11:8080/login", "http://192.168.1.11:8080/pair"), (told.Till!.Url, told.Kitchen!.Url));
            Assert.StartsWith("<svg", told.Kitchen.Qr);
            Assert.NotEqual(told.Till.Qr, told.Kitchen.Qr);
            Assert.Equal(["http://10.0.0.7:8080"], told.Others);
        }

        [Fact]
        public void The_cloud_a_docker_shop_pc_and_a_pc_without_network_have_no_code()
        {
            Assert.False(ShopAddress.Describe(Config("8080"), false, [Card("192.168.1.11")]).Available);
            Assert.False(ShopAddress.Describe(Config(null), true, [Card("192.168.1.11")]).Available);
            var none = ShopAddress.Describe(Config("80"), true, []);
            Assert.True(none.Available);
            Assert.Null(none.Address);
            Assert.Null(none.Kitchen);
        }

        [Fact]
        public void This_pc_can_be_asked() => Assert.NotNull(ShopAddress.OfThisPc().ToList());
    }
}
