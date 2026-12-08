using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Security.Claims;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using POSSystem.Data;
using POSSystem.Platform;

namespace POSSystem.Billing
{
    public record ShopPrinterSettingsDto(string? PrinterTarget, string? PrinterAddress, string? PrinterDevice);
    public record ShopPrintRequest(string? Kind, int? RefId, string? Data);

    // PRN4: on the shop PC edition (Licence:Required) phones and tablets send the ESC/POS bytes of a bill or KOT here, and the
    // server passes them to a printer on the shop network (port 9100) or a USB printer plugged into the PC. Nothing to install
    // on the phones. The cloud cannot reach a shop's network, so there every endpoint here answers 404 (or "not available").
    public static class ShopPrinter
    {
        public const int MaxBytes = 512 * 1024;
        public const string BadAddress = "Use a printer address on the shop network, like 192.168.1.50:9100.";
        public const string BadDevice = "Use a USB printer device like /dev/usb/lp0.";
        public const string BadTarget = "Choose none, network printer or USB printer.";
        public const string TooBig = "The print is too big.";
        public const string Unreadable = "The print could not be read.";
        public const string UnknownKind = "Unknown print kind.";
        public const string OnlyKot = "This screen may print only KOTs.";
        public const string NoPrinter = "No printer is set up on the shop PC.";
        public const string NoAnswer = "Printer did not answer.";
        public const string NoUsb = "USB printer not found on the shop PC.";
        public static readonly string[] Kinds = { "bill", "kot", "credit-note", "day", "test" };
        public static readonly string[] Targets = { "none", "network", "usb" };
        private static readonly string[] Staff = { "cashier", "manager", "admin", "waiter", "kitchen" };
        private static readonly string[] Till = { "cashier", "manager", "admin" };
        private static readonly Regex UsbDevice = new(@"^/dev/usb/lp[0-9]$", RegexOptions.Compiled | RegexOptions.CultureInvariant);
        private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(5);

        // Only addresses on a shop network (10.x, 172.16-31.x, 192.168.x); 127.x only when tests allow it.
        public static bool TryParseAddress(string? text, bool allowLoopback, out string host, out int port)
        {
            host = string.Empty;
            port = 9100;
            if (string.IsNullOrWhiteSpace(text)) return false;
            var parts = text.Trim().Split(':');
            if (parts.Length > 2) return false;
            if (parts[0].Split('.').Length != 4 || !IPAddress.TryParse(parts[0], out var ip) || ip.AddressFamily != AddressFamily.InterNetwork) return false;
            if (parts.Length == 2 && (!int.TryParse(parts[1], NumberStyles.None, CultureInfo.InvariantCulture, out port) || port < 1 || port > 65535)) return false;
            var b = ip.GetAddressBytes();
            var shopNetwork = b[0] == 10 || (b[0] == 172 && b[1] >= 16 && b[1] <= 31) || (b[0] == 192 && b[1] == 168);
            if (!shopNetwork && !(allowLoopback && b[0] == 127)) return false;
            host = ip.ToString();
            return true;
        }

        public static bool IsUsbDevice(string? path) => path != null && UsbDevice.IsMatch(path);

        public static Dictionary<string, string[]> Validate(ShopPrinterSettingsDto dto, bool allowLoopback)
        {
            var errors = new Dictionary<string, string[]>();
            var target = (dto.PrinterTarget ?? "none").Trim().ToLowerInvariant();
            if (!Targets.Contains(target)) errors["printerTarget"] = new[] { BadTarget };
            if (target == "network" && !TryParseAddress(dto.PrinterAddress, allowLoopback, out _, out _)) errors["printerAddress"] = new[] { BadAddress };
            if (target == "usb" && !IsUsbDevice(dto.PrinterDevice?.Trim())) errors["printerDevice"] = new[] { BadDevice };
            return errors;
        }

        public static async Task<string?> SendTcp(string host, int port, byte[] data, CancellationToken ct)
        {
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            cts.CancelAfter(Timeout);
            using var client = new TcpClient();
            try
            {
                await client.ConnectAsync(IPAddress.Parse(host), port, cts.Token);
                var stream = client.GetStream();
                await stream.WriteAsync(data, cts.Token);
                await stream.FlushAsync(cts.Token);
                client.Client.Shutdown(SocketShutdown.Send);
                return null;
            }
            catch (Exception e) when (e is SocketException or OperationCanceledException or IOException)
            {
                return NoAnswer;
            }
        }

        public static async Task<string?> WriteUsb(string? device, byte[] data, CancellationToken ct)
        {
            if (!IsUsbDevice(device)) return NoUsb;
            try
            {
                await using var file = new FileStream(device!, FileMode.Open, FileAccess.Write, FileShare.ReadWrite);
                await file.WriteAsync(data, ct);
                await file.FlushAsync(ct);
                return null;
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or OperationCanceledException)
            {
                return NoUsb;
            }
        }

