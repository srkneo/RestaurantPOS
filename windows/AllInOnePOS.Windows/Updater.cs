using System.Diagnostics;
using AllInOnePOS.Core;

namespace AllInOnePOS.Shell;

// WIN1c: looks for a newer installer on the server, downloads it, checks its SHA-256 and lets it replace this app. The POS
// itself never waits for this: without internet or without an answer nothing happens.
internal sealed class Updater(Edition edition, string folder)
{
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

    public async Task<bool> Install(UpdateOffer offer)
    {
        try
        {
            // The installers of earlier updates are not needed any more.
            if (Directory.Exists(_downloads)) Directory.Delete(_downloads, true);
            var file = Path.Combine(_downloads, offer.FileName);
            using var http = Client(TimeSpan.FromMinutes(30));
            await using (var download = await http.GetStreamAsync(offer.Url))
            {
                if (!await offer.SaveChecked(download, file)) return false;
            }
            // The shop PC installer changes services, so Windows asks for the administrator; it shows its progress and result.
            using var installer = Process.Start(new ProcessStartInfo(file, edition.Shop ? "/SILENT /NORESTART" : "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART") { UseShellExecute = true });
            return installer is not null;
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or IOException or UnauthorizedAccessException or System.ComponentModel.Win32Exception)
        {
            return false;
        }
    }

    private static HttpClient Client(TimeSpan timeout)
    {
        // No redirects: the installer comes from the POS server itself or not at all.
        var http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }) { Timeout = timeout };
        http.DefaultRequestHeaders.UserAgent.ParseAdd($"AllInOnePOS-Windows/{Program.Version}");
        return http;
    }
}
