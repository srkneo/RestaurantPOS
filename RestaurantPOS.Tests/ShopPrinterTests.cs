using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Billing;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // PRN4: on the shop PC edition phones print through the server to a network (port 9100) or USB printer.
    // The cloud has no such printer: 404. Loopback addresses are allowed only by the ShopPrinter:AllowLoopback test setting.
    public class ShopPrinterTests : IClassFixture<WebApplicationFactory<Program>>, IDisposable
    {
        private readonly WebApplicationFactory<Program> _factory;
        private readonly ECDsa _key = ECDsa.Create(ECCurve.NamedCurves.nistP256);

        public ShopPrinterTests(WebApplicationFactory<Program> factory) => _factory = factory;

        public void Dispose() => _key.Dispose();

        private WebApplicationFactory<Program> Build(bool shopPc, bool testAuth = true)
        {
            var dbName = Guid.NewGuid().ToString();
            var settings = shopPc
                ? new Dictionary<string, string?>
                {
                    ["Licence:Required"] = "true",
                    ["Licence:PublicKey"] = Convert.ToBase64String(_key.ExportSubjectPublicKeyInfo()),
                    ["ShopPrinter:AllowLoopback"] = "true"
                }
                : new Dictionary<string, string?> { ["Licence:Required"] = "false" };
            var f = _factory.WithWebHostBuilder(builder =>
            {
                builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(settings));
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                    if (testAuth)
                    {
                        services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                        services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
                    }
                });
            });
            if (shopPc) StoreLease(f);
            return f;
        }

        // A valid signed lease, so the shop PC is not locked (the licence gate would answer 402 to every POST).
        private void StoreLease(WebApplicationFactory<Program> f)
        {
            var now = DateTime.UtcNow;
            var file = POSSystem.Platform.Licence.Sign(new LicencePayload("L1", "Anand Restaurant", "yearly", now, now.AddDays(7), now.AddDays(300), null, null), _key);
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var record = db.LicenceRecords.FirstOrDefault(x => x.Id == 1);
            if (record == null)
            {
                record = new LicenceRecord { Id = 1, DeviceId = "device-1", LastSeenUtc = now };
                db.LicenceRecords.Add(record);
            }
            record.Payload = file.Payload;
            record.Signature = file.Signature;
            db.SaveChanges();
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role)
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", "1");
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            var text = await response.Content.ReadAsStringAsync();
            return JsonDocument.Parse(string.IsNullOrWhiteSpace(text) ? "{}" : text).RootElement.Clone();
        }

        private static object Print(string kind, byte[] data) => new { kind, refId = (int?)null, data = Convert.ToBase64String(data) };

        private static async Task SetPrinter(WebApplicationFactory<Program> f, string target, string? address = null, string? device = null)
        {
            var res = await As(f, "admin").PutAsync("/api/admin/shop-printer", Json(new { printerTarget = target, printerAddress = address, printerDevice = device }));
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        }

        // A fake network printer: accepts one connection and keeps every byte it receives.
        private sealed class FakePrinter : IDisposable
        {
            private readonly TcpListener _listener = new(IPAddress.Loopback, 0);
            public Task<byte[]> Received { get; }
            public int Port { get; }

            public FakePrinter()
            {
                _listener.Start();
                Port = ((IPEndPoint)_listener.LocalEndpoint).Port;
                Received = Task.Run(async () =>
                {
                    using var client = await _listener.AcceptTcpClientAsync();
                    using var stream = client.GetStream();
                    using var buffer = new MemoryStream();
                    await stream.CopyToAsync(buffer);
                    return buffer.ToArray();
                });
            }

            public void Dispose() => _listener.Stop();
        }

        private static int ClosedPort()
        {
            var l = new TcpListener(IPAddress.Loopback, 0);
            l.Start();
            var port = ((IPEndPoint)l.LocalEndpoint).Port;
            l.Stop();
            return port;
        }

        [Theory]
        [InlineData("192.168.1.50:9100", true)]
        [InlineData("192.168.1.50", true)]
        [InlineData("10.0.0.7:9101", true)]
        [InlineData("172.16.4.2:9100", true)]
        [InlineData("172.31.255.1:9100", true)]
        [InlineData("172.32.0.1:9100", false)]
        [InlineData("8.8.8.8:9100", false)]
        [InlineData("abc", false)]
        [InlineData("192.168.1.50:0", false)]
        [InlineData("192.168.1.50:70000", false)]
        [InlineData("192.168.1", false)]
        [InlineData("192.168.1.50:91:00", false)]
        [InlineData("127.0.0.1:9100", false)]
        [InlineData("", false)]
        public void PRN4_Address_Must_Be_On_The_Shop_Network(string address, bool ok)
        {
            Assert.Equal(ok, ShopPrinter.TryParseAddress(address, false, out _, out _));
        }

        [Fact]
        public void PRN4_Default_Port_Is_9100_And_Loopback_Only_With_The_Test_Setting()
        {
            Assert.True(ShopPrinter.TryParseAddress("192.168.1.50", false, out var host, out var port));
            Assert.Equal("192.168.1.50", host);
            Assert.Equal(9100, port);
            Assert.True(ShopPrinter.TryParseAddress("127.0.0.1:9100", true, out _, out _));
        }

        [Theory]
        [InlineData("/dev/usb/lp0", true)]
        [InlineData("/dev/usb/lp9", true)]
        [InlineData("/dev/usb/lp10", false)]
        [InlineData("/etc/passwd", false)]
        [InlineData("/dev/usb/lp0/../x", false)]
        [InlineData("", false)]
        public void PRN4_Usb_Device_Path_Is_Checked(string path, bool ok)
        {
            Assert.Equal(ok, ShopPrinter.IsUsbDevice(path));
        }

        [Fact]
        public async Task PRN4_Cloud_Has_No_Shop_Printer()
        {
            using var f = Build(shopPc: false);
            var res = await As(f, "cashier").PostAsync("/api/print/raw", Json(Print("bill", new byte[] { 27, 64 })));
            Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
            var available = await Read(await As(f, "cashier").GetAsync("/api/print/shop-printer"));
            Assert.False(available.GetProperty("available").GetBoolean());
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "admin").GetAsync("/api/admin/shop-printer")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "admin").PutAsync("/api/admin/shop-printer", Json(new { printerTarget = "none" }))).StatusCode);
        }

        [Fact]
        public async Task PRN4_Unauthenticated_Gets_401()
        {
            using var f = Build(shopPc: false, testAuth: false);
            var res = await f.CreateClient().PostAsync("/api/print/raw", Json(Print("bill", new byte[] { 27, 64 })));
            Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
        }

        [Fact]
        public async Task PRN4_No_Printer_Set_Up_Gives_409_With_Code()
        {
            using var f = Build(shopPc: true);
            var available = await Read(await As(f, "cashier").GetAsync("/api/print/shop-printer"));
            Assert.False(available.GetProperty("available").GetBoolean());
            var res = await As(f, "cashier").PostAsync("/api/print/raw", Json(Print("bill", new byte[] { 27, 64 })));
            Assert.Equal(HttpStatusCode.Conflict, res.StatusCode);
            var body = await Read(res);
            Assert.Equal("no-shop-printer", body.GetProperty("code").GetString());
            Assert.Equal("No printer is set up on the shop PC.", body.GetProperty("message").GetString());
        }

        [Theory]
        [InlineData("8.8.8.8:9100")]
        [InlineData("abc")]
        [InlineData("192.168.1.50:0")]
        public async Task PRN4_Owner_Bad_Address_Gives_400_With_The_Message(string address)
        {
            using var f = Build(shopPc: true);
            var res = await As(f, "admin").PutAsync("/api/admin/shop-printer", Json(new { printerTarget = "network", printerAddress = address }));
            Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
            Assert.Contains("Use a printer address on the shop network, like 192.168.1.50:9100.", await res.Content.ReadAsStringAsync());
        }

        [Fact]
        public async Task PRN4_Owner_Bad_Usb_Path_Gives_400_And_Only_The_Owner_Changes_It()
        {
            using var f = Build(shopPc: true);
            var res = await As(f, "admin").PutAsync("/api/admin/shop-printer", Json(new { printerTarget = "usb", printerDevice = "/etc/passwd" }));
            Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
            Assert.Contains("Use a USB printer device like /dev/usb/lp0.", await res.Content.ReadAsStringAsync());
            var cashier = await As(f, "cashier").PutAsync("/api/admin/shop-printer", Json(new { printerTarget = "usb", printerDevice = "/dev/usb/lp0" }));
            Assert.Equal(HttpStatusCode.Forbidden, cashier.StatusCode);
        }

        [Fact]
        public async Task PRN4_Network_Printer_Gets_The_Bytes_Exactly()
        {
            using var f = Build(shopPc: true);
            using var printer = new FakePrinter();
            await SetPrinter(f, "network", $"127.0.0.1:{printer.Port}");
            var available = await Read(await As(f, "cashier").GetAsync("/api/print/shop-printer"));
            Assert.True(available.GetProperty("available").GetBoolean());
            var bytes = Enumerable.Range(0, 3000).Select(i => (byte)(i % 251)).ToArray();
            var res = await As(f, "cashier").PostAsync("/api/print/raw", Json(Print("bill", bytes)));
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            var received = await printer.Received.WaitAsync(TimeSpan.FromSeconds(5));
            Assert.Equal(bytes, received);
        }

        [Fact]
        public async Task PRN4_Printer_That_Refuses_Gives_502()
        {
            using var f = Build(shopPc: true);
            await SetPrinter(f, "network", $"127.0.0.1:{ClosedPort()}");
            var res = await As(f, "cashier").PostAsync("/api/print/raw", Json(Print("bill", new byte[] { 27, 64 })));
            Assert.Equal(HttpStatusCode.BadGateway, res.StatusCode);
            Assert.Equal("Printer did not answer.", (await Read(res)).GetProperty("message").GetString());
        }

        [Fact]
        public async Task PRN4_Printer_That_Never_Answers_Gives_502_Within_A_Few_Seconds()
        {
            using var f = Build(shopPc: true);
            await SetPrinter(f, "network", "10.255.255.1:9100");
            var watch = Stopwatch.StartNew();
            var res = await As(f, "cashier").PostAsync("/api/print/raw", Json(Print("bill", new byte[] { 27, 64 })));
            watch.Stop();
            Assert.Equal(HttpStatusCode.BadGateway, res.StatusCode);
            Assert.True(watch.Elapsed < TimeSpan.FromSeconds(8), $"took {watch.Elapsed}");
        }

        [Fact]
        public async Task PRN4_Missing_Usb_Printer_Gives_502()
        {
            using var f = Build(shopPc: true);
            await SetPrinter(f, "usb", device: "/dev/usb/lp9");
            var res = await As(f, "cashier").PostAsync("/api/print/raw", Json(Print("bill", new byte[] { 27, 64 })));
            Assert.Equal(HttpStatusCode.BadGateway, res.StatusCode);
            Assert.Equal("USB printer not found on the shop PC.", (await Read(res)).GetProperty("message").GetString());
        }

        [Fact]
        public async Task PRN4_Too_Big_Unknown_Kind_And_Bad_Data_Give_400()
        {
            using var f = Build(shopPc: true);
            await SetPrinter(f, "network", "192.168.1.50:9100");
            var big = await As(f, "cashier").PostAsync("/api/print/raw", Json(Print("bill", new byte[ShopPrinter.MaxBytes + 1])));
            Assert.Equal(HttpStatusCode.BadRequest, big.StatusCode);
            Assert.Equal("The print is too big.", (await Read(big)).GetProperty("message").GetString());
            var kind = await As(f, "cashier").PostAsync("/api/print/raw", Json(Print("poster", new byte[] { 1 })));
            Assert.Equal(HttpStatusCode.BadRequest, kind.StatusCode);
            var bad = await As(f, "cashier").PostAsync("/api/print/raw", Json(new { kind = "bill", data = "not base64!" }));
            Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
            Assert.Equal("The print could not be read.", (await Read(bad)).GetProperty("message").GetString());
        }

        [Fact]
        public async Task PRN4_Kitchen_May_Print_Only_Kots()
        {
            using var f = Build(shopPc: true);
            using var printer = new FakePrinter();
            await SetPrinter(f, "network", $"127.0.0.1:{printer.Port}");
            var bill = await As(f, "kitchen").PostAsync("/api/print/raw", Json(Print("bill", new byte[] { 27, 64 })));
            Assert.Equal(HttpStatusCode.Forbidden, bill.StatusCode);
            var kot = await As(f, "kitchen").PostAsync("/api/print/raw", Json(Print("kot", new byte[] { 27, 64, 75 })));
            Assert.Equal(HttpStatusCode.OK, kot.StatusCode);
            Assert.Equal(new byte[] { 27, 64, 75 }, await printer.Received.WaitAsync(TimeSpan.FromSeconds(5)));
        }

        [Fact]
        public async Task PRN4_Another_Business_Does_Not_See_This_Printer()
        {
            using var f = Build(shopPc: true);
            await SetPrinter(f, "network", "192.168.1.50:9100");
            int otherTenant;
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var tenant = new Tenant { Name = "Other Shop" };
                db.Tenants.Add(tenant);
                db.SaveChanges();
                otherTenant = tenant.Id;
            }
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", "cashier");
            client.DefaultRequestHeaders.Add("X-Test-Tenant", otherTenant.ToString(System.Globalization.CultureInfo.InvariantCulture));
            var res = await client.PostAsync("/api/print/raw", Json(Print("bill", new byte[] { 27, 64 })));
            Assert.Contains(res.StatusCode, new[] { HttpStatusCode.NotFound, HttpStatusCode.Forbidden, HttpStatusCode.Conflict });
            Assert.NotEqual(HttpStatusCode.OK, res.StatusCode);
        }
    }
}
