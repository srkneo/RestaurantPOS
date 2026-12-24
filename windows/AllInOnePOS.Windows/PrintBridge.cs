using AllInOnePOS.Core;
using Microsoft.Web.WebView2.Core;

namespace AllInOnePOS.Shell;

// WIN1b: answers the print messages of the POS page, one print after the other.
internal sealed class PrintBridge(Control owner, CoreWebView2 core, string documentName) : IDisposable
{
    private readonly SemaphoreSlim _one = new(1, 1);
    private readonly PagePrinter _pages = new(owner, core.Environment);

    public async Task Answer(PrintMessage message)
    {
        // Out of the browser's own event first: it must not wait for a second web view.
        await Task.Yield();
        if (message.WantsList)
        {
            Reply(PrintMessage.List(message.Id, Printers.List()));
            return;
        }
        await _one.WaitAsync();
        try
        {
            await Print(message);
            Reply(PrintMessage.Done(message.Id));
        }
        catch (PrintException problem)
        {
            Reply(PrintMessage.Problem(message.Id, problem.Code, problem.Message));
        }
        catch (Exception problem) when (problem is TimeoutException or System.Runtime.InteropServices.COMException or InvalidOperationException or ArgumentException)
        {
            Reply(PrintMessage.Problem(message.Id, PrintMessage.Failed, problem.Message));
        }
        finally
        {
            _one.Release();
        }
    }

    private async Task Print(PrintMessage message)
    {
        var printers = Printers.List();
        var name = message.NameIn(printers.Select(p => p.Name)) ?? throw new PrintException(PrintMessage.NoPrinter, "Windows does not have this printer");
        if (message.Bytes is not null)
        {
            // The spooler can wait for a printer; the window must not.
            await Task.Run(() => RawPrinter.Print(name, message.Bytes, documentName));
            return;
        }
        if (RawPrinter.IsOffline(name)) throw new PrintException(PrintMessage.Offline, "The printer is offline");
        await _pages.Print(name, message.Html!, message.WidthMm, printers.First(p => p.Name == name).Receipt);
    }

    private void Reply(string json)
    {
        if (!owner.IsDisposed) core.PostWebMessageAsJson(json);
    }

    public void Dispose()
    {
        _one.Dispose();
        _pages.Dispose();
    }
}
