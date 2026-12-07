using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    public class MenuItemPhotoTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public MenuItemPhotoTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private static readonly byte[] PngBytes = { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4 };
        private static readonly byte[] JpegBytes = { 0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46 };
        private static readonly byte[] WebpBytes = { (byte)'R', (byte)'I', (byte)'F', (byte)'F', 12, 0, 0, 0, (byte)'W', (byte)'E', (byte)'B', (byte)'P', 1, 2 };

        private class FakePhotoMenuCloud : IMenuCloud
        {
            public MenuSnapshot? NextSnapshot;
            public Dictionary<int, SyncPhotoDto> Photos = new();
            public int PhotoFetchCount;

            public Task<(MenuSnapshot? Snapshot, string? Error)> GetMenu(MenuSyncRequest request, CancellationToken ct) =>
                Task.FromResult(NextSnapshot is null ? (null, "offline") : ((MenuSnapshot?)NextSnapshot, (string?)null));

            public Task<SyncPhotoDto?> GetItemPhoto(MenuSyncRequest request, int cloudItemId, CancellationToken ct)
            {
                PhotoFetchCount++;
                Photos.TryGetValue(cloudItemId, out var dto);
                return Task.FromResult(dto);
            }
        }

        private WebApplicationFactory<Program> Build(FakePhotoMenuCloud? cloud = null, bool shopPc = false)
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder =>
            {
                if (shopPc) builder.UseSetting("Licence:Required", "true");
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                    services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                    services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
                    if (cloud != null)
                    {
                        services.RemoveAll(typeof(IMenuCloud));
                        services.AddSingleton<IMenuCloud>(cloud);
                    }
                });
            });
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1", string outlet = "1")
        {
            var c = f.CreateClient();
            c.DefaultRequestHeaders.Add("X-Test-Role", role);
            c.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            c.DefaultRequestHeaders.Add("X-Test-Outlet", outlet);
            return c;
        }

        private static (int ItemId, int OtherTenantItemId, string QrToken) Seed(WebApplicationFactory<Program> f)
        {
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

            var cat = new MenuCategory { Name = "Img1Cat", SortOrder = 1 };
            db.MenuCategories.Add(cat);
            var table = new RestaurantTable { TableNumber = "T1", QRCodeString = "qr-t1", OrderToken = "qr-img1-tok", IsActive = true };
            db.RestaurantTables.Add(table);
            db.SaveChanges();

            var item = new MenuItem { Name = "Paneer Tikka", Price = 220m, Category = cat.Name, CategoryId = cat.Id, IsAvailable = true };
            db.MenuItems.Add(item);
            db.SaveChanges();

            // Tenant 2 setup in another tenant
            var t2 = new Tenant { Name = "Other Biz", IsActive = true };
            db.Tenants.Add(t2);
            db.SaveChanges();
            var o2 = new Outlet { TenantId = t2.Id, Name = "Main" };
            db.Outlets.Add(o2);
            db.SaveChanges();

            db.CurrentTenantId = t2.Id;
            db.CurrentOutletId = o2.Id;
            var cat2 = new MenuCategory { Name = "OtherCat", SortOrder = 1 };
            db.MenuCategories.Add(cat2);
            db.SaveChanges();
            var item2 = new MenuItem { Name = "Other Dish", Price = 100m, Category = cat2.Name, CategoryId = cat2.Id, IsAvailable = true };
            db.MenuItems.Add(item2);
            db.SaveChanges();

            db.CurrentTenantId = 1;
            db.CurrentOutletId = 1;
            return (item.Id, item2.Id, table.OrderToken!);
        }

        private static MultipartFormDataContent FileBody(byte[] bytes, string fileName = "photo.png", string contentType = "image/png")
        {
            var form = new MultipartFormDataContent();
            var content = new ByteArrayContent(bytes);
            content.Headers.ContentType = MediaTypeHeaderValue.Parse(contentType);
            form.Add(content, "file", fileName);
            return form;
        }

        [Fact]
        public async Task UploadServeReplaceAndDelete_EnforcesFormatsSizeRolesAndTenantIsolation()
        {
            using var f = Build();
            var (itemId, otherItemId, qrToken) = Seed(f);
            var admin = As(f, "admin");

            // Bad bytes named photo.jpg -> 400
            var fakeImg = Encoding.UTF8.GetBytes("not actually an image");
            var badType = await admin.PutAsync($"/api/admin/menu/items/{itemId}/photo", FileBody(fakeImg, "photo.jpg", "image/jpeg"));
            Assert.Equal(HttpStatusCode.BadRequest, badType.StatusCode);

            // > 300 KB -> 400
            var big = new byte[301 * 1024];
            Array.Copy(JpegBytes, big, JpegBytes.Length);
            var tooBig = await admin.PutAsync($"/api/admin/menu/items/{itemId}/photo", FileBody(big, "big.jpg", "image/jpeg"));
            Assert.Equal(HttpStatusCode.BadRequest, tooBig.StatusCode);

            // Cashier / waiter / kitchen cannot upload or delete -> 403
            foreach (var role in new[] { "cashier", "waiter", "kitchen" })
            {
                Assert.Equal(HttpStatusCode.Forbidden, (await As(f, role).PutAsync($"/api/admin/menu/items/{itemId}/photo", FileBody(PngBytes))).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await As(f, role).DeleteAsync($"/api/admin/menu/items/{itemId}/photo")).StatusCode);
            }

            // Other business's item -> 404
            Assert.Equal(HttpStatusCode.NotFound, (await admin.PutAsync($"/api/admin/menu/items/{otherItemId}/photo", FileBody(PngBytes))).StatusCode);

            // JPEG upload -> 200 and exact bytes served
            var put1 = await admin.PutAsync($"/api/admin/menu/items/{itemId}/photo", FileBody(JpegBytes, "a.jpg", "image/jpeg"));
            Assert.Equal(HttpStatusCode.OK, put1.StatusCode);
            var ver1 = JsonDocument.Parse(await put1.Content.ReadAsStringAsync()).RootElement.GetProperty("photoVersion").GetInt64();

            var staffGet = await As(f, "cashier").GetAsync($"/api/menu/items/{itemId}/photo");
            Assert.Equal(HttpStatusCode.OK, staffGet.StatusCode);
            Assert.Equal("image/jpeg", staffGet.Content.Headers.ContentType?.MediaType);
            Assert.Equal(JpegBytes, await staffGet.Content.ReadAsByteArrayAsync());
            Assert.Contains("max-age=31536000", staffGet.Headers.CacheControl?.ToString() ?? "");

            // WebP upload succeeds and advances photoVersion
            var put2 = await admin.PutAsync($"/api/admin/menu/items/{itemId}/photo", FileBody(WebpBytes, "b.webp", "image/webp"));
            Assert.Equal(HttpStatusCode.OK, put2.StatusCode);
            var ver2 = JsonDocument.Parse(await put2.Content.ReadAsStringAsync()).RootElement.GetProperty("photoVersion").GetInt64();
            Assert.True(ver2 > ver1);

            // PNG upload succeeds and appears in admin + POS + QR menu DTOs
            var put3 = await admin.PutAsync($"/api/admin/menu/items/{itemId}/photo", FileBody(PngBytes, "c.png", "image/png"));
            Assert.Equal(HttpStatusCode.OK, put3.StatusCode);
            var ver3 = JsonDocument.Parse(await put3.Content.ReadAsStringAsync()).RootElement.GetProperty("photoVersion").GetInt64();
            Assert.True(ver3 > ver2);

            var adminItems = JsonDocument.Parse(await (await admin.GetAsync("/api/admin/menu/items")).Content.ReadAsStringAsync()).RootElement;
            Assert.Equal(ver3, adminItems.EnumerateArray().Single(x => x.GetProperty("id").GetInt32() == itemId).GetProperty("photoVersion").GetInt64());

            var posItems = JsonDocument.Parse(await (await As(f, "cashier").GetAsync("/api/menuitems")).Content.ReadAsStringAsync()).RootElement;
            Assert.Equal(ver3, posItems.EnumerateArray().Single(x => x.GetProperty("id").GetInt32() == itemId).GetProperty("photoVersion").GetInt64());

            // Guest QR endpoint serves item on that table's menu (200 public cache) and refuses other tenant (404) & bad token (404)
            var anon = f.CreateClient();
            var qrMenu = JsonDocument.Parse(await (await anon.GetAsync($"/api/qr/{qrToken}")).Content.ReadAsStringAsync()).RootElement;
            Assert.Equal(ver3, qrMenu.GetProperty("items").EnumerateArray().Single(x => x.GetProperty("id").GetInt32() == itemId).GetProperty("photoVersion").GetInt64());

            var qrPhoto = await anon.GetAsync($"/api/qr/{qrToken}/items/{itemId}/photo");
            Assert.Equal(HttpStatusCode.OK, qrPhoto.StatusCode);
            Assert.Equal(PngBytes, await qrPhoto.Content.ReadAsByteArrayAsync());
            Assert.Contains("max-age=86400", qrPhoto.Headers.CacheControl?.ToString() ?? "");

            Assert.Equal(HttpStatusCode.NotFound, (await anon.GetAsync($"/api/qr/{qrToken}/items/{otherItemId}/photo")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await anon.GetAsync($"/api/qr/bad-token/items/{itemId}/photo")).StatusCode);

            // Other tenant staff GET -> 404
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "cashier", tenant: "2").GetAsync($"/api/menu/items/{itemId}/photo")).StatusCode);

            // Delete removes photo and clears photoVersion; second delete is 404
            Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/admin/menu/items/{itemId}/photo")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await admin.DeleteAsync($"/api/admin/menu/items/{itemId}/photo")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await As(f, "cashier").GetAsync($"/api/menu/items/{itemId}/photo")).StatusCode);

            var posAfterDelete = JsonDocument.Parse(await (await As(f, "cashier").GetAsync("/api/menuitems")).Content.ReadAsStringAsync()).RootElement;
            Assert.Equal(JsonValueKind.Null, posAfterDelete.EnumerateArray().Single(x => x.GetProperty("id").GetInt32() == itemId).GetProperty("photoVersion").ValueKind);

            // Audit log entries recorded
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var actions = await db.AuditLogs.Where(a => a.EntityId == itemId.ToString()).Select(a => a.Action).ToListAsync();
            Assert.Contains("Photo changed", actions);
            Assert.Contains("Photo removed", actions);
        }

        [Fact]
        public async Task CloudMenuSync_CopiesOnlyChangedPhotos_AndRemovesDeletedOnes()
        {
            var cloud = new FakePhotoMenuCloud();
            using var f = Build(cloud, shopPc: true);
            long v1 = 638900000000000010L;
            long v2 = 638900000000000020L;
            cloud.Photos[5001] = new SyncPhotoDto("image/png", Convert.ToBase64String(PngBytes), null, null, v1);

            var snap1 = new MenuSnapshot(
                true,
                "ver1",
                new List<SyncCategory> { new(701, "Mains", 1, true, null, null) },
                new List<SyncStation>(),
                new List<SyncItem> { new(5001, "Paneer", 200m, 701, "Mains", null, null, true, true, 5m, 1, PhotoVersion: v1) },
                new List<SyncOption>(),
                new List<SyncOption>(),
                new List<SyncComboPart>());

            // Apply 1 -> fetches photo once
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                await MenuSyncApplier.Apply(db, snap1, CancellationToken.None, id => cloud.GetItemPhoto(new MenuSyncRequest("K", "D"), id, CancellationToken.None));
                Assert.Equal(1, cloud.PhotoFetchCount);
                var saved = await db.MenuItemPhotos.SingleAsync();
                Assert.Equal(PngBytes, saved.Bytes);
                Assert.Equal(v1, saved.UpdatedAt.Ticks);
            }

            // Apply again with unchanged v1 -> does NOT fetch again
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                await MenuSyncApplier.Apply(db, snap1, CancellationToken.None, id => cloud.GetItemPhoto(new MenuSyncRequest("K", "D"), id, CancellationToken.None));
                Assert.Equal(1, cloud.PhotoFetchCount);
            }

            // Update photo to v2 -> fetches once more
            cloud.Photos[5001] = new SyncPhotoDto("image/jpeg", Convert.ToBase64String(JpegBytes), "Image by A on Pixabay", "https://pixabay.com/p/1", v2);
            var snap2 = snap1 with { Version = "ver2", Items = new List<SyncItem> { snap1.Items[0] with { PhotoVersion = v2 } } };
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                await MenuSyncApplier.Apply(db, snap2, CancellationToken.None, id => cloud.GetItemPhoto(new MenuSyncRequest("K", "D"), id, CancellationToken.None));
                Assert.Equal(2, cloud.PhotoFetchCount);
                var saved = await db.MenuItemPhotos.SingleAsync();
                Assert.Equal(JpegBytes, saved.Bytes);
                Assert.Equal("Image by A on Pixabay", saved.Credit);
            }

            // Remove photo on cloud (PhotoVersion = null) -> removed locally without fetching
            var snap3 = snap2 with { Version = "ver3", Items = new List<SyncItem> { snap1.Items[0] with { PhotoVersion = null } } };
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                await MenuSyncApplier.Apply(db, snap3, CancellationToken.None, id => cloud.GetItemPhoto(new MenuSyncRequest("K", "D"), id, CancellationToken.None));
                Assert.Equal(2, cloud.PhotoFetchCount);
                Assert.Empty(await db.MenuItemPhotos.ToListAsync());
            }
        }
    }
}
