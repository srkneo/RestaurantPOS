using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.Configuration;

namespace POSSystem.Platform
{
    public enum InternetCost { Free, ByAmount, Unknown }

    // What the AI helper wants to know about the PC. Tests play it.
    public interface IHelpAiPc
    {
        long MemoryGb { get; }
        long FreeDiskGb(string folder);
        // A mobile hotspot or another connection where every GB counts.
        InternetCost Internet();
    }

    // The owner's choice and what is done, in help-ai/state.json in the data folder of the shop PC. The installer writes the first one.
    // Problem: "disk" (too full) or "damaged" (the SHA-256 is another one); then it waits until the owner tries again.
    public sealed record HelpAiState(bool Wanted = false, bool MobileData = false, string[]? Checked = null, string? Problem = null);

    // state: "off", "waiting" (starts by itself), "askData" (mobile data: waits for a yes), "loading" (percent), "failed" or "ready".
    public sealed record HelpAiPcDto(bool Offered, string State = "off", decimal Gigabytes = 0, int Percent = 0, string? Problem = null);

    // HELP2, shop PC: gets the program and the model once from the internet, or from the USB disk that the installer copied. Goes on
    // where it stopped, checks the SHA-256 and never touches billing. A POS update keeps the files; only another model is fetched again.
    public sealed class HelpAiFiles
    {
        private static readonly JsonSerializerOptions Json = JsonSerializerOptions.Web;
        private readonly HttpClient _http;
        private readonly IHelpAiPc _pc;
        private readonly HelpAiSettings _settings;
        private readonly object _lock = new();
        private readonly bool _here;
        private CancellationTokenSource _change = new();
        private long _loaded;
        private string _doing = "waiting";

        public HelpAiFiles(HttpClient http, IHelpAiPc pc, IConfiguration config, LicenceService licence) : this(http, pc, config, licence, HelpAiSettings.Current) { }

        public HelpAiFiles(HttpClient http, IHelpAiPc pc, IConfiguration config, LicenceService licence, HelpAiSettings settings)
        {
            _http = http;
            _pc = pc;
            _settings = settings;
            var backups = config["Shop:Backups"];
            // Only the Windows shop PC (WIN2) has this folder; the cloud and Docker shop PCs never offer the download.
            _here = licence.Required && !string.IsNullOrWhiteSpace(config["Shop:Edition"]) && !string.IsNullOrWhiteSpace(backups);
            Folder = _here ? Path.Combine(Path.GetDirectoryName(Path.GetFullPath(backups!))!, "help-ai") : "";
        }

        public string Folder { get; }
        private string StateFile => Path.Combine(Folder, "state.json");
        public string ModelFile => Path.Combine(Folder, _settings.Model.File);
        private string ProgramFolder => Path.Combine(Folder, "program-" + (_settings.Program.Sha256 + "00000000")[..8]);

        public bool Offered => _here && _settings.Released && _pc.MemoryGb >= _settings.MinMemoryGb;
        public bool Ready => Offered && State() is { Wanted: true } state && _settings.Files.All(f => Has(state, f)) && StartFile() is not null;
        public string? StartFile() => Directory.Exists(ProgramFolder) ? Directory.EnumerateFiles(ProgramFolder, _settings.Start, SearchOption.AllDirectories).FirstOrDefault() : null;

        public HelpAiState State()
        {
            lock (_lock)
            {
                try
                {
                    return File.Exists(StateFile) ? JsonSerializer.Deserialize<HelpAiState>(File.ReadAllText(StateFile), Json) ?? new() : new();
                }
                catch (Exception e) when (e is JsonException or IOException)
                {
                    return new();
                }
            }
        }

        private HelpAiState Write(Func<HelpAiState, HelpAiState> change)
        {
            lock (_lock)
            {
                var state = change(State());
                Directory.CreateDirectory(Folder);
                var next = StateFile + ".new";
                File.WriteAllText(next, JsonSerializer.Serialize(state, Json));
                File.Move(next, StateFile, true);
                return state;
            }
        }

        public HelpAiPcDto Describe()
        {
            if (!Offered) return new HelpAiPcDto(false);
            var state = State();
            if (!state.Wanted) return new HelpAiPcDto(true, "off", _settings.Gigabytes);
            if (Ready) return new HelpAiPcDto(true, "ready", _settings.Gigabytes, 100);
            if (state.Problem is not null) return new HelpAiPcDto(true, "failed", _settings.Gigabytes, 0, state.Problem);
            var all = _settings.Files.Sum(f => f.Bytes);
            var percent = all == 0 ? 0 : (int)Math.Min(99, (Interlocked.Read(ref _loaded) + _settings.Files.Where(f => Has(state, f)).Sum(f => f.Bytes)) * 100 / all);
            return new HelpAiPcDto(true, _doing, _settings.Gigabytes, percent);
        }

