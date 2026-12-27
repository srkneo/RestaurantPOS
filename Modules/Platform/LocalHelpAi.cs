using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace POSSystem.Platform
{
    // Billing goes first: while an order, a bill or a payment is saved, and 3 seconds after it, the AI helper of the shop PC does nothing.
    public sealed class HelpAiPause : IStartupFilter
    {
        public static readonly TimeSpan Quiet = TimeSpan.FromSeconds(3);
        private readonly TimeProvider _time;
        private readonly LicenceService _licence;
        private readonly object _lock = new();
        private DateTimeOffset _until = DateTimeOffset.MinValue;
        private CancellationTokenSource? _running;

        public HelpAiPause(TimeProvider time, LicenceService licence)
        {
            _time = time;
            _licence = licence;
        }

        public static bool IsWork(string method, PathString path) =>
            !HttpMethods.IsGet(method) && !HttpMethods.IsHead(method) && !HttpMethods.IsOptions(method) && path.StartsWithSegments("/api") && !path.StartsWithSegments("/api/help");

        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
        {
            if (_licence.Required)
            {
                app.Use(async (context, go) =>
                {
                    if (!IsWork(context.Request.Method, context.Request.Path))
                    {
                        await go();
                        return;
                    }
                    Work();
                    await go();
                    Work();
                });
            }
            next(app);
        };

        public void Work()
        {
            CancellationTokenSource? running;
            lock (_lock)
            {
                _until = _time.GetUtcNow() + Quiet;
                (running, _running) = (_running, null);
            }
            running?.Cancel();
        }

        // The right to work for one question, or null: the till is busy, or another question is being answered.
        public CancellationTokenSource? Begin(CancellationToken ct)
        {
            lock (_lock)
            {
                if (_running is not null || _time.GetUtcNow() < _until) return null;
                return _running = CancellationTokenSource.CreateLinkedTokenSource(ct);
            }
        }

        public void End(CancellationTokenSource turn)
        {
            lock (_lock)
            {
                if (_running == turn) _running = null;
            }
            turn.Dispose();
        }
    }

    // The running model: an address on this PC only, with a key that is new at every start.
    public sealed record HelpAiAddress(Uri Url, string Key);

    public interface IHelpAiProgram
    {
        // Starts it when it is not running; ends when it can answer. Null = it does not start on this PC.
        Task<HelpAiAddress?> StartAsync(CancellationToken ct);
        void Stop();
    }

    // Runs llama.cpp next to the POS, with low priority and half of the processor, and closes it when nobody asked for a while.
    public sealed class HelpAiProgram : IHelpAiProgram, IDisposable
    {
        private static readonly TimeSpan StartTime = TimeSpan.FromMinutes(2);
        private readonly HelpAiFiles _files;
        private readonly ILogger<HelpAiProgram> _log;
        private readonly SemaphoreSlim _one = new(1, 1);
        private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(5) };
        private readonly HelpAiSettings _settings;
        private Process? _process;
        private HelpAiAddress? _address;

        public HelpAiProgram(HelpAiFiles files, ILogger<HelpAiProgram> log) : this(files, log, HelpAiSettings.Current) { }

        public HelpAiProgram(HelpAiFiles files, ILogger<HelpAiProgram> log, HelpAiSettings settings)
        {
            _files = files;
            _log = log;
            _settings = settings;
        }

        public static int Threads(int processors) => Math.Clamp(processors / 2, 1, 8);

        public async Task<HelpAiAddress?> StartAsync(CancellationToken ct)
        {
            await _one.WaitAsync(ct);
            try
            {
                if (_process is { HasExited: false }) return _address;
                Stop();
                if (_files.StartFile() is not { } program) return null;
                CloseOld(program);
                var address = new HelpAiAddress(new Uri($"http://127.0.0.1:{FreePort()}/"), Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(24)));
                var start = new ProcessStartInfo(program) { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.GetDirectoryName(program)! };
                foreach (var part in new[] { "--model", _files.ModelFile, "--host", "127.0.0.1", "--port", address.Url.Port.ToString(), "--threads", Threads(Environment.ProcessorCount).ToString() }.Concat(_settings.Arguments)) start.ArgumentList.Add(part);
                // Not on the command line, where every program of the PC could read it.
                start.Environment["LLAMA_API_KEY"] = address.Key;
                _process = Process.Start(start);
                if (_process is null) return null;
                _process.PriorityClass = ProcessPriorityClass.BelowNormal;
                _address = await AnswersAsync(address, ct) ? address : null;
                if (_address is null) Stop();
                return _address;
            }
            catch (Exception e) when (e is System.ComponentModel.Win32Exception or InvalidOperationException or IOException)
            {
                _log.LogWarning("The AI helper does not start: {Reason}", e.Message);
                Stop();
                return null;
            }
            finally { _one.Release(); }
        }

        // It loads the model from the disk first; on a slow PC that takes some seconds.
        private async Task<bool> AnswersAsync(HelpAiAddress address, CancellationToken ct)
        {
            var clock = Stopwatch.StartNew();
            while (clock.Elapsed < StartTime && _process is { HasExited: false })
            {
                try
                {
                    using var health = await _http.GetAsync(new Uri(address.Url, "health"), ct);
                    if (health.IsSuccessStatusCode) return true;
                }
                catch (Exception e) when (e is HttpRequestException or TaskCanceledException && !ct.IsCancellationRequested)
                {
                    // Not yet.
                }
                await Task.Delay(250, ct);
            }
            _log.LogWarning("The AI helper did not start in time.");
            return false;
        }

        private static int FreePort()
        {
            using var listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            return ((IPEndPoint)listener.LocalEndpoint).Port;
        }

        // Left over from a POS that was closed hard: it would hold a GB of memory for nothing.
        private static void CloseOld(string program)
        {
            foreach (var old in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(program)))
            {
                using (old)
                {
                    try
                    {
                        if (string.Equals(old.MainModule?.FileName, program, StringComparison.OrdinalIgnoreCase)) old.Kill(true);
                    }
                    catch (Exception e) when (e is System.ComponentModel.Win32Exception or InvalidOperationException or NotSupportedException)
                    {
                        // Not ours, or closed already.
                    }
                }
            }
        }

        public void Stop()
        {
            var process = Interlocked.Exchange(ref _process, null);
            _address = null;
            if (process is null) return;
            try
            {
                if (!process.HasExited) process.Kill(true);
            }
            catch (Exception e) when (e is System.ComponentModel.Win32Exception or InvalidOperationException)
            {
                // Closed already.
            }
            process.Dispose();
        }

        public void Dispose()
        {
            Stop();
            _http.Dispose();
        }
    }

    // HELP2, shop PC: the model on this PC. Nothing leaves it, and it works without internet.
    public sealed class LocalHelpAi : IHelpAi
    {
        private readonly HelpAiFiles _files;
        private readonly IHelpAiProgram _program;
        private readonly HelpAiPause _pause;
        private readonly TimeProvider _time;
        private readonly HttpClient _http;
        private readonly HelpAiSettings _settings;
        private long _used;
        private int _starting;

        public LocalHelpAi(HelpAiFiles files, IHelpAiProgram program, HelpAiPause pause, TimeProvider time) : this(files, program, pause, time, new HttpClient(), HelpAiSettings.Current) { }

        public LocalHelpAi(HelpAiFiles files, IHelpAiProgram program, HelpAiPause pause, TimeProvider time, HttpClient http, HelpAiSettings settings)
        {
            _files = files;
            _program = program;
            _pause = pause;
            _time = time;
            _http = http;
            _settings = settings;
        }

        // Help was opened: the model starts in the background, so that it is there when the question is typed.
        public Task<bool> ReadyAsync(int business, CancellationToken ct)
        {
            if (!_files.Ready) return Task.FromResult(false);
            Used();
            if (Interlocked.Exchange(ref _starting, 1) == 0)
                _ = Task.Run(async () =>
                {
                    try { await _program.StartAsync(CancellationToken.None); }
                    finally { Volatile.Write(ref _starting, 0); }
                }, CancellationToken.None);
            return Task.FromResult(true);
        }

        private void Used() => Interlocked.Exchange(ref _used, _time.GetUtcNow().UtcTicks);

        // Every minute, by the worker: closed when nobody asked for a while, and when the owner removed it.
        public void CloseWhenIdle()
        {
            var idle = _time.GetUtcNow().UtcTicks - Interlocked.Read(ref _used);
            if (!_files.Ready || idle > TimeSpan.FromMinutes(_settings.StopAfterMinutes).Ticks) _program.Stop();
        }

        public async Task<HelpAiReply?> AskAsync(HelpAiQuestion question, CancellationToken ct)
        {
            if (!_files.Ready || _pause.Begin(ct) is not { } turn) return null;
            turn.CancelAfter(TimeSpan.FromSeconds(_settings.Seconds));
            try
            {
                Used();
                if (await _program.StartAsync(turn.Token) is not { } address) return null;
                using var request = new HttpRequestMessage(HttpMethod.Post, new Uri(address.Url, "v1/chat/completions"))
                {
                    Content = new StringContent(JsonSerializer.Serialize(new Dictionary<string, object>
                    {
                        ["messages"] = new object[] { new { role = "system", content = _settings.Instructions }, new { role = "user", content = HelpAiRules.Prompt(question) } },
                        ["grammar"] = HelpAiRules.Grammar(question),
                        ["temperature"] = 0,
                        ["max_tokens"] = 30,
                        ["cache_prompt"] = true,
                        ["chat_template_kwargs"] = new { enable_thinking = false },
                    }), Encoding.UTF8, "application/json")
                };
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", address.Key);
                using var response = await _http.SendAsync(request, turn.Token);
                if (!response.IsSuccessStatusCode) return null;
                using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync(turn.Token));
                var said = body.RootElement.GetProperty("choices")[0].GetProperty("message").GetProperty("content").GetString();
                return new HelpAiReply(HelpAiRules.Pick(said, question));
            }
            catch (Exception e) when (e is HttpRequestException or OperationCanceledException or JsonException or KeyNotFoundException or InvalidOperationException or IndexOutOfRangeException)
            {
                return null;
            }
            finally
            {
                _pause.End(turn);
            }
        }
    }

    // Brings the files in the background, a few minutes after the start, and closes the model when nobody asks.
    public sealed class HelpAiWorker : BackgroundService
    {
        private readonly HelpAiFiles _files;
        private readonly LocalHelpAi _ai;
        private readonly IHelpAiProgram _program;
        private readonly ILogger<HelpAiWorker> _log;

        public HelpAiWorker(HelpAiFiles files, LocalHelpAi ai, IHelpAiProgram program, ILogger<HelpAiWorker> log)
        {
            _files = files;
            _ai = ai;
            _program = program;
            _log = log;
        }

        protected override async Task ExecuteAsync(CancellationToken stop)
        {
            if (!_files.Offered) return;
            try
            {
                await Task.WhenAll(LoadAsync(stop), CloseAsync(stop));
            }
            catch (OperationCanceledException) { }
            finally
            {
                _program.Stop();
            }
        }

        private async Task LoadAsync(CancellationToken stop)
        {
            await _files.WaitAsync(TimeSpan.FromMinutes(3), stop);
            while (!stop.IsCancellationRequested)
            {
                if (!_files.State().Wanted) _program.Stop();
                var ready = false;
                try { ready = await _files.RunAsync(stop); }
                catch (Exception e) when (e is not OperationCanceledException) { _log.LogWarning(e, "The files of the AI helper are not complete"); }
                await _files.WaitAsync(ready ? TimeSpan.FromHours(6) : TimeSpan.FromMinutes(5), stop);
            }
        }

        private async Task CloseAsync(CancellationToken stop)
        {
            using var timer = new PeriodicTimer(TimeSpan.FromMinutes(1));
            while (await timer.WaitForNextTickAsync(stop)) _ai.CloseWhenIdle();
        }
    }
}
