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
}
