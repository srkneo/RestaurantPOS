using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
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
    public class MenuFavoriteTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string LimitMessage = "You can have up to 24 favourite dishes. Remove one first.";
        private readonly WebApplicationFactory<Program> _factory;

        public MenuFavoriteTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private (WebApplicationFactory<Program> Factory, int Category, int Thali) Build()
        {
            var dbName = Guid.NewGuid().ToString();
            var f = _factory.WithWebHostBuilder(builder =>
            {
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                    services.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
                    services.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = "Test"; o.DefaultAuthenticateScheme = "Test"; o.DefaultChallengeScheme = "Test"; });
                });
            });
            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var category = new MenuCategory { Name = "Thali", SortOrder = 1 };
            db.MenuCategories.Add(category);
            db.SaveChanges();
            var thali = new MenuItem { Name = "Gujarati Thali", Price = 199m, Category = "Thali", CategoryId = category.Id, TaxRate = 5m, SortOrder = 1 };
            db.MenuItems.Add(thali);
            db.SaveChanges();
            return (f, category.Id, thali.Id);
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1", string outlet = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            client.DefaultRequestHeaders.Add("X-Test-Outlet", outlet);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static async Task<int> AddCategory(HttpClient client, string name, int sortOrder)
        {
            var res = await client.PostAsync("/api/admin/menu/categories", Json(new { name, sortOrder, isActive = true }));
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            return (await Read(res)).GetProperty("id").GetInt32();
        }

        private static async Task<int> AddItem(HttpClient client, int categoryId, string name, int sortOrder = 1, bool isAvailable = true)
        {
            var res = await client.PostAsync("/api/admin/menu/items", Json(new
            {
                name, price = 100m, categoryId, description = (string?)null, isVeg = true, isAvailable, taxRate = 5m, sortOrder, stationId = (int?)null
            }));
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            return (await Read(res)).GetProperty("id").GetInt32();
        }

        [Fact]
        public async Task StarAndUnstar_UpdatesAdminAndPosEndpoints_AndIdempotentSameValueIs200()
        {
            var (f, _, thaliId) = Build();
            using var factory = f;
            var admin = As(f, "admin");
            var manager = As(f, "manager");

            var star = await admin.PutAsync($"/api/admin/menu/items/{thaliId}/favorite", Json(new { isFavorite = true }));
            Assert.Equal(HttpStatusCode.OK, star.StatusCode);
            var starBody = await Read(star);
            Assert.Equal(thaliId, starBody.GetProperty("id").GetInt32());
            Assert.True(starBody.GetProperty("isFavorite").GetBoolean());

            var starAgain = await manager.PutAsync($"/api/admin/menu/items/{thaliId}/favorite", Json(new { isFavorite = true }));
            Assert.Equal(HttpStatusCode.OK, starAgain.StatusCode);

            var adminItems = await Read(await admin.GetAsync("/api/admin/menu/items"));
            Assert.True(adminItems.EnumerateArray().Single(x => x.GetProperty("id").GetInt32() == thaliId).GetProperty("isFavorite").GetBoolean());

            var posItems = await Read(await admin.GetAsync("/api/menuitems"));
            Assert.True(posItems.EnumerateArray().Single(x => x.GetProperty("id").GetInt32() == thaliId).GetProperty("isFavorite").GetBoolean());

            var unstar = await manager.PutAsync($"/api/admin/menu/items/{thaliId}/favorite", Json(new { isFavorite = false }));
            Assert.Equal(HttpStatusCode.OK, unstar.StatusCode);
            Assert.False((await Read(unstar)).GetProperty("isFavorite").GetBoolean());
            Assert.False((await Read(await admin.GetAsync("/api/menuitems"))).EnumerateArray().Single(x => x.GetProperty("id").GetInt32() == thaliId).GetProperty("isFavorite").GetBoolean());
        }

        [Fact]
        public async Task PosMenu_FavouritesComeFirstBySortOrderThenName_OthersKeepCategoryOrder()
        {
            var (f, cat1, _) = Build();
            using var factory = f;
            var admin = As(f, "admin");
            var cat2 = await AddCategory(admin, "Drinks", 2);
            var cat3 = await AddCategory(admin, "Desserts", 3);

            var regularEarly = await AddItem(admin, cat1, "Aloo Paratha", sortOrder: 2);
            var favB = await AddItem(admin, cat3, "Chai", sortOrder: 5);
            var favA = await AddItem(admin, cat2, "Buttermilk", sortOrder: 1);
            var regularLater = await AddItem(admin, cat2, "Lassi", sortOrder: 1);

            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync($"/api/admin/menu/items/{favB}/favorite", Json(new { isFavorite = true }))).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync($"/api/admin/menu/items/{favA}/favorite", Json(new { isFavorite = true }))).StatusCode);

            var names = (await Read(await admin.GetAsync("/api/menuitems")))
                .EnumerateArray()
                .Select(x => x.GetProperty("name").GetString())
                .ToArray();

            // Favourites first by their own SortOrder (Buttermilk=1, Chai=5), then remaining items in category order (Thali: Gujarati Thali, Aloo Paratha; Drinks: Lassi).
            Assert.Equal(new[] { "Buttermilk", "Chai", "Gujarati Thali", "Aloo Paratha", "Lassi" }, names);
            Assert.True(regularEarly > 0 && regularLater > 0);
        }

        [Theory]
        [InlineData("cashier")]
        [InlineData("waiter")]
        [InlineData("kitchen")]
        public async Task NonMenuRoles_CannotStarOrUnstar_Returns403WithEmptyBody(string role)
        {
            var (f, _, thaliId) = Build();
            using var factory = f;
            var res = await As(f, role).PutAsync($"/api/admin/menu/items/{thaliId}/favorite", Json(new { isFavorite = true }));
            Assert.Equal(HttpStatusCode.Forbidden, res.StatusCode);
            Assert.Equal(string.Empty, await res.Content.ReadAsStringAsync());
        }

        [Fact]
        public async Task AnotherBusinessAndDeletedItem_Return404()
        {
            var (f, cat1, _) = Build();
            using var factory = f;
            int otherItemId;
            int deletedItemId;
            using (var scope = f.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var tenant2 = new Tenant { Name = "Other Business", IsActive = true };
                db.Tenants.Add(tenant2);
                db.SaveChanges();

                db.CurrentTenantId = tenant2.Id;
                var otherCat = new MenuCategory { Name = "Mains", SortOrder = 1 };
                db.MenuCategories.Add(otherCat);
                db.SaveChanges();
                var otherItem = new MenuItem { Name = "Other Thali", Price = 150m, Category = "Mains", CategoryId = otherCat.Id };
                db.MenuItems.Add(otherItem);
                db.SaveChanges();
                otherItemId = otherItem.Id;

                db.CurrentTenantId = 1;
                var deleted = new MenuItem { Name = "Old Dish", Price = 50m, Category = "Thali", CategoryId = cat1, IsDeleted = true };
                db.MenuItems.Add(deleted);
                db.SaveChanges();
                deletedItemId = deleted.Id;
            }

            var admin = As(f, "admin");
            Assert.Equal(HttpStatusCode.NotFound, (await admin.PutAsync($"/api/admin/menu/items/{otherItemId}/favorite", Json(new { isFavorite = true }))).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await admin.PutAsync($"/api/admin/menu/items/{deletedItemId}/favorite", Json(new { isFavorite = true }))).StatusCode);
        }

        [Fact]
        public async Task Max24PerOutlet_Refuses25thWithExactMessage_DeletingFreesSlot()
        {
            var (f, catId, _) = Build();
            using var factory = f;
            var admin = As(f, "admin");
            var ids = new List<int>();
            for (var i = 1; i <= 25; i++)
            {
                var id = await AddItem(admin, catId, $"Dish {i:D2}", sortOrder: i);
                ids.Add(id);
            }

            for (var i = 0; i < 24; i++)
                Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync($"/api/admin/menu/items/{ids[i]}/favorite", Json(new { isFavorite = true }))).StatusCode);

            // Setting an already-favourite item to true still works.
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync($"/api/admin/menu/items/{ids[0]}/favorite", Json(new { isFavorite = true }))).StatusCode);

            var twentyFifth = await admin.PutAsync($"/api/admin/menu/items/{ids[24]}/favorite", Json(new { isFavorite = true }));
            Assert.Equal(HttpStatusCode.BadRequest, twentyFifth.StatusCode);
            Assert.Equal(LimitMessage, (await Read(twentyFifth)).GetProperty("message").GetString());

            // Deleting a favourite frees a slot.
            Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/admin/menu/items/{ids[0]}")).StatusCode);
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync($"/api/admin/menu/items/{ids[24]}/favorite", Json(new { isFavorite = true }))).StatusCode);
        }

        [Fact]
        public async Task UnavailableItemKeepsFlagAndCloudMenuSyncCopiesIsFavorite()
        {
            var (f, catId, _) = Build();
            using var factory = f;
            var admin = As(f, "admin");
            var id = await AddItem(admin, catId, "Jalebi", sortOrder: 2, isAvailable: false);
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync($"/api/admin/menu/items/{id}/favorite", Json(new { isFavorite = true }))).StatusCode);

            var adminItems = await Read(await admin.GetAsync("/api/admin/menu/items"));
            Assert.True(adminItems.EnumerateArray().Single(x => x.GetProperty("id").GetInt32() == id).GetProperty("isFavorite").GetBoolean());
            var posItems = await Read(await admin.GetAsync("/api/menuitems"));
            Assert.DoesNotContain(posItems.EnumerateArray(), x => x.GetProperty("id").GetInt32() == id);

            using var scope = f.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var shopTenant = new Tenant { Name = "Shop PC", IsActive = true };
            db.Tenants.Add(shopTenant);
            db.SaveChanges();

            var snapshot = await MenuSyncServer.Build(db, 1, CancellationToken.None);
            Assert.True(snapshot.Items.Single(i => i.Id == id).IsFavorite);

            db.CurrentTenantId = shopTenant.Id;
            await MenuSyncApplier.Apply(db, snapshot, CancellationToken.None);
            var synced = await db.MenuItems.IgnoreQueryFilters().SingleAsync(m => m.TenantId == shopTenant.Id && m.CloudId == id);
            Assert.True(synced.IsFavorite);
        }
    }
}
