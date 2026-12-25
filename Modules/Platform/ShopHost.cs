using System;
using System.IO;
using System.Linq;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;

namespace POSSystem.Platform
{
    // WIN2a (22 Dec 2026): the same server as a Windows service on a shop PC, without Docker and nginx. The service starts it
    // with --shop <data folder>: settings (shop.json) and logs live there, and the server sends the screens itself.
    // Without --shop (the cloud, Docker shop PCs, development, tests) nothing here changes anything.
    public static class ShopHost
    {
        public const string Argument = "--shop";
        public const string SettingsFile = "shop.json";
        public const string LogsVariable = "POS_LOGS";

        // The page may only run its own scripts; the same rules as ClientApp/ClientApp/nginx.conf (ShopHostTests compares them).
        public const string PagePolicy = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https://cdn.pixabay.com; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

        public static string? HomeOf(string[] args)
        {
            var at = Array.IndexOf(args, Argument);
            return at >= 0 && at + 1 < args.Length && !string.IsNullOrWhiteSpace(args[at + 1]) ? args[at + 1] : null;
        }

        // Call first, before the log is set up. A Windows service starts in System32, so the program folder is named here.
        public static WebApplicationOptions Options(string[] args)
        {
            if (HomeOf(args) is not { } home) return new WebApplicationOptions { Args = args };
            Directory.CreateDirectory(home);
            Environment.SetEnvironmentVariable(LogsVariable, Path.Combine(home, "logs"));
            Directory.SetCurrentDirectory(home);
            var rest = args.Where((_, i) => i != Array.IndexOf(args, Argument) && i != Array.IndexOf(args, Argument) + 1).ToArray();
            return new WebApplicationOptions { Args = rest, ContentRootPath = AppContext.BaseDirectory };
        }

        public static void AddShopHost(this WebApplicationBuilder builder, string[] args)
        {
            if (HomeOf(args) is not { } home) return;
            builder.Configuration.AddJsonFile(Path.Combine(home, SettingsFile), optional: false, reloadOnChange: false);
            builder.Host.UseWindowsService(o => o.ServiceName = "AllInOnePOS");
        }

        // The built screens (Shop:WebRoot): files with a hash in their name for a year, everything else always checked again,
        // no source maps, and every other address opens the app, as nginx does in the cloud.
        public static void UseShopScreens(this WebApplication app)
        {
            var root = app.Configuration["Shop:WebRoot"];
            if (string.IsNullOrWhiteSpace(root)) return;
            root = Path.GetFullPath(root, AppContext.BaseDirectory);
            var files = new PhysicalFileProvider(root);
            var types = new FileExtensionContentTypeProvider { Mappings = { [".webmanifest"] = "application/manifest+json" } };

            app.Use(async (context, next) =>
            {
                var path = context.Request.Path;
                if (IsServer(path) || !(HttpMethods.IsGet(context.Request.Method) || HttpMethods.IsHead(context.Request.Method)))
                {
                    await next();
                    return;
                }
                var headers = context.Response.Headers;
                headers.XContentTypeOptions = "nosniff";
                headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
                var name = path.Value ?? "/";
                var file = files.GetFileInfo(name);
                var found = file.Exists && !file.IsDirectory && !name.EndsWith(".map", StringComparison.OrdinalIgnoreCase);
                if (!found && (path.StartsWithSegments("/assets") || name.EndsWith(".map", StringComparison.OrdinalIgnoreCase)))
                {
                    context.Response.StatusCode = StatusCodes.Status404NotFound;
                    return;
                }
                if (!found) file = files.GetFileInfo("index.html");
                var stamp = $"\"{file.LastModified.ToUnixTimeSeconds():x}-{file.Length:x}\"";
                headers.ETag = stamp;
                if (path.StartsWithSegments("/assets"))
                {
                    headers.CacheControl = "public, max-age=31536000, immutable";
                }
                else
                {
                    headers.CacheControl = "no-cache";
                    headers.ContentSecurityPolicy = PagePolicy;
                }
                if (context.Request.Headers.IfNoneMatch.ToString() == stamp)
                {
                    context.Response.StatusCode = StatusCodes.Status304NotModified;
                    return;
                }
                context.Response.ContentType = types.TryGetContentType(file.Name, out var type) ? type : "application/octet-stream";
                context.Response.ContentLength = file.Length;
                if (HttpMethods.IsGet(context.Request.Method)) await context.Response.SendFileAsync(file, context.RequestAborted);
            });
        }

        private static bool IsServer(PathString path) =>
            path.StartsWithSegments("/api") || path.StartsWithSegments("/health") || path.StartsWithSegments("/orderHub");
    }
}
