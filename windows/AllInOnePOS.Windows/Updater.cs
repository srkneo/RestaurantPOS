using System.Diagnostics;
using AllInOnePOS.Core;

namespace AllInOnePOS.Shell;

// WIN1c: looks for a newer installer on the server, downloads it, checks its SHA-256 and lets it replace this app. The POS
// itself never waits for this: without internet or without an answer nothing happens.
internal enum UpdateEnd { Started, Stopped, NotAllowed, Failed }

internal sealed class Updater(Edition edition, string folder)
{
    // The person said No (or closed the question) when Windows asked for the administrator.
    private const int Cancelled = 1223;
    private static readonly TimeSpan Quiet = TimeSpan.FromMinutes(1);
    private readonly string _downloads = Path.Combine(folder, "updates");

    public async Task<UpdateOffer?> Look(string server)
    {
        var source = UpdateOffer.Source(server);
        try
        {
            using var http = Client(TimeSpan.FromSeconds(20));
            using var answer = await http.GetAsync(source + UpdateOffer.ApiPath);
            return answer.IsSuccessStatusCode ? UpdateOffer.Read(await answer.Content.ReadAsStringAsync(), edition, Program.Version, source) : null;
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or IOException)
        {
            return null;
        }
    }

    // step: how many bytes are there; ready: the file is complete and Windows asks next.
    public async Task<UpdateEnd> Install(UpdateOffer offer, Action<long> step, Action ready, CancellationToken stop)
    {
        try
        {
            var file = Path.Combine(_downloads, offer.FileName);
            if (!await offer.IsThere(file) && !await Load(offer, file, step, stop)) return UpdateEnd.Failed;
            if (stop.IsCancellationRequested) return UpdateEnd.Stopped;
            ready();
            // The shop PC installer changes services, so Windows asks for the administrator; it shows its progress and result.
            var start = new ProcessStartInfo(file, edition.Shop ? "/SILENT /NORESTART" : "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART") { UseShellExecute = true };
            // Not on the thread of the window: the question of Windows can stand there for minutes.
            using var installer = await Task.Run(() => Process.Start(start), CancellationToken.None);
            return installer is null ? UpdateEnd.Failed : UpdateEnd.Started;
        }
        catch (System.ComponentModel.Win32Exception e)
        {
            return e.NativeErrorCode == Cancelled ? UpdateEnd.NotAllowed : UpdateEnd.Failed;
        }
        catch (Exception e) when (e is HttpRequestException or OperationCanceledException or IOException or UnauthorizedAccessException)
        {
            return stop.IsCancellationRequested ? UpdateEnd.Stopped : UpdateEnd.Failed;
        }
    }

    private async Task<bool> Load(UpdateOffer offer, string file, Action<long> step, CancellationToken stop)
    {
        // The installers of earlier updates are not needed any more.
        if (Directory.Exists(_downloads)) Directory.Delete(_downloads, true);
        using var http = Client(Quiet);
        // A line that is dead for a minute ends the download; a slow one may take as long as it needs.
        using var alive = CancellationTokenSource.CreateLinkedTokenSource(stop);
        alive.CancelAfter(Quiet);
        await using var download = await http.GetStreamAsync(offer.Url, alive.Token);
        return await offer.SaveChecked(download, file, alive.Token, bytes =>
        {
            alive.CancelAfter(Quiet);
            step(bytes);
        });
    }

    private static HttpClient Client(TimeSpan timeout)
    {
        // No redirects: the installer comes from the POS server itself or not at all.
        var http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }) { Timeout = timeout };
        http.DefaultRequestHeaders.UserAgent.ParseAdd($"AllInOnePOS-Windows/{Program.Version}");
        return http;
    }
}
