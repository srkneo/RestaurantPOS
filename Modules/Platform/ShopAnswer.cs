using System;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using POSSystem.Data;

namespace POSSystem.Platform
{
    // WIN2c: a Windows shop PC answers a till that looks for it on the shop's network (AllInOnePOS.Core/ShopSearch.cs) with
    // the name of the business and the port of the POS. Nothing else; signing in is still needed.
    public sealed class ShopAnswer : BackgroundService
    {
        public const int Port = 47815;
        public const string Question = "AllInOnePOS?";

        private readonly IServiceScopeFactory _scopes;
        private readonly IConfiguration _config;
        private readonly ILogger<ShopAnswer> _logger;

        public ShopAnswer(IServiceScopeFactory scopes, IConfiguration config, ILogger<ShopAnswer> logger)
        {
            _scopes = scopes;
            _config = config;
            _logger = logger;
        }

        public static byte[]? Reply(byte[] question, string? name, int port) =>
            question.AsSpan().SequenceEqual(Encoding.ASCII.GetBytes(Question))
                ? JsonSerializer.SerializeToUtf8Bytes(new { pos = "AllInOnePOS", name, port })
                : null;

        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            try
            {
                using var udp = new UdpClient(new IPEndPoint(IPAddress.Any, Port));
                while (!stoppingToken.IsCancellationRequested) await AnswerAsync(udp, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                // The server stops.
            }
            catch (SocketException e)
            {
                // Another program has the port: tills type the address instead.
                _logger.LogWarning(e, "This shop PC cannot be found by itself on the network");
            }
        }

        private async Task AnswerAsync(UdpClient udp, CancellationToken ct)
        {
            try
            {
                var asked = await udp.ReceiveAsync(ct);
                if (Reply(asked.Buffer, null, 0) is null) return;
                using var scope = _scopes.CreateScope();
                var name = await scope.ServiceProvider.GetRequiredService<AppDbContext>().Tenants.AsNoTracking().Where(t => t.Id == 1).Select(t => t.Name).FirstOrDefaultAsync(ct);
                await udp.SendAsync(Reply(asked.Buffer, name, _config.GetValue("Shop:Port", 80))!, asked.RemoteEndPoint, ct);
            }
            catch (SocketException e) when (e.SocketErrorCode == SocketError.ConnectionReset)
            {
                // Windows reports here that an earlier till was gone before its answer came.
            }
        }
    }
}
