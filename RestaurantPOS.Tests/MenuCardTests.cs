using System;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // MENU2a: several menus in one outlet; the POS asks for one, QR guests see the default.
    public class MenuCardTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public MenuCardTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private record Setup(WebApplicationFactory<Program> Factory, int Starters, int Mains, int Drinks, int TableId);

        // Starters (Paneer Tikka), Mains (Dal Fry), Drinks (Lassi), and one table for QR guests.
        private Setup Build()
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
            var cats = new[] { "MC Starters", "MC Mains", "MC Drinks" }.Select((n, i) => new MenuCategory { Name = n, SortOrder = 80 + i }).ToList();
            db.MenuCategories.AddRange(cats);
            var table = new RestaurantTable { TableNumber = "MC1", QRCodeString = "t1-mc1", SortOrder = 90 };
            db.RestaurantTables.Add(table);
            db.SaveChanges();
            db.MenuItems.AddRange(
                new MenuItem { Name = "MC Paneer Tikka", Price = 200m, Category = cats[0].Name, CategoryId = cats[0].Id, TaxRate = 5m },
                new MenuItem { Name = "MC Dal Fry", Price = 150m, Category = cats[1].Name, CategoryId = cats[1].Id, TaxRate = 5m },
                new MenuItem { Name = "MC Lassi", Price = 60m, Category = cats[2].Name, CategoryId = cats[2].Id, TaxRate = 5m });
            db.SaveChanges();
            return new Setup(f, cats[0].Id, cats[1].Id, cats[2].Id, table.Id);
        }

        private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1")
        {
            var client = f.CreateClient();
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
            client.DefaultRequestHeaders.Add("X-Test-Tenant", tenant);
            return client;
        }

        private static StringContent Json(object body) => new(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json");

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        private static async Task<int> AddMenu(WebApplicationFactory<Program> f, string name, int sort, params int[] categoryIds)
        {
            var res = await As(f, "manager").PostAsync("/api/admin/menus", Json(new { name, sortOrder = sort, isActive = true, categoryIds }));
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            return (await Read(res)).GetProperty("id").GetInt32();
        }

        // Our three test dishes that a call returns (the seed may have others when no menu is chosen).
        private static async Task<string[]> Ours(HttpResponseMessage res)
        {
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            return (await Read(res)).EnumerateArray().Select(i => i.GetProperty("name").GetString()!)
                .Where(n => n.StartsWith("MC ")).OrderBy(n => n).ToArray();
        }

        [Fact]
        public async Task NoMenus_TheMenuIsAsBefore()
        {
            var s = Build();
            using var f = s.Factory;
            var cashier = As(f, "cashier");
            Assert.Equal(new[] { "MC Dal Fry", "MC Lassi", "MC Paneer Tikka" }, await Ours(await cashier.GetAsync("/api/menuitems")));
            var menus = await Read(await cashier.GetAsync("/api/menus"));
            Assert.Empty(menus.GetProperty("menus").EnumerateArray());
            Assert.Equal(JsonValueKind.Null, menus.GetProperty("defaultMenuId").ValueKind);
        }

        [Fact]
        public async Task EachMenu_ShowsOnlyItsCategories_AndACategoryCanBeInTwo()
        {
            var s = Build();
            using var f = s.Factory;
            var lunch = await AddMenu(f, "Lunch", 1, s.Starters, s.Mains);
            var bar = await AddMenu(f, "Bar", 2, s.Drinks, s.Starters);
            var cashier = As(f, "cashier");

            var lunchItems = await Read(await cashier.GetAsync($"/api/menuitems?menuId={lunch}"));
            Assert.Equal(new[] { "MC Dal Fry", "MC Paneer Tikka" }, lunchItems.EnumerateArray().Select(i => i.GetProperty("name").GetString()).OrderBy(n => n).ToArray());
            var barItems = await Read(await cashier.GetAsync($"/api/menuitems?menuId={bar}"));
            Assert.Equal(new[] { "MC Lassi", "MC Paneer Tikka" }, barItems.EnumerateArray().Select(i => i.GetProperty("name").GetString()).OrderBy(n => n).ToArray());
            // Without menuId the POS still gets everything.
            Assert.Equal(3, (await Ours(await cashier.GetAsync("/api/menuitems"))).Length);

            var menus = (await Read(await cashier.GetAsync("/api/menus"))).GetProperty("menus").EnumerateArray().Select(m => m.GetProperty("name").GetString()).ToArray();
            Assert.Equal(new[] { "Lunch", "Bar" }, menus);
            var lunchCats = (await Read(await cashier.GetAsync("/api/menus"))).GetProperty("menus")[0].GetProperty("categoryIds").EnumerateArray().Select(x => x.GetInt32()).OrderBy(x => x);
            Assert.Equal(new[] { s.Starters, s.Mains }.OrderBy(x => x), lunchCats);
        }

        [Fact]
        public async Task TurnedOffMenu_Is404OnThePos_AndLeavesTheDropDown()
        {
            var s = Build();
            using var f = s.Factory;
            var lunch = await AddMenu(f, "Lunch", 1, s.Mains);
            var manager = As(f, "manager");
            Assert.Equal(HttpStatusCode.OK, (await manager.PutAsync($"/api/admin/menus/{lunch}",
                Json(new { name = "Lunch", sortOrder = 1, isActive = false }))).StatusCode);

            var cashier = As(f, "cashier");
            Assert.Equal(HttpStatusCode.NotFound, (await cashier.GetAsync($"/api/menuitems?menuId={lunch}")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await cashier.GetAsync("/api/menuitems?menuId=99999")).StatusCode);
            Assert.Empty((await Read(await cashier.GetAsync("/api/menus"))).GetProperty("menus").EnumerateArray());

            // The owner still sees it, with its categories kept (categoryIds left out = keep).
            var admin = (await Read(await manager.GetAsync("/api/admin/menus"))).GetProperty("menus")[0];
            Assert.False(admin.GetProperty("isActive").GetBoolean());
            Assert.Equal(s.Mains, Assert.Single(admin.GetProperty("categoryIds").EnumerateArray()).GetInt32());
        }

        [Fact]
        public async Task OnlyOwnerAndManager_ChangeMenus()
        {
            var s = Build();
            using var f = s.Factory;
            var lunch = await AddMenu(f, "Lunch", 1, s.Mains);
            foreach (var role in new[] { "cashier", "waiter", "kitchen" })
            {
                var client = As(f, role);
                Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsync("/api/admin/menus", Json(new { name = "Bar", sortOrder = 2 }))).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await client.PutAsync($"/api/admin/menus/{lunch}", Json(new { name = "X", sortOrder = 1 }))).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await client.DeleteAsync($"/api/admin/menus/{lunch}")).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await client.PutAsync("/api/admin/menus/default", Json(new { menuId = lunch }))).StatusCode);
            }
            Assert.Equal(HttpStatusCode.Created, (await As(f, "admin").PostAsync("/api/admin/menus", Json(new { name = "Bar", sortOrder = 2 }))).StatusCode);
        }

        [Fact]
        public async Task AnotherBusinesssMenu_Is404()
        {
            var s = Build();
            using var f = s.Factory;
            var lunch = await AddMenu(f, "Lunch", 1, s.Mains);
            var other = As(f, "manager", "2");
            Assert.Equal(HttpStatusCode.NotFound, (await other.PutAsync($"/api/admin/menus/{lunch}", Json(new { name = "Mine", sortOrder = 1 }))).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await other.DeleteAsync($"/api/admin/menus/{lunch}")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync($"/api/menuitems?menuId={lunch}")).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await other.PutAsync("/api/admin/menus/default", Json(new { menuId = lunch }))).StatusCode);
            // Business 2 cannot put business 1's category in its menu.
            Assert.Equal(HttpStatusCode.BadRequest, (await other.PostAsync("/api/admin/menus", Json(new { name = "Theirs", sortOrder = 1, categoryIds = new[] { s.Mains } }))).StatusCode);
            Assert.Equal("Lunch", (await Read(await As(f, "manager").GetAsync("/api/admin/menus"))).GetProperty("menus")[0].GetProperty("name").GetString());
        }

        [Fact]
        public async Task Delete_KeepsCategoriesAndDishes_AndClearsTheDefault()
        {
            var s = Build();
            using var f = s.Factory;
            var lunch = await AddMenu(f, "Lunch", 1, s.Starters, s.Mains);
            var manager = As(f, "manager");
            Assert.Equal(HttpStatusCode.OK, (await manager.PutAsync("/api/admin/menus/default", Json(new { menuId = lunch }))).StatusCode);

            Assert.Equal(HttpStatusCode.NoContent, (await manager.DeleteAsync($"/api/admin/menus/{lunch}")).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await manager.DeleteAsync($"/api/admin/menus/{lunch}")).StatusCode);

            var categories = (await Read(await manager.GetAsync("/api/admin/menu/categories"))).EnumerateArray().Select(c => c.GetProperty("id").GetInt32()).ToList();
            Assert.Contains(s.Starters, categories);
            Assert.Contains(s.Mains, categories);
            Assert.Equal(3, (await Ours(await manager.GetAsync("/api/admin/menu/items"))).Length);
            var after = await Read(await manager.GetAsync("/api/admin/menus"));
            Assert.Empty(after.GetProperty("menus").EnumerateArray());
            Assert.Equal(JsonValueKind.Null, after.GetProperty("defaultMenuId").ValueKind);
            using var scope = f.Services.CreateScope();
            Assert.Empty(scope.ServiceProvider.GetRequiredService<AppDbContext>().MenuCardCategories.IgnoreQueryFilters().Where(l => l.MenuCardId == lunch));
        }

        [Fact]
        public async Task BadNamesAndCategories_AreRefused()
        {
            var s = Build();
            using var f = s.Factory;
            await AddMenu(f, "Lunch", 1, s.Mains);
            var manager = As(f, "manager");
            Assert.Equal(HttpStatusCode.BadRequest, (await manager.PostAsync("/api/admin/menus", Json(new { name = "  ", sortOrder = 1 }))).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await manager.PostAsync("/api/admin/menus", Json(new { name = new string('x', 41), sortOrder = 1 }))).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await manager.PostAsync("/api/admin/menus", Json(new { name = "lunch", sortOrder = 1 }))).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await manager.PostAsync("/api/admin/menus", Json(new { name = "Bar", sortOrder = 1, categoryIds = new[] { 99999 } }))).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await manager.PostAsync("/api/admin/menus", Json(new { name = "Bar", sortOrder = 1, categoryIds = new[] { s.Drinks, s.Drinks } }))).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await manager.PutAsync("/api/admin/menus/default", Json(new { menuId = 99999 }))).StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await manager.PutAsync("/api/admin/menus/99999", Json(new { name = "Bar", sortOrder = 1 }))).StatusCode);
            Assert.Equal(HttpStatusCode.Created, (await manager.PostAsync("/api/admin/menus", Json(new { name = new string('x', 40), sortOrder = 1 }))).StatusCode);
        }

        [Fact]
        public async Task QrGuests_SeeTheDefaultMenu()
        {
            var s = Build();
            using var f = s.Factory;
            var bar = await AddMenu(f, "Bar", 1, s.Drinks);
            var token = (await Read(await As(f, "admin").GetAsync("/api/admin/tables/qr"))).EnumerateArray()
                .Single(t => t.GetProperty("id").GetInt32() == s.TableId).GetProperty("token").GetString()!;
            string[] Guest(JsonElement menu) => menu.GetProperty("items").EnumerateArray().Select(i => i.GetProperty("name").GetString()!).Where(n => n.StartsWith("MC ")).OrderBy(n => n).ToArray();

            Assert.Equal(3, Guest(await Read(await f.CreateClient().GetAsync($"/api/qr/{token}"))).Length);
            Assert.Equal(HttpStatusCode.OK, (await As(f, "manager").PutAsync("/api/admin/menus/default", Json(new { menuId = bar }))).StatusCode);
            Assert.Equal(new[] { "MC Lassi" }, Guest(await Read(await f.CreateClient().GetAsync($"/api/qr/{token}"))));
            Assert.Equal(bar, (await Read(await As(f, "cashier").GetAsync("/api/menus"))).GetProperty("defaultMenuId").GetInt32());

            // A turned-off default menu: guests see every category again.
            Assert.Equal(HttpStatusCode.OK, (await As(f, "manager").PutAsync($"/api/admin/menus/{bar}", Json(new { name = "Bar", sortOrder = 1, isActive = false }))).StatusCode);
            Assert.Equal(3, Guest(await Read(await f.CreateClient().GetAsync($"/api/qr/{token}"))).Length);
        }
    }
}
