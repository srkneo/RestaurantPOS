using AllInOnePOS.Core;

namespace AllInOnePOS.Core.Tests;

public class ShellTests
{
    [Theory]
    [InlineData("""{"edition":"grocery"}""", "grocery", "AllInOne POS Grocery", "/retail/billing", "AllInOnePOS.Grocery")]
    [InlineData("""{ "edition": " Restaurant ", "shop": false }""", "restaurant", "AllInOne POS Restaurant", "/pos", "AllInOnePOS.Restaurant")]
    [InlineData("""{"edition":"grocery","shop":true,"server":"http://localhost:5080"}""", "grocery", "AllInOne POS Grocery", "/retail/billing", "AllInOnePOS.Grocery.Shop")]
    public void Edition_file_sets_name_first_page_and_folder(string json, string key, string name, string start, string folder)
    {
        var edition = Edition.Parse(json);
        Assert.Equal((key, name, start, folder), (edition.Key, edition.Name, edition.StartPath, edition.Folder));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("not json")]
    [InlineData("[]")]
    [InlineData("""{"edition":"pharmacy"}""")]
    [InlineData("""{"edition":"restaurant","server":"http://example.com"}""")]
    public void A_missing_damaged_or_unknown_edition_is_the_restaurant_app_on_the_cloud(string? json)
    {
        Assert.Equal(Edition.Of("restaurant"), Edition.Parse(json));
        Assert.Equal("https://vyompos.in", Edition.Parse(json).Server);
    }

    [Fact]
    public void Each_edition_has_its_own_installer_name()
    {
        Assert.Equal("AllInOnePOS-Restaurant-Setup-3.2.1.exe", Edition.Of("restaurant").InstallerName("3.2.1"));
        Assert.Equal("AllInOnePOS-Grocery-Setup-3.2.1.exe", Edition.Of("grocery").InstallerName("3.2.1"));
        Assert.Equal("AllInOnePOS-Grocery-ShopPC-Setup-3.2.2.exe", Edition.Of("grocery", true).InstallerName("3.2.2"));
    }

    [Theory]
    [InlineData("vyompos.in", "https://vyompos.in")]
    [InlineData(" https://VyomPOS.in/pos?x=1 ", "https://vyompos.in")]
    [InlineData("192.168.1.20", "http://192.168.1.20")]
    [InlineData("192.168.1.20:5080", "http://192.168.1.20:5080")]
    [InlineData("http://10.0.0.5:80", "http://10.0.0.5")]
    [InlineData("shop-pc", "http://shop-pc")]
    [InlineData("http://shop-pc.local:5080", "http://shop-pc.local:5080")]
    [InlineData("https://localhost:7443", "https://localhost:7443")]
    public void An_address_is_cut_down_to_its_server(string typed, string origin) => Assert.Equal((origin, null), ServerAddress.Read(typed));

    [Theory]
    [InlineData(null, ServerAddress.Empty)]
    [InlineData("   ", ServerAddress.Empty)]
    [InlineData("http://vyompos.in", ServerAddress.NeedsHttps)]
    [InlineData("http://8.8.8.8", ServerAddress.NeedsHttps)]
    [InlineData("http://172.32.0.1", ServerAddress.NeedsHttps)]
    [InlineData("https://owner:secret@vyompos.in", ServerAddress.NoSignIn)]
    [InlineData("ftp://vyompos.in", ServerAddress.Wrong)]
    [InlineData("file:///c:/windows", ServerAddress.Wrong)]
    [InlineData("javascript:alert(1)", ServerAddress.Wrong)]
    [InlineData("vyom pos", ServerAddress.Wrong)]
    [InlineData("\\\\server\\share", ServerAddress.Wrong)]
    [InlineData("https://", ServerAddress.Wrong)]
    public void A_wrong_or_unsafe_address_is_refused(string? typed, string problem) => Assert.Equal((null, problem), ServerAddress.Read(typed));