        // Add (also "try again" and "yes, with mobile data") or remove. Works at once; the files come in the background.
        public HelpAiPcDto Choose(bool wanted, bool mobileData)
        {
            if (!Offered) throw new ArgumentException("This PC has no AI helper. The Help box works without it.");
            Write(s => s with { Wanted = wanted, MobileData = mobileData, Problem = null, Checked = wanted ? s.Checked : null });
            Interlocked.Exchange(ref _change, new CancellationTokenSource()).Cancel();
            return Describe();
        }

        // Ends when the owner has chosen something new, or after the time.
        public async Task WaitAsync(TimeSpan time, CancellationToken stop)
        {
            using var either = CancellationTokenSource.CreateLinkedTokenSource(stop, _change.Token);
            try { await Task.Delay(time, either.Token); }
            catch (OperationCanceledException) when (!stop.IsCancellationRequested) { }
        }

        private bool Has(HelpAiState state, HelpAiFile file) =>
            state.Checked?.Contains(file.Sha256) == true && File.Exists(Path.Combine(Folder, file.File)) && new FileInfo(Path.Combine(Folder, file.File)).Length == file.Bytes;

        // One round: everything that is missing. True = ready.
        public async Task<bool> RunAsync(CancellationToken stop)
        {
            if (!Offered) return false;
            if (!State().Wanted)
            {
                Remove();
                return false;
            }
            if (Ready) return true;
            if (State().Problem is not null) return false;
            using var either = CancellationTokenSource.CreateLinkedTokenSource(stop, _change.Token);
            try
            {
                foreach (var file in _settings.Files) if (!Has(State(), file) && !await GetAsync(file, either.Token)) return false;
                Unpack();
                Tidy();
                return Ready;
            }
            catch (OperationCanceledException) when (!stop.IsCancellationRequested)
            {
                return false; // The owner removed it, or the internet stopped: the next round goes on from here.
            }
            catch (Exception e) when (e is HttpRequestException or IOException or UnauthorizedAccessException or InvalidDataException)
            {
                _doing = "waiting";
                return false;
            }
        }

        private async Task<bool> GetAsync(HelpAiFile file, CancellationToken ct)
        {
            var whole = Path.Combine(Folder, file.File);
            var part = whole + ".part";
            // A whole file that is already here came with the installer from a USB disk.
            if (File.Exists(whole) && new FileInfo(whole).Length == file.Bytes && await Check(whole, file, ct)) return true;
            File.Delete(whole);
            if (File.Exists(part) && new FileInfo(part).Length > file.Bytes) File.Delete(part);
            Interlocked.Exchange(ref _loaded, File.Exists(part) ? new FileInfo(part).Length : 0);
            if (_pc.FreeDiskGb(Folder) < _settings.MinFreeDiskGb)
            {
                Write(s => s with { Problem = "disk" });
                return false;
            }
            if (!State().MobileData && _pc.Internet() != InternetCost.Free)
            {
                _doing = "askData";
                return false;
            }
            _doing = "loading";
            if (Interlocked.Read(ref _loaded) < file.Bytes) await LoadAsync(file, part, ct);
            if (new FileInfo(part).Length < file.Bytes) return false;
            if (!await Check(part, file, ct))
            {
                File.Delete(part);
                Write(s => s with { Problem = "damaged" });
                return false;
            }
            File.Move(part, whole, true);
            return true;
        }

        private async Task LoadAsync(HelpAiFile file, string part, CancellationToken ct)
        {
            var from = Interlocked.Read(ref _loaded);
            using var request = new HttpRequestMessage(HttpMethod.Get, file.Url);
            if (from > 0) request.Headers.Range = new RangeHeaderValue(from, null);
            using var response = await _http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
            response.EnsureSuccessStatusCode();
            // A server that can not go on in the middle sends the file from its start.
            var goesOn = response.StatusCode == HttpStatusCode.PartialContent && response.Content.Headers.ContentRange?.From == from;
            await using var to = new FileStream(part, goesOn ? FileMode.Append : FileMode.Create, FileAccess.Write, FileShare.Read);
            Interlocked.Exchange(ref _loaded, goesOn ? from : 0);
            await using var stream = await response.Content.ReadAsStreamAsync(ct);
            var buffer = new byte[1 << 16];
            while (true)
            {
                // Internet that went away in the middle must not keep this waiting for ever.
                using var silence = CancellationTokenSource.CreateLinkedTokenSource(ct);
                silence.CancelAfter(TimeSpan.FromMinutes(1));
                var read = await stream.ReadAsync(buffer, silence.Token);
                if (read == 0) return;
                await to.WriteAsync(buffer.AsMemory(0, read), ct);
                if (Interlocked.Add(ref _loaded, read) > file.Bytes) throw new InvalidDataException("The file is bigger than it should be.");
            }
        }

