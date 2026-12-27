using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // HELP2, shop PC: the download (goes on after a break, checked with SHA-256, asks before it uses mobile data), and a model that
    // steps aside while a bill is made. The internet, the PC and the model are played.
    public sealed class HelpAiShopPcTests : IDisposable
    {
        private readonly string _home = Path.Combine(Path.GetTempPath(), "help2-" + Guid.NewGuid().ToString("N"));
        private readonly PlayedPc _pc = new();
        private readonly PlayedInternet _internet = new();
        private readonly byte[] _model = RandomNumberGenerator.GetBytes(300_000);
        private readonly byte[] _program;
        private readonly HelpAiSettings _settings;

        public HelpAiShopPcTests()
        {
            using (var zip = new MemoryStream())
            {
                using (var archive = new ZipArchive(zip, ZipArchiveMode.Create, true))
                using (var entry = archive.CreateEntry("build/bin/llama-server.exe").Open()) entry.Write("program"u8);
                _program = zip.ToArray();
            }
            _settings = new HelpAiSettings(true, Named("program.zip", _program), Named("model.gguf", _model), "llama-server.exe", new[] { "--parallel", "1" }, 8, 10, 20, 2, 10, "Pick one.");
            _internet.Files["/program.zip"] = _program;
            _internet.Files["/model.gguf"] = _model;
        }

        public void Dispose()
        {
            if (Directory.Exists(_home)) Directory.Delete(_home, true);
        }

        private static HelpAiFile Named(string file, byte[] bytes) => new(file, "MIT", "https://files.example/" + file, file, bytes.Length, Convert.ToHexStringLower(SHA256.HashData(bytes)));

        private sealed class PlayedPc : IHelpAiPc
        {
            public long MemoryGb { get; set; } = 8;
            public long Disk { get; set; } = 100;
            public InternetCost Cost { get; set; } = InternetCost.Free;
            public long FreeDiskGb(string folder) => Disk;
            public InternetCost Internet() => Cost;
        }

        private sealed class PlayedInternet : HttpMessageHandler
        {
            public readonly Dictionary<string, byte[]> Files = new();
            public readonly List<string> Asked = new();
            public int? BreakAfter { get; set; }
            public bool CanGoOn { get; set; } = true;
            public bool Down { get; set; }

            protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
            {
                var from = request.Headers.Range?.Ranges.Single().From ?? 0;
                Asked.Add($"{request.RequestUri!.AbsolutePath} {from}");
                if (Down) throw new HttpRequestException("no internet");
                var all = Files[request.RequestUri.AbsolutePath];
                if (!CanGoOn) from = 0;
                Stream body = new MemoryStream(all, (int)from, all.Length - (int)from);
                if (BreakAfter is { } most) body = new Breaks(body, most);
                var response = new HttpResponseMessage(from > 0 ? HttpStatusCode.PartialContent : HttpStatusCode.OK) { Content = new StreamContent(body) };
                if (from > 0) response.Content.Headers.ContentRange = new ContentRangeHeaderValue(from, all.Length - 1, all.Length);
                return Task.FromResult(response);
            }
        }

        // The Wi-Fi goes away in the middle.
        private sealed class Breaks(Stream inner, int most) : Stream
        {
            private int _left = most;
            public override int Read(byte[] buffer, int offset, int count)
            {
                if (_left <= 0) throw new IOException("connection lost");
                var read = inner.Read(buffer, offset, Math.Min(count, _left));
                _left -= read;
                return read;
            }
            public override bool CanRead => true;
            public override bool CanSeek => false;
            public override bool CanWrite => false;
            public override long Length => throw new NotSupportedException();
            public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }
            public override void Flush() { }
            public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
            public override void SetLength(long value) => throw new NotSupportedException();
            public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
        }

        private LicenceService Licence(bool shop = true) => new(null!, null!, Config(shop), TimeProvider.System);
        private IConfiguration Config(bool shop = true) => new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["Licence:Required"] = "true",
            ["Shop:Edition"] = shop ? "grocery" : null,
            ["Shop:Backups"] = shop ? Path.Combine(_home, "backups") : null
        }).Build();
        private HelpAiFiles Files(HelpAiSettings? settings = null, bool shop = true) => new(new HttpClient(_internet), _pc, Config(shop), Licence(shop), settings ?? _settings);
        private string At(string name) => Path.Combine(_home, "help-ai", name);

        [Fact]
        public async Task The_owner_adds_it_and_it_is_ready_after_the_download()
        {
            var files = Files();
            Assert.Equal("off", files.Describe().State);
            Assert.False(await files.RunAsync(default));
            Assert.Empty(_internet.Asked);
            files.Choose(true, false);
            Assert.True(await files.RunAsync(default));
            Assert.Equal(("ready", 100), (files.Describe().State, files.Describe().Percent));
            Assert.Equal(_model, File.ReadAllBytes(files.ModelFile));
            Assert.Equal("program", File.ReadAllText(files.StartFile()!));
            // A restart, and a POS update with the same model, ask for nothing.
            Assert.True(await Files().RunAsync(default));
            Assert.Equal(2, _internet.Asked.Count);
        }

        [Fact]
        public async Task A_break_in_the_middle_goes_on_from_there()
        {
            var files = Files();
            files.Choose(true, false);
            _internet.BreakAfter = 100_000;
            Assert.False(await files.RunAsync(default));
            Assert.False(files.Ready);
            Assert.InRange(files.Describe().Percent, 1, 99);
            _internet.Down = true;
            Assert.False(await files.RunAsync(default));
            Assert.Equal("waiting", files.Describe().State);
            (_internet.Down, _internet.BreakAfter) = (false, null);
            Assert.True(await Files().RunAsync(default)); // also after the PC was off
            Assert.Equal("/model.gguf 100000", _internet.Asked[^1]);
            Assert.Equal(_model, File.ReadAllBytes(files.ModelFile));
        }

        [Fact]
        public async Task A_server_that_can_not_go_on_sends_the_whole_file_again()
        {
            var files = Files();
            files.Choose(true, false);
            _internet.BreakAfter = 100_000;
            await files.RunAsync(default);
            (_internet.BreakAfter, _internet.CanGoOn) = (null, false);
            Assert.True(await files.RunAsync(default));
            Assert.Equal(_model, File.ReadAllBytes(files.ModelFile));
        }

        [Fact]
        public async Task Another_file_than_ours_is_never_used()
        {
            var other = (byte[])_model.Clone();
            other[5] ^= 1;
            _internet.Files["/model.gguf"] = other;
            var files = Files();
            files.Choose(true, false);
            Assert.False(await files.RunAsync(default));
            Assert.Equal(("failed", "damaged"), (files.Describe().State, files.Describe().Problem));
            Assert.False(File.Exists(files.ModelFile));
            var asked = _internet.Asked.Count;
            Assert.False(await files.RunAsync(default));
            Assert.Equal(asked, _internet.Asked.Count); // not again and again: it waits for the owner
            _internet.Files["/model.gguf"] = _model;
            files.Choose(true, false);
            Assert.True(await files.RunAsync(default));
        }

        [Fact]
        public async Task A_file_that_is_too_big_is_stopped()
        {
            _internet.Files["/model.gguf"] = _model.Concat(new byte[200_000]).ToArray();
            var files = Files();
            files.Choose(true, false);
            Assert.False(await files.RunAsync(default));
            Assert.False(files.Ready);
        }

        [Theory]
        [InlineData(InternetCost.ByAmount)]
        [InlineData(InternetCost.Unknown)]
        public async Task Mobile_data_waits_for_a_yes(InternetCost cost)
        {
            _pc.Cost = cost;
            var files = Files();
            files.Choose(true, false);
            Assert.False(await files.RunAsync(default));
            Assert.Equal("askData", files.Describe().State);
            Assert.Empty(_internet.Asked);
            files.Choose(true, true);
            Assert.True(await files.RunAsync(default));
        }

        [Theory]
        [InlineData(0u, InternetCost.Unknown)]
        [InlineData(1u, InternetCost.Free)]
        [InlineData(0x20001u, InternetCost.Free)] // busy, but free
        [InlineData(2u, InternetCost.ByAmount)]
        [InlineData(4u, InternetCost.ByAmount)]
        [InlineData(0x10002u, InternetCost.ByAmount)]
        [InlineData(0x40001u, InternetCost.ByAmount)] // roaming
        public void What_windows_says_about_the_connection(uint said, InternetCost cost) => Assert.Equal(cost, HelpAiPc.Of(said));

        [Fact]
        public async Task Files_from_the_usb_disk_need_no_internet()
        {
            Directory.CreateDirectory(At(""));
            File.WriteAllBytes(At("model.gguf"), _model);
            File.WriteAllBytes(At("program.zip"), _program);
            File.WriteAllText(At("state.json"), "{\"wanted\":true}"); // as the installer writes it
            (_internet.Down, _pc.Cost) = (true, InternetCost.ByAmount);
            Assert.True(await Files().RunAsync(default));
            Assert.Empty(_internet.Asked);
        }

        [Fact]
        public async Task A_full_disk_is_said_and_nothing_is_loaded()
        {
            _pc.Disk = 9;
            var files = Files();
            files.Choose(true, false);
            Assert.False(await files.RunAsync(default));
            Assert.Equal(("failed", "disk"), (files.Describe().State, files.Describe().Problem));
            Assert.Empty(_internet.Asked);
        }

        [Fact]
        public async Task Removing_it_gives_the_disk_back()
        {
            var files = Files();
            files.Choose(true, false);
            await files.RunAsync(default);
            files.Choose(false, false);
            Assert.False(files.Ready);
            await files.RunAsync(default);
            Assert.Equal(new[] { "state.json" }, Directory.GetFileSystemEntries(At("")).Select(Path.GetFileName));
            Assert.Equal("off", files.Describe().State);
        }

        [Fact]
        public async Task Another_model_in_a_new_version_replaces_the_old_one()
        {
            var files = Files();
            files.Choose(true, false);
            await files.RunAsync(default);
            var bigger = RandomNumberGenerator.GetBytes(400_000);
            _internet.Files["/bigger.gguf"] = bigger;
            var next = Files(_settings with { Model = Named("bigger.gguf", bigger) });
            Assert.False(next.Ready);
            Assert.True(await next.RunAsync(default));
            Assert.Equal("/bigger.gguf 0", _internet.Asked[^1]);
            Assert.False(File.Exists(At("model.gguf")));
        }

        [Fact]
        public void It_is_only_offered_on_a_strong_windows_shop_pc_and_after_the_release()
        {
            Assert.True(Files().Describe().Offered);
            Assert.False(Files(_settings with { Released = false }).Describe().Offered);
            Assert.False(Files(shop: false).Describe().Offered);
            _pc.MemoryGb = 7;
            Assert.False(Files().Describe().Offered);
            Assert.Throws<ArgumentException>(() => Files().Choose(true, false));
        }

        private sealed class PlayedProgram : IHelpAiProgram
        {
            public int Stops;
            public HelpAiAddress? Address { get; set; } = new(new Uri("http://127.0.0.1:9/"), "the key");
            public Task<HelpAiAddress?> StartAsync(CancellationToken ct) => Task.FromResult(Address);
            public void Stop() => Stops++;
        }

        private sealed class PlayedModel : HttpMessageHandler
        {
            public string? Body;
            public string? Key;
            public Func<CancellationToken, Task<string>> Says { get; set; } = _ => Task.FromResult("add-staff");

            protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
            {
                Body = await request.Content!.ReadAsStringAsync(ct);
                Key = request.Headers.Authorization?.Parameter;
                Assert.Equal("/v1/chat/completions", request.RequestUri!.AbsolutePath);
                var said = JsonSerializer.Serialize(new { choices = new[] { new { message = new { content = await Says(ct) } } } });
                return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(said, Encoding.UTF8, "application/json") };
            }
        }

        private sealed class Clock : TimeProvider
        {
            public DateTimeOffset Now { get; set; } = new(2026, 12, 24, 10, 0, 0, TimeSpan.Zero);
            public override DateTimeOffset GetUtcNow() => Now;
        }

        private readonly Clock _clock = new();
        private readonly PlayedModel _answers = new();
        private readonly PlayedProgram _runs = new();
        private static readonly HelpAiQuestion Question = HelpAiRules.Check(new AskHelpAi("waiter umerva che", new[] { new HelpAiChoice("add-staff", "How do I add a waiter?"), new HelpAiChoice("add-dish", "How do I add a dish?") }), 1)!;

        private async Task<(LocalHelpAi Ai, HelpAiPause Pause, HelpAiFiles Files)> Running()
        {
            var files = Files();
            files.Choose(true, false);
            Assert.True(await files.RunAsync(default));
            var pause = new HelpAiPause(_clock, Licence());
            return (new LocalHelpAi(files, _runs, pause, _clock, new HttpClient(_answers), _settings), pause, files);
        }

        [Fact]
        public async Task The_model_on_the_pc_picks_one_id_of_the_list()
        {
            var (ai, _, _) = await Running();
            Assert.True(await ai.ReadyAsync(1, default));
            Assert.Equal("add-staff", (await ai.AskAsync(Question, default))!.Id);
            var sent = JsonDocument.Parse(_answers.Body!).RootElement;
            Assert.Equal("root ::= \"add-staff\" | \"add-dish\" | \"none\"", sent.GetProperty("grammar").GetString());
            Assert.Equal(HelpAiRules.Prompt(Question), sent.GetProperty("messages")[1].GetProperty("content").GetString());
            Assert.Equal("the key", _answers.Key);
            _answers.Says = _ => Task.FromResult("none");
            Assert.Null((await ai.AskAsync(Question, default))!.Id);
        }

        [Fact]
        public async Task Without_the_files_or_when_it_does_not_start_there_is_no_answer()
        {
            var ai = new LocalHelpAi(Files(), _runs, new HelpAiPause(_clock, Licence()), _clock, new HttpClient(_answers), _settings);
            Assert.False(await ai.ReadyAsync(1, default));
            Assert.Null(await ai.AskAsync(Question, default));
            (ai, _, _) = await Running();
            _runs.Address = null;
            Assert.Null(await ai.AskAsync(Question, default));
            Assert.Null(_answers.Body);
        }

        [Fact]
        public async Task It_stops_at_once_when_a_bill_is_made_and_waits_three_seconds()
        {
            var (ai, pause, _) = await Running();
            var asked = new TaskCompletionSource();
            _answers.Says = async ct => { asked.SetResult(); await Task.Delay(Timeout.Infinite, ct); return ""; };
            var answer = ai.AskAsync(Question, default);
            await asked.Task;
            var clock = System.Diagnostics.Stopwatch.StartNew();
            pause.Work();
            Assert.Null(await answer);
            Assert.InRange(clock.Elapsed.TotalSeconds, 0, 1);
            _answers.Says = _ => Task.FromResult("add-staff");
            Assert.Null(await ai.AskAsync(Question, default));
            _clock.Now += TimeSpan.FromSeconds(3);
            Assert.NotNull(await ai.AskAsync(Question, default));
        }

        [Fact]
        public async Task A_slow_model_ends_after_its_time_and_the_next_question_works()
        {
            var (ai, _, _) = await Running();
            _answers.Says = async ct => { await Task.Delay(Timeout.Infinite, ct); return ""; };
            Assert.Null(await ai.AskAsync(Question, default));
            _answers.Says = _ => Task.FromResult("add-dish");
            Assert.Equal("add-dish", (await ai.AskAsync(Question, default))!.Id);
        }

        [Fact]
        public async Task It_is_closed_after_ten_minutes_without_a_question()
        {
            var (ai, _, files) = await Running();
            await ai.AskAsync(Question, default);
            _clock.Now += TimeSpan.FromMinutes(9);
            ai.CloseWhenIdle();
            Assert.Equal(0, _runs.Stops);
            _clock.Now += TimeSpan.FromMinutes(2);
            ai.CloseWhenIdle();
            Assert.Equal(1, _runs.Stops);
            await ai.AskAsync(Question, default);
            files.Choose(false, false);
            ai.CloseWhenIdle();
            Assert.Equal(2, _runs.Stops);
        }

        [Theory]
        [InlineData("POST", "/api/orders/5/bill", true)]
        [InlineData("POST", "/api/bills/7/payments", true)]
        [InlineData("POST", "/api/retail/sales", true)]
        [InlineData("PUT", "/api/orders/5", true)]
        [InlineData("GET", "/api/orders", false)]
        [InlineData("POST", "/api/help/ai", false)]
        [InlineData("POST", "/orderHub/negotiate", false)]
        public void What_goes_before_the_ai(string method, string path, bool first) => Assert.Equal(first, HelpAiPause.IsWork(method, new PathString(path)));

        [Theory]
        [InlineData(1, 1)]
        [InlineData(4, 2)]
        [InlineData(12, 6)]
        [InlineData(64, 8)]
        public void It_uses_half_of_the_processor(int has, int uses) => Assert.Equal(uses, HelpAiProgram.Threads(has));
    }

    // The addresses, on a server that is not a shop PC.
    public class HelpAiShopPcAddressTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public HelpAiShopPcAddressTests(WebApplicationFactory<Program> factory) => _factory = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
        {
            services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
            services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
            services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase("help2-pc"));
            services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
            services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
        }));

        private HttpClient As(string role)
        {
            var client = _factory.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", "1");
            return client;
        }

        [Fact]
        public async Task On_the_website_nothing_is_offered_for_a_shop_pc()
        {
            Assert.False((await As("admin").GetFromJsonAsync<HelpAiPcDto>("/api/help/ai/pc"))!.Offered);
            Assert.Equal(HttpStatusCode.BadRequest, (await As("admin").PutAsJsonAsync("/api/help/ai/pc", new { wanted = true, mobileData = false })).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await As("cashier").GetAsync("/api/help/ai/pc")).StatusCode);
        }
    }
}
