using System.Security.Cryptography;
using System.Text;
using AllInOnePOS.Core;
using Xunit;

namespace AllInOnePOS.Core.Tests;

public class UpdateTests
{
    private const string Source = "https://vyompos.in";
    private static readonly byte[] File = Encoding.UTF8.GetBytes("installer");
    private static readonly string Hash = Convert.ToHexStringLower(SHA256.HashData(File));
    private static readonly Edition Grocery = Edition.Of("grocery");

    private static string Answer(string version = "3.2.2", string edition = "grocery", string shop = "false", string? url = null, string? hash = null, long size = 9) =>
        $$"""{"version":"{{version}}","installers":[null,{"edition":"{{edition}}","shop":{{shop}},"url":"{{url ?? $"/app/windows/AllInOnePOS-Grocery-Setup-{version}.exe"}}","sha256":"{{hash ?? Hash}}","size":{{size}}}]}""";

    [Fact]
    public void A_newer_version_of_this_edition_is_offered()
    {
        var offer = UpdateOffer.Read(Answer(), Grocery, "3.2.1", Source);
        Assert.Equal(new UpdateOffer("3.2.2", Source + "/app/windows/AllInOnePOS-Grocery-Setup-3.2.2.exe", "AllInOnePOS-Grocery-Setup-3.2.2.exe", Hash, 9), offer);
        Assert.NotNull(UpdateOffer.Read(Answer("3.10.0"), Grocery, "3.9.9", Source));
    }

    public static TheoryData<string> NoOffer => new()
    {
        "", "{", "[]", "{}", "{\"version\":\"3.2.2\"}",
        Answer("3.2.1"), Answer("3.1.9"), Answer("4.0.0-rc.1"), Answer("newest"),
        Answer(edition: "restaurant"), Answer(shop: "true"),
        Answer(url: "https://evil.test/AllInOnePOS-Grocery-Setup-3.2.2.exe"), Answer(url: "/app/windows/../../x.exe"), Answer(url: "/app/windows/other.exe"),
        Answer(hash: "abc"), Answer(size: 0), Answer(size: UpdateOffer.MaxSize + 1),
    };

    [Theory]
    [MemberData(nameof(NoOffer))]
    public void Nothing_newer_or_an_odd_answer_is_no_offer(string json) => Assert.Null(UpdateOffer.Read(json, Grocery, "3.2.1", Source));

    [Fact]
    public void Updates_never_come_over_plain_http()
    {
        Assert.Equal("https://pos.example.in", UpdateOffer.Source("https://pos.example.in"));
        Assert.Equal(Edition.Cloud, UpdateOffer.Source("http://192.168.1.20"));
    }

    [Fact]
    public async Task Only_the_promised_file_stays_on_the_pc()
    {
        var folder = Path.Combine(Path.GetTempPath(), "win1c-" + Guid.NewGuid().ToString("N"));
        var file = Path.Combine(folder, "setup.exe");
        var offer = new UpdateOffer("3.2.2", Source, "setup.exe", Hash, File.Length);
        try
        {
            Assert.True(await offer.SaveChecked(new MemoryStream(File), file));
            Assert.Equal(File, await System.IO.File.ReadAllBytesAsync(file));
            foreach (var wrong in new[] { "INSTALLER", "install", "installer and more" })
            {
                Assert.False(await offer.SaveChecked(new MemoryStream(Encoding.UTF8.GetBytes(wrong)), file));
                Assert.False(System.IO.File.Exists(file), wrong);
            }
        }
        finally
        {
            Directory.Delete(folder, true);
        }
    }