        private async Task<bool> Check(string path, HelpAiFile file, CancellationToken ct)
        {
            await using (var stream = File.OpenRead(path))
                if (!string.Equals(Convert.ToHexStringLower(await SHA256.HashDataAsync(stream, ct)), file.Sha256, StringComparison.Ordinal)) return false;
            Write(s => s with { Checked = (s.Checked ?? Array.Empty<string>()).Append(file.Sha256).Distinct().ToArray() });
            Interlocked.Exchange(ref _loaded, 0);
            return true;
        }

        private void Unpack()
        {
            if (StartFile() is not null) return;
            var next = ProgramFolder + ".new";
            if (Directory.Exists(next)) Directory.Delete(next, true);
            // Refuses names that point outside of the folder.
            ZipFile.ExtractToDirectory(Path.Combine(Folder, _settings.Program.File), next);
            if (Directory.Exists(ProgramFolder)) Directory.Delete(ProgramFolder, true);
            Directory.Move(next, ProgramFolder);
            if (StartFile() is null) Write(s => s with { Problem = "damaged" });
        }

        // Files of a model or a program from before.
        private void Tidy()
        {
            var keep = _settings.Files.Select(f => f.File).Append(Path.GetFileName(StateFile)).ToHashSet(StringComparer.OrdinalIgnoreCase);
            foreach (var file in Directory.GetFiles(Folder).Where(f => !keep.Contains(Path.GetFileName(f)))) File.Delete(file);
            foreach (var folder in Directory.GetDirectories(Folder).Where(f => f != ProgramFolder)) Directory.Delete(folder, true);
        }

        private void Remove()
        {
            _doing = "waiting";
            Interlocked.Exchange(ref _loaded, 0);
            if (!Directory.Exists(Folder)) return;
            try
            {
                foreach (var file in Directory.GetFiles(Folder).Where(f => f != StateFile)) File.Delete(file);
                foreach (var folder in Directory.GetDirectories(Folder)) Directory.Delete(folder, true);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                // The model is still closing; the next round takes the rest away.
            }
        }
    }

    public sealed class HelpAiPc : IHelpAiPc
    {
        public long MemoryGb
        {
            get
            {
                // The memory that is built in. Windows itself counts less, because the screen takes a part of it.
                if (OperatingSystem.IsWindows() && GetPhysicallyInstalledSystemMemory(out var kilobytes)) return kilobytes >> 20;
                return GC.GetGCMemoryInfo().TotalAvailableMemoryBytes >> 30;
            }
        }

        public long FreeDiskGb(string folder) => new DriveInfo(Path.GetPathRoot(Path.GetFullPath(folder))!).AvailableFreeSpace >> 30;

        public InternetCost Internet()
        {
            if (!OperatingSystem.IsWindows()) return InternetCost.Unknown;
            try
            {
                var manager = (INetworkCostManager)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("DCB00C01-570F-4A9B-8D69-199FDBA5723B"))!)!;
                manager.GetCost(out var cost, IntPtr.Zero);
                Marshal.ReleaseComObject(manager);
                return Of(cost);
            }
            catch (Exception e) when (e is COMException or InvalidCastException or UnauthorizedAccessException)
            {
                return InternetCost.Unknown;
            }
        }

        // NLM_CONNECTION_COST of Windows: 1 = no limit, 2 = a data pack, 4 = paid by amount; the high bits: over the limit, roaming, nearly used up.
        public static InternetCost Of(uint cost) => (cost & 0xFFFF0000u & ~0x20000u) != 0 || (cost & 6) != 0 ? InternetCost.ByAmount : (cost & 1) != 0 ? InternetCost.Free : InternetCost.Unknown;

        [DllImport("kernel32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool GetPhysicallyInstalledSystemMemory(out long kilobytes);

        [ComImport, Guid("DCB00008-570F-4A9B-8D69-199FDBA5723B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface INetworkCostManager
        {
            void GetCost(out uint cost, IntPtr address);
        }
    }
}
