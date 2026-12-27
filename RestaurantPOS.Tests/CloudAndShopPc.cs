using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Http;
using POSSystem.Data;
using POSSystem.Platform;

namespace RestaurantPOS.Tests
{
    // The server on the website and the server of a shop PC, both real, with an internet line between them that a test can cut.
    public sealed class CloudAndShopPc : IDisposable
    {
        public sealed class Phone : IOtpSender
        {
            public ConcurrentQueue<string> Texts { get; } = new();
            public bool Broken { get; set; }
            public bool Ready => false;
            public Task<bool> SendAsync(string text, CancellationToken ct = default)
            {
                if (Broken) throw new HttpRequestException("no telegram");
                Texts.Enqueue(text);
                return Task.FromResult(true);
            }
        }

        public sealed class Line(WebApplicationFactory<Program> cloud) : HttpMessageHandler
        {
            public bool Cut { get; set; }
            // The cloud does what it was asked, but its answer does not arrive.
            public bool LoseAnswer { get; set; }
            private HttpMessageInvoker? _to;

            protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
            {
                if (Cut) throw new HttpRequestException("no internet");
                var answer = await (_to ??= new HttpMessageInvoker(cloud.Server.CreateHandler())).SendAsync(request, ct);
                return LoseAnswer ? throw new HttpRequestException("connection lost") : answer;
            }
        }

        public sealed class Clock : TimeProvider
        {
            public TimeSpan Later { get; set; }
            public override DateTimeOffset GetUtcNow() => DateTimeOffset.UtcNow + Later;
        }

        // Every shop PC of a test is a computer of its own; on Windows they would all have the number of this one.
        private sealed class OwnPc : PcNumber
        {
            private readonly string _number = Guid.NewGuid().ToString("N");
            public override string? Read() => _number;
        }

        // The test server knows no address; the first set-up works only on the PC itself.
        private sealed class OnThisPc : IStartupFilter
        {
            public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
            {
                app.Use((context, go) =>
                {
                    context.Connection.RemoteIpAddress ??= IPAddress.Loopback;
                    return go(context);
                });
                next(app);
            };
        }

        private readonly WebApplicationFactory<Program> _factory;
        public ECDsa Key { get; } = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        public Phone Telegram { get; } = new();
        // One clock for both servers.
        public Clock Time { get; } = new();

        public CloudAndShopPc(WebApplicationFactory<Program> factory) => _factory = factory;

        public void Dispose() => Key.Dispose();

        public WebApplicationFactory<Program> Build(Dictionary<string, string?> settings, HttpMessageHandler? line = null)
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder =>
            {
                builder.UseSetting("App:Version", "3.2.8");
                builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(settings));
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                    services.RemoveAll<IOtpSender>();
                    services.AddSingleton<IOtpSender>(Telegram);
                    services.AddSingleton<IStartupFilter, OnThisPc>();
                    services.RemoveAll<TimeProvider>();
                    services.AddSingleton<TimeProvider>(Time);
                    services.RemoveAll<PcNumber>();
                    services.AddSingleton<PcNumber>(new OwnPc());
                    if (line is not null)
                        services.ConfigureHttpClientDefaults(client => client.ConfigurePrimaryHttpMessageHandler(() => line));
                    // A busy computer may be slow: only a line that a test has cut means no internet.
                    services.PostConfigureAll<HttpClientFactoryOptions>(o => o.HttpClientActions.Add(client => client.Timeout = TimeSpan.FromMinutes(5)));
                    // The workers would talk to the cloud in the middle of a test.
                    foreach (var worker in services.Where(d => d.ImplementationType == typeof(LicenceRenewalWorker) || d.ImplementationType == typeof(FeedbackWorker)).ToList()) services.Remove(worker);
                    services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                    services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
                });
            });
        }

        public WebApplicationFactory<Program> Cloud() => Build(new() { ["Licence:PrivateKey"] = Convert.ToBase64String(Key.ExportPkcs8PrivateKey()), ["RateLimits:LoginPerMinute"] = "1000" });

        // edition: a Windows shop PC (it works long without internet); null: the older one with Docker.
        public WebApplicationFactory<Program> ShopPc(HttpMessageHandler line, string? edition = null) => Build(new()
        {
            ["Licence:Required"] = "true", ["Licence:PublicKey"] = Convert.ToBase64String(Key.ExportSubjectPublicKeyInfo()), ["Licence:ServerUrl"] = "http://cloud.test",
            ["Shop:Edition"] = edition, ["Shop:Setup"] = edition is null ? null : "true"
        }, line);

        public static HttpClient As(WebApplicationFactory<Program> f, string role, int tenant = 1)
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant.ToString());
            client.DefaultRequestHeaders.UserAgent.ParseAdd("Mozilla/5.0");
            return client;
        }

        public static void Change(WebApplicationFactory<Program> f, Action<AppDbContext> change)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            change(db);
            db.SaveChanges();
        }

        public static T Read<T>(WebApplicationFactory<Program> f, Func<AppDbContext, T> read)
        {
            using var scope = f.Services.CreateScope();
            return read(scope.ServiceProvider.GetRequiredService<AppDbContext>());
        }
    }
}
