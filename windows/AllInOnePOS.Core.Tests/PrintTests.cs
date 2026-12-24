using System.Text.Json;
using AllInOnePOS.Core;
using Xunit;

namespace AllInOnePOS.Core.Tests;

public class PrintTests
{
    private static string Text(object message) => JsonSerializer.Serialize(message, Json.Options);

    [Fact]
    public void A_receipt_and_a_page_are_read()
    {
        var bytes = PrintMessage.Read(Text(new { type = "print", id = "pos-1", printer = "RP-80", widthMm = 58, bytes = new byte[] { 27, 64 } }));
        Assert.Equal([27, 64], bytes!.Bytes!);
        Assert.Equal(("pos-1", "RP-80", 58d, false), (bytes.Id, bytes.Printer, bytes.WidthMm, bytes.WantsList));
        var page = PrintMessage.Read(Text(new { type = "print", id = "pos-2", printer = "HP", html = "<b>x</b>", widthMm = 9000 }));
        Assert.Equal(("<b>x</b>", 80d), (page!.Html, page.WidthMm));
        Assert.True(PrintMessage.Read(Text(new { type = "printers", id = "pos-3" }))!.WantsList);
    }

    public static TheoryData<string?> NotOurs => new()
    {
        null, "", "retry", "{", "[]", "null", "{\"type\":\"print\"}",
        Text(new { type = "print", id = "a", printer = "HP" }),
        Text(new { type = "print", id = "a", printer = "", html = "x" }),
        Text(new { type = "print", id = "a", printer = "HP", html = "x", bytes = new byte[] { 1 } }),
        Text(new { type = "print", id = "a", printer = "HP", bytes = "not base64!" }),
        Text(new { type = "print", id = new string('a', 41), printer = "HP", html = "x" }),
        Text(new { type = "print", id = "a", printer = new string('p', 300), html = "x" }),
        Text(new { type = "print", id = "a", printer = "HP", html = new string('x', PrintMessage.MaxHtml + 1) }),
        Text(new { type = "run", id = "a", printer = "HP", html = "x" }),
    };

    [Theory]
    [MemberData(nameof(NotOurs), DisableDiscoveryEnumeration = true)]
    public void Anything_else_gets_no_answer(string? text) => Assert.Null(PrintMessage.Read(text));

    [Fact]
    public void Only_a_printer_that_windows_has()
    {
        var message = PrintMessage.Read(Text(new { type = "print", id = "a", printer = "rp-80", html = "x" }))!;
        Assert.Equal("RP-80", message.NameIn(["HP", "RP-80"]));
        Assert.Null(message.NameIn(["HP"]));
        Assert.Null((message with { Printer = @"\\evil\share" }).NameIn(["HP", "RP-80"]));
    }

    [Fact]
    public void Answers_the_web_app_understands()
    {
        Assert.Equal("{\"id\":\"a\",\"ok\":true}", PrintMessage.Done("a"));
        Assert.Equal("{\"id\":\"a\",\"ok\":false,\"code\":\"windowsOffline\"}", PrintMessage.Problem("a", PrintMessage.Offline));
        Assert.Contains("\"printers\":[{\"name\":\"RP-80\",\"isDefault\":false,\"receipt\":true}]", PrintMessage.List("a", PrinterInfo.Order(["RP-80"], null)));
    }

    [Fact]
    public void Roll_paper_is_as_long_as_the_receipt()
    {
        Assert.Equal(3.15, RollPaper.WidthInches(80), 2);
        Assert.Equal(10.2, RollPaper.HeightInches(960, 80), 2);
        Assert.Equal(3.25, RollPaper.HeightInches(10, 80), 2);
        Assert.Equal(118, RollPaper.HeightInches(1e9, 80));
    }
}