    // WINUP1: the window shows each part; a complete file is not loaded again; a stopped download leaves nothing.
    [Fact]
    public async Task The_download_says_how_far_it_is_and_can_be_stopped()
    {
        var folder = Path.Combine(Path.GetTempPath(), "winup1-" + Guid.NewGuid().ToString("N"));
        var file = Path.Combine(folder, "setup.exe");
        var content = new byte[300 * 1024];
        new Random(1).NextBytes(content);
        var offer = new UpdateOffer("3.2.4", Source, "setup.exe", Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(content)), content.Length);
        try
        {
            Assert.False(await offer.IsThere(file));
            var steps = new List<long>();
            Assert.True(await offer.SaveChecked(new MemoryStream(content), file, default, steps.Add));
            Assert.Equal([128 * 1024, 256 * 1024, 300 * 1024], steps);
            Assert.True(await offer.IsThere(file));

            using var stop = new CancellationTokenSource();
            await Assert.ThrowsAnyAsync<OperationCanceledException>(() => offer.SaveChecked(new MemoryStream(content), file, stop.Token, _ => stop.Cancel()));
            Assert.False(System.IO.File.Exists(file));

            await System.IO.File.WriteAllBytesAsync(file, content[..100]);
            Assert.False(await offer.IsThere(file));
            content[5]++;
            await System.IO.File.WriteAllBytesAsync(file, content);
            Assert.False(await offer.IsThere(file));
        }
        finally
        {
            Directory.Delete(folder, true);
        }
    }

    [Fact]
    public void The_window_of_the_update_names_the_version_and_the_size()
    {
        foreach (var language in Texts.Languages)
        {
            var line = Texts.Get("update.loading", language, "3.2.4", 45, 190);
            foreach (var part in new[] { "3.2.4", "45", "190" }) Assert.Contains(part, line);
        }
        Assert.Contains("Yes", Texts.Get("update.goOnShop", "gu"));
    }
}

public class ShopPcAppTests
{
    [Theory]
    [InlineData("http://localhost:8080", "http://localhost:8080")]
    [InlineData("http://localhost\r\n", "http://localhost")]
    [InlineData(null, "http://localhost")]
    [InlineData("http://evil.test", "http://localhost")]
    public void The_app_on_a_shop_pc_opens_its_own_server_only(string? address, string expected)
    {
        var edition = Edition.Of("grocery", true).At(address);
        Assert.Equal(expected, edition.Server);
        Assert.Equal(expected, new AppSettings { Server = "https://vyompos.in" }.ServerFor(edition));
        Assert.Equal(Edition.Cloud, Edition.Of("grocery").At(address).Server);
        Assert.Contains("runs on this PC", OfflinePage.Html("en", expected, true));
    }

    [Fact]
    public void A_shop_pc_is_offered_its_own_installer()
    {
        var name = "AllInOnePOS-Grocery-ShopPC-Setup-3.6.0.exe";
        var json = $$"""{"version":"3.6.0","installers":[{"edition":"grocery","shop":false,"url":"/app/windows/AllInOnePOS-Grocery-Setup-3.6.0.exe","sha256":"{{new string('b', 64)}}","size":5},{"edition":"grocery","shop":true,"url":"/app/windows/{{name}}","sha256":"{{new string('a', 64)}}","size":9}]}""";
        Assert.Equal(name, UpdateOffer.Read(json, Edition.Of("grocery", true), "3.2.2", Edition.Cloud)!.FileName);
    }

    [Theory]
    [InlineData("{\"pos\":\"AllInOnePOS\",\"name\":\" Shree Kirana \",\"port\":80}", "http://192.168.1.20")]
    [InlineData("{\"pos\":\"AllInOnePOS\",\"name\":\"Shree Kirana\",\"port\":8080}", "http://192.168.1.20:8080")]
    [InlineData("{\"pos\":\"Other\",\"name\":\"x\",\"port\":80}", null)]
    [InlineData("{\"pos\":\"AllInOnePOS\",\"name\":\"x\",\"port\":0}", null)]
    [InlineData("AllInOnePOS?", null)]
    [InlineData("", null)]
    public void The_answer_of_a_shop_pc_is_read(string answer, string? address)
    {
        var shop = ShopSearch.Read(Encoding.UTF8.GetBytes(answer), System.Net.IPAddress.Parse("192.168.1.20"));
        Assert.Equal(address, shop?.Address);
        if (shop is not null) Assert.Equal("Shree Kirana", shop.Name);
    }

    [Fact]
    public async Task No_shop_pc_on_the_network_is_no_answer() =>
        Assert.Null(await ShopSearch.Find(TimeSpan.FromMilliseconds(200), System.Net.IPAddress.Loopback));
}