        private static bool AllowLoopback(IConfiguration config) =>
            string.Equals(config["ShopPrinter:AllowLoopback"], "true", StringComparison.OrdinalIgnoreCase);

        private static Task<POSSystem.Models.Outlet?> LoadOutlet(AppDbContext db) =>
            db.Outlets.FirstOrDefaultAsync(o => o.Id == db.CurrentOutletId && o.TenantId == db.CurrentTenantId);

        private static ShopPrinterSettingsDto DtoOf(POSSystem.Models.OutletSettings s) =>
            new(s.ShopPrinterTarget, s.ShopPrinterAddress, s.ShopPrinterDevice);

        private static IResult Message(int status, string message, string? code = null) =>
            code == null ? Results.Json(new { message }, statusCode: status) : Results.Json(new { code, message }, statusCode: status);

        public static WebApplication MapShopPrinterEndpoints(this WebApplication app)
        {
            app.MapGet("/api/print/shop-printer", async (AppDbContext db, LicenceService licence) =>
            {
                if (!licence.Required) return Results.Ok(new { available = false });
                var outlet = await LoadOutlet(db);
                var target = outlet?.GetSettings().ShopPrinterTarget ?? "none";
                return Results.Ok(new { available = target is "network" or "usb" });
            })
                .RequireAuthorization(p => p.RequireRole(Staff))
                .WithName("GetShopPrinterAvailable").WithSummary("Whether phones can print through the shop PC printer");

            var admin = app.MapGroup("/api/admin/shop-printer").RequireAuthorization(p => p.RequireRole("admin")).WithTags("Settings");

            admin.MapGet("/", async (AppDbContext db, LicenceService licence) =>
            {
                if (!licence.Required) return Results.NotFound();
                var outlet = await LoadOutlet(db);
                return outlet == null ? Results.NotFound() : Results.Ok(DtoOf(outlet.GetSettings()));
            }).WithName("GetShopPrinter").WithSummary("Printer on the shop PC: none, network address or USB device");

            admin.MapPut("/", async (ShopPrinterSettingsDto dto, AppDbContext db, LicenceService licence, IConfiguration config) =>
            {
                if (!licence.Required) return Results.NotFound();
                var errors = Validate(dto, AllowLoopback(config));
                if (errors.Count > 0) return Results.ValidationProblem(errors);
                var outlet = await LoadOutlet(db);
                if (outlet == null) return Results.NotFound();
                var settings = outlet.GetSettings();
                settings.ShopPrinterTarget = (dto.PrinterTarget ?? "none").Trim().ToLowerInvariant();
                settings.ShopPrinterAddress = settings.ShopPrinterTarget == "network" ? dto.PrinterAddress?.Trim() : settings.ShopPrinterAddress;
                settings.ShopPrinterDevice = settings.ShopPrinterTarget == "usb" ? dto.PrinterDevice?.Trim() : settings.ShopPrinterDevice;
                outlet.Settings = settings.ToJson();
                await db.SaveChangesAsync();
                return Results.Ok(DtoOf(settings));
            }).WithName("SetShopPrinter").WithSummary("Set the printer on the shop PC");

            app.MapPost("/api/print/raw", async (ShopPrintRequest? request, ClaimsPrincipal user, AppDbContext db, LicenceService licence,
                IConfiguration config, CancellationToken ct) =>
            {
                if (!licence.Required) return Results.NotFound();
                var kind = (request?.Kind ?? string.Empty).Trim().ToLowerInvariant();
                if (!Kinds.Contains(kind)) return Message(400, UnknownKind);
                // Kitchen and waiter screens print KOTs only; bills and reports need the till roles.
                if (kind != "kot" && !Till.Any(user.IsInRole)) return Message(403, OnlyKot);
                var text = request?.Data ?? string.Empty;
                if (text.Length > (MaxBytes / 3 + 2) * 4) return Message(400, TooBig);
                byte[] data;
                try { data = Convert.FromBase64String(text); }
                catch (FormatException) { return Message(400, Unreadable); }
                if (data.Length == 0) return Message(400, Unreadable);
                if (data.Length > MaxBytes) return Message(400, TooBig);

                var outlet = await LoadOutlet(db);
                if (outlet == null) return Results.NotFound();
                var settings = outlet.GetSettings();
                string? error;
                if (settings.ShopPrinterTarget == "network" && TryParseAddress(settings.ShopPrinterAddress, AllowLoopback(config), out var host, out var port))
                    error = await SendTcp(host, port, data, ct);
                else if (settings.ShopPrinterTarget == "usb" && IsUsbDevice(settings.ShopPrinterDevice))
                    error = await WriteUsb(settings.ShopPrinterDevice, data, ct);
                else
                    return Message(409, NoPrinter, "no-shop-printer");
                return error == null ? Results.Ok(new { printed = true }) : Message(502, error);
            })
                .RequireAuthorization(p => p.RequireRole(Staff))
                .WithName("PrintOnShopPc").WithSummary("Send ESC/POS bytes to the printer on the shop PC (shop PC edition only)");

            return app;
        }
    }
}
