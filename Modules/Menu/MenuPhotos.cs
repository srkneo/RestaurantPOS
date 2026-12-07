using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using POSSystem.Models;

namespace POSSystem.Menu
{
    // Storage, validation, serving and cache versioning for menu item photos (IMG1a).
    public static class MenuPhotos
    {
        public const int MaxPhotoBytes = 300 * 1024;
        private const string BadFileMessage = "Use a JPEG, PNG or WebP photo up to 300 KB.";

        public static string? DetectImageType(byte[] b)
        {
            if (b.Length >= 8 && b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47
                && b[4] == 0x0D && b[5] == 0x0A && b[6] == 0x1A && b[7] == 0x0A) return "image/png";
            if (b.Length >= 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF) return "image/jpeg";
            if (b.Length >= 12 && b[0] == (byte)'R' && b[1] == (byte)'I' && b[2] == (byte)'F' && b[3] == (byte)'F'
                && b[8] == (byte)'W' && b[9] == (byte)'E' && b[10] == (byte)'B' && b[11] == (byte)'P') return "image/webp";
            return null;
        }

        // Microsecond-aligned strictly increasing ticks so PostgreSQL timestamptz and tight tests never tie.
        public static long NextVersionTicks(long? previousTicks)
        {
            var nowUs = (DateTime.UtcNow.Ticks / 10) * 10;
            return previousTicks.HasValue && nowUs <= previousTicks.Value ? previousTicks.Value + 10 : nowUs;
        }

        public sealed record PhotoMeta(long Version, string? Credit, string? CreditUrl);

        public static async Task<Dictionary<int, PhotoMeta>> MetaFor(AppDbContext db, IReadOnlyCollection<int> itemIds)
        {
            if (itemIds.Count == 0) return new Dictionary<int, PhotoMeta>();
            var rows = await db.MenuItemPhotos.AsNoTracking()
                .Where(p => itemIds.Contains(p.MenuItemId))
                .Select(p => new { p.MenuItemId, p.UpdatedAt, p.Credit, p.CreditUrl })
                .ToListAsync();
            return rows.ToDictionary(x => x.MenuItemId, x => new PhotoMeta(x.UpdatedAt.Ticks, x.Credit, x.CreditUrl));
        }

        public static async Task<Dictionary<int, long>> VersionsFor(AppDbContext db, IReadOnlyCollection<int> itemIds)
        {
            var meta = await MetaFor(db, itemIds);
            return meta.ToDictionary(kv => kv.Key, kv => kv.Value.Version);
        }

        public static async Task<MenuItemPhoto?> FindPhotoForOutlet(AppDbContext db, int itemId, int outletId) =>
            await (
                from p in db.MenuItemPhotos.AsNoTracking()
                join m in db.MenuItems.AsNoTracking() on p.MenuItemId equals m.Id
                where m.Id == itemId && !m.IsDeleted && m.OutletId == outletId
                select p
            ).FirstOrDefaultAsync();

        public static WebApplication MapMenuPhotoEndpoints(this WebApplication app)
        {
            app.MapPut("/api/admin/menu/items/{id:int}/photo", async (int id, HttpRequest request, AppDbContext db) =>
            {
                var item = await db.MenuItems.FirstOrDefaultAsync(m => m.Id == id && !m.IsDeleted && m.OutletId == db.CurrentOutletId);
                if (item == null) return Results.NotFound();

                if (!request.HasFormContentType) return Results.BadRequest(new { message = BadFileMessage });
                var form = await request.ReadFormAsync();
                var file = form.Files.GetFile("file") ?? form.Files.FirstOrDefault();
                if (file == null || file.Length == 0 || file.Length > MaxPhotoBytes)
                    return Results.BadRequest(new { message = BadFileMessage });

                using var buffer = new MemoryStream();
                await file.CopyToAsync(buffer);
                var bytes = buffer.ToArray();
                var contentType = DetectImageType(bytes);
                if (contentType == null)
                    return Results.BadRequest(new { message = BadFileMessage });

                var photo = await db.MenuItemPhotos.FirstOrDefaultAsync(p => p.MenuItemId == id);
                var nextTicks = NextVersionTicks(photo?.UpdatedAt.Ticks);
                if (photo == null)
                {
                    photo = new MenuItemPhoto
                    {
                        MenuItemId = item.Id,
                        TenantId = item.TenantId,
                        OutletId = item.OutletId,
                    };
                    db.MenuItemPhotos.Add(photo);
                }
                photo.ContentType = contentType;
                photo.Bytes = bytes;
                photo.Credit = null;
                photo.CreditUrl = null;
                photo.UpdatedAt = new DateTime(nextTicks, DateTimeKind.Utc);

                db.AuditLogs.Add(new AuditLog
                {
                    TenantId = db.CurrentTenantId,
                    Action = "Photo changed",
                    EntityType = nameof(MenuItem),
                    EntityId = item.Id.ToString(),
                    Details = JsonSerializer.Serialize(new { item = item.Name, contentType, bytes = bytes.Length }),
                });

                await db.SaveChangesAsync();
                return Results.Ok(new { menuItemId = item.Id, photoVersion = nextTicks });
            })
                .RequireAuthorization(p => p.RequireRole("admin", "manager"))
                .DisableAntiforgery()
                .WithTags("Menu admin")
                .WithName("UploadMenuItemPhoto")
                .WithSummary("Upload a JPEG, PNG or WebP menu item photo (up to 300 KB)");

            app.MapDelete("/api/admin/menu/items/{id:int}/photo", async (int id, AppDbContext db) =>
            {
                var item = await db.MenuItems.FirstOrDefaultAsync(m => m.Id == id && !m.IsDeleted && m.OutletId == db.CurrentOutletId);
                if (item == null) return Results.NotFound();

                var photo = await db.MenuItemPhotos.FirstOrDefaultAsync(p => p.MenuItemId == id);
                if (photo == null) return Results.NotFound();

                db.MenuItemPhotos.Remove(photo);
                db.AuditLogs.Add(new AuditLog
                {
                    TenantId = db.CurrentTenantId,
                    Action = "Photo removed",
                    EntityType = nameof(MenuItem),
                    EntityId = item.Id.ToString(),
                    Details = JsonSerializer.Serialize(new { item = item.Name }),
                });
                await db.SaveChangesAsync();
                return Results.NoContent();
            })
                .RequireAuthorization(p => p.RequireRole("admin", "manager"))
                .WithTags("Menu admin")
                .WithName("DeleteMenuItemPhoto")
                .WithSummary("Delete a menu item's photo");

            app.MapGet("/api/menu/items/{id:int}/photo", async (int id, HttpContext context, AppDbContext db) =>
            {
                var photo = await FindPhotoForOutlet(db, id, db.CurrentOutletId);
                if (photo == null) return Results.NotFound();
                context.Response.Headers.CacheControl = "private, max-age=31536000, immutable";
                return Results.File(photo.Bytes, photo.ContentType);
            })
                .RequireAuthorization()
                .WithTags("Menu")
                .WithName("GetMenuItemPhoto")
                .WithSummary("Serve a menu item's photo to signed-in outlet staff");

            return app;
        }
    }
}