    [Theory]
    [InlineData("https://vyompos.in/print/bill/5?auto=1", LinkPlace.Here)]
    [InlineData("about:blank", LinkPlace.Here)]
    [InlineData("blob:https://vyompos.in/3f2a", LinkPlace.Here)]
    [InlineData("https://wa.me/919800000001?text=Hi", LinkPlace.Browser)]
    [InlineData("tel:+919800000001", LinkPlace.Browser)]
    [InlineData("https://vyompos.in.evil.com/", LinkPlace.Browser)]
    [InlineData("http://vyompos.in/", LinkPlace.Browser)]
    [InlineData("blob:https://evil.com/1", LinkPlace.Nowhere)]
    [InlineData("file:///C:/Windows/System32/calc.exe", LinkPlace.Nowhere)]
    [InlineData("ms-settings:display", LinkPlace.Nowhere)]
    [InlineData("javascript:alert(1)", LinkPlace.Nowhere)]
    public void Only_the_pos_opens_inside_the_app(string link, LinkPlace place) => Assert.Equal(place, LinkPolicy.Of(link, "https://vyompos.in"));

    [Fact]
    public void Settings_come_back_after_a_restart_and_a_damaged_file_starts_again()
    {
        var file = Path.Combine(Path.GetTempPath(), Guid.NewGuid().ToString("N"), "settings.json");
        var edition = Edition.Of("grocery");
        Assert.Equal(new AppSettings(), AppSettings.Load(file));
        var changed = new AppSettings { Server = "http://192.168.1.20:5080", FullScreen = true, StartWithWindows = false, Zoom = 1.2, Language = "gu" };
        Assert.True(changed.Save(file));
        Assert.Equal(changed, AppSettings.Load(file));
        Assert.Equal("http://192.168.1.20:5080", AppSettings.Load(file).ServerFor(edition));

        File.WriteAllText(file, "{\"server\":\"http://exa");
        Assert.Equal(new AppSettings(), AppSettings.Load(file));
        // Values nobody could choose in the menu are put right; an address that is not allowed gives the edition's own.
        File.WriteAllText(file, """{"server":"http://example.com","zoom":9,"language":"fr"}""");
        var odd = AppSettings.Load(file);
        Assert.Equal((2d, null, "https://vyompos.in"), (odd.Zoom, odd.Language, odd.ServerFor(edition)));
        Directory.Delete(Path.GetDirectoryName(file)!, true);
    }

    [Fact]
    public void Saving_where_nothing_can_be_written_does_not_stop_the_app()
    {
        var taken = Path.GetTempFileName();
        Assert.False(new AppSettings().Save(Path.Combine(taken, "settings.json")));
        File.Delete(taken);
    }

    [Fact]
    public void The_page_learns_about_the_app_only_on_the_pos_server()
    {
        var script = PageScript.For("https://vyompos.in", Edition.Of("grocery"), "3.2.1", PrinterInfo.Order(["Office \"HP\" </script>"], null));
        Assert.StartsWith("if (location.origin === \"https://vyompos.in\" && window === window.top) ", script);
        Assert.Contains("\"platform\":\"windows\",\"version\":\"3.2.1\",\"edition\":\"grocery\",\"shop\":false", script);
        Assert.DoesNotContain("</script>", script);
        Assert.Equal("Edg/140 AllInOnePOS-Windows/3.2.1 (grocery)", PageScript.UserAgent("Edg/140", Edition.Of("grocery"), "3.2.1"));
    }

    [Fact]
    public void Receipt_printers_come_first_then_the_default_one()
    {
        var list = PrinterInfo.Order(["Microsoft Print to PDF", "HP LaserJet", "RP-80 Printer", "", "hp laserjet", "EPSON TM-T82"], "HP LaserJet");
        Assert.Equal(["EPSON TM-T82", "RP-80 Printer", "HP LaserJet", "Microsoft Print to PDF"], list.Select(p => p.Name));
        Assert.Equal([true, true, false, false], list.Select(p => p.Receipt));
        Assert.True(list[2].IsDefault);
    }

    [Fact]
    public void Every_text_is_there_in_three_languages()
    {
        foreach (var key in Texts.Keys)
        {
            var texts = Texts.Languages.Select(l => Texts.Get(key, l)).ToList();
            Assert.All(texts, text => Assert.False(string.IsNullOrWhiteSpace(text), key));
            if (key != "about") Assert.Equal(3, texts.Distinct().Count());
        }
        Assert.Equal("gu", Texts.Language(null, "gu-IN"));
        Assert.Equal("hi", Texts.Language("hi", "gu-IN"));
        Assert.Equal("en", Texts.Language("fr", "mr-IN"));
        Assert.Equal("nothing.here", Texts.Get("nothing.here", "en"));
        Assert.Contains("<html lang=\"gu\">", OfflinePage.Html("gu", "https://vyompos.in"));
        Assert.DoesNotContain("<script", OfflinePage.Html("en", "https://a\"><script>alert(1)</script>"));
    }
}
