using System;
using System.Collections.Generic;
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
    // SC1a: short codes on menu items (server side).
    public class ShortCodeTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private const string TakenMessage = "Short code CPD is already used by Cheese Paneer Dosa.";
        private const string BadMessage = "A short code is 1 to 10 letters (A-Z) or digits (0-9).";
        private const string NumberUrl = "/api/admin/menu/items/short-codes/number";
        private readonly WebApplicationFactory<Program> _factory;

        public ShortCodeTests(WebApplicationFactory<Program> factory) => _factory = factory;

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

        private static object ItemBody(int categoryId, string name, string? shortCode, int sortOrder = 1) => new
        {
            name, price = 100m, categoryId, description = (string?)null, isVeg = true, isAvailable = true, taxRate = 5m, sortOrder, stationId = (int?)null, shortCode
        };

        private static async Task<int> AddItem(HttpClient client, int categoryId, string name, string? shortCode, int sortOrder = 1)
        {
            var res = await client.PostAsync("/api/admin/menu/items", Json(ItemBody(categoryId, name, shortCode, sortOrder)));
            Assert.True(res.StatusCode == HttpStatusCode.Created, await res.Content.ReadAsStringAsync());
            return (await Read(res)).GetProperty("id").GetInt32();
        }

        private static string? Code(JsonElement item) =>
            item.TryGetProperty("shortCode", out var c) && c.ValueKind == JsonValueKind.String ? c.GetString() : null;

        private static async Task<string?> AdminCode(HttpClient admin, int itemId)
        {
            var items = await Read(await admin.GetAsync("/api/admin/menu/items"));
            return Code(items.EnumerateArray().Single(x => x.GetProperty("id").GetInt32() == itemId));
        }

        [Fact]
        public async Task SaveCode_IsStoredInCapitals_AndShownOnAdminAndPosMenus()
        {
            var (f, category, _) = Build();
            using var factory = f;
            var admin = As(f, "admin");
            var res = await admin.PostAsync("/api/admin/menu/items", Json(ItemBody(category, "Cheese Paneer Dosa", " cpd ")));
            Assert.Equal(HttpStatusCode.Created, res.StatusCode);
            var body = await Read(res);
            Assert.Equal("CPD", Code(body));
            var id = body.GetProperty("id").GetInt32();
            Assert.Equal("CPD", await AdminCode(admin, id));

            var pos = await Read(await As(f, "cashier").GetAsync("/api/menuitems"));
            Assert.Equal("CPD", Code(pos.EnumerateArray().Single(x => x.GetProperty("id").GetInt32() == id)));
        }

        [Fact]
        public async Task LeadingZeros_AreKept_So07IsNot7_AndTenCharactersAreAllowed()
        {
            var (f, category, _) = Build();
            using var factory = f;
            var admin = As(f, "admin");
            var a = await AddItem(admin, category, "Masala Dosa", "07");
            var b = await AddItem(admin, category, "Plain Dosa", "7");
            var c = await AddItem(admin, category, "Long Code Dosa", "abcdefghij");
            Assert.Equal("07", await AdminCode(admin, a));
            Assert.Equal("7", await AdminCode(admin, b));
            Assert.Equal("ABCDEFGHIJ", await AdminCode(admin, c));
        }

        [Fact]
        public async Task DuplicateCode_InTheSameBusiness_IsRefused_IgnoringCase()
        {
            var (f, category, thali) = Build();
            using var factory = f;
            var admin = As(f, "admin");
            var dosa = await AddItem(admin, category, "Cheese Paneer Dosa", "CPD");

            var create = await admin.PostAsync("/api/admin/menu/items", Json(ItemBody(category, "Chilli Paneer", "cpd")));
            Assert.Equal(HttpStatusCode.BadRequest, create.StatusCode);
            Assert.Contains(TakenMessage, await create.Content.ReadAsStringAsync());
            Assert.DoesNotContain("Chilli Paneer", await (await admin.GetAsync("/api/admin/menu/items")).Content.ReadAsStringAsync());

            var edit = await admin.PutAsync($"/api/admin/menu/items/{thali}", Json(ItemBody(category, "Gujarati Thali", "CPD")));
            Assert.Equal(HttpStatusCode.BadRequest, edit.StatusCode);
            Assert.Contains(TakenMessage, await edit.Content.ReadAsStringAsync());
            Assert.Null(await AdminCode(admin, thali));

            // Saving the dish that owns the code again is fine.
            var same = await admin.PutAsync($"/api/admin/menu/items/{dosa}", Json(ItemBody(category, "Cheese Paneer Dosa", "cpd")));
            Assert.Equal(HttpStatusCode.OK, same.StatusCode);
            Assert.Equal("CPD", await AdminCode(admin, dosa));
        }

        [Fact]
        public async Task SameCode_InAnotherBusiness_IsAllowed_AndNeitherSeesTheOther()
        {
            var (f, category, _) = Build();
            using var factory = f;
            var admin = As(f, "admin");
            await AddItem(admin, category, "Cheese Paneer Dosa", "CPD");

            var other = As(f, "admin", "2");
            var otherCategory = await AddCategory(other, "Other Dosa", 1);
            var otherItem = await AddItem(other, otherCategory, "Corn Palak Dosa", "CPD");
            Assert.Equal("CPD", await AdminCode(other, otherItem));
            Assert.DoesNotContain("Cheese Paneer Dosa", await (await other.GetAsync("/api/admin/menu/items")).Content.ReadAsStringAsync());
            Assert.DoesNotContain("Corn Palak Dosa", await (await admin.GetAsync("/api/admin/menu/items")).Content.ReadAsStringAsync());
        }

        [Theory]
        [InlineData("C-P")]
        [InlineData("AB CD")]
        [InlineData("ABCDEFGHIJK")]
        [InlineData("दो")]
        [InlineData("Ç1")]
        public async Task BadCode_IsRefused_WithTheMessage(string code)
        {
            var (f, category, _) = Build();
            using var factory = f;
            var admin = As(f, "admin");
            var res = await admin.PostAsync("/api/admin/menu/items", Json(ItemBody(category, "Bad Code Dish", code)));
            Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
            Assert.Contains(BadMessage, await res.Content.ReadAsStringAsync());
            Assert.DoesNotContain("Bad Code Dish", await (await admin.GetAsync("/api/admin/menu/items")).Content.ReadAsStringAsync());
        }

        [Fact]
        public async Task LeftOutCode_IsKept_AndAnEmptyCode_ClearsIt()
        {
            var (f, category, thali) = Build();
            using var factory = f;
            var admin = As(f, "admin");
            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync($"/api/admin/menu/items/{thali}", Json(ItemBody(category, "Gujarati Thali", "12")))).StatusCode);

            // An older screen that does not send shortCode keeps the saved code.
            var older = await admin.PutAsync($"/api/admin/menu/items/{thali}", Json(new
            {
                name = "Gujarati Thali", price = 120m, categoryId = category, description = (string?)null, isVeg = true, isAvailable = true, taxRate = 5m, sortOrder = 1
            }));
            Assert.Equal(HttpStatusCode.OK, older.StatusCode);
            Assert.Equal("12", await AdminCode(admin, thali));

            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync($"/api/admin/menu/items/{thali}", Json(ItemBody(category, "Gujarati Thali", null)))).StatusCode);
            Assert.Equal("12", await AdminCode(admin, thali));

            Assert.Equal(HttpStatusCode.OK, (await admin.PutAsync($"/api/admin/menu/items/{thali}", Json(ItemBody(category, "Gujarati Thali", "  ")))).StatusCode);
            Assert.Null(await AdminCode(admin, thali));

            // The code is free again.
            var dosa = await AddItem(admin, category, "Masala Dosa", "12");
            Assert.Equal("12", await AdminCode(admin, dosa));
        }

        [Fact]
        public async Task Numbering_FillsOnlyMissingCodes_InMenuOrder_SkippingUsedNumbers()
        {
            var (f, category, thali) = Build();
            using var factory = f;
            var admin = As(f, "admin");
            var starters = await AddCategory(admin, "Starters", 0);
            var samosa = await AddItem(admin, starters, "Samosa", null, sortOrder: 9);
            var masala = await AddItem(admin, category, "Masala Dosa", "2", sortOrder: 2);
            var plain = await AddItem(admin, category, "Plain Dosa", null, sortOrder: 3);
            var cpd = await AddItem(admin, category, "Cheese Paneer Dosa", "CPD", sortOrder: 4);
            var rava = await AddItem(admin, category, "Rava Dosa", null, sortOrder: 5);
            var gone = await AddItem(admin, category, "Old Dosa", null, sortOrder: 6);
            Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/admin/menu/items/{gone}")).StatusCode);

            var res = await admin.PostAsync(NumberUrl, Json(new { }));
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
            Assert.Equal(4, (await Read(res)).GetProperty("numbered").GetInt32());
            Assert.Equal("1", await AdminCode(admin, samosa));
            Assert.Equal("2", await AdminCode(admin, masala));
            Assert.Equal("3", await AdminCode(admin, thali));
            Assert.Equal("4", await AdminCode(admin, plain));
            Assert.Equal("CPD", await AdminCode(admin, cpd));
            Assert.Equal("5", await AdminCode(admin, rava));

            // A second run changes nothing; a manager may run it too.
            var again = await As(f, "manager").PostAsync(NumberUrl, Json(new { }));
            Assert.Equal(HttpStatusCode.OK, again.StatusCode);
            Assert.Equal(0, (await Read(again)).GetProperty("numbered").GetInt32());
            Assert.Equal("3", await AdminCode(admin, thali));
        }

        [Fact]
        public async Task Staff_CannotNumberOrChangeCodes()
        {
            var (f, category, thali) = Build();
            using var factory = f;
            foreach (var role in new[] { "cashier", "waiter", "kitchen" })
            {
                var staff = As(f, role);
                Assert.Equal(HttpStatusCode.Forbidden, (await staff.PostAsync(NumberUrl, Json(new { }))).StatusCode);
                Assert.Equal(HttpStatusCode.Forbidden, (await staff.PutAsync($"/api/admin/menu/items/{thali}", Json(ItemBody(category, "Gujarati Thali", "99")))).StatusCode);
            }
            Assert.Null(await AdminCode(As(f, "admin"), thali));
        }

        [Fact]
        public async Task RemovedDish_FreesItsCode()
        {
            var (f, category, _) = Build();
            using var factory = f;
            var admin = As(f, "admin");
            var old = await AddItem(admin, category, "Old Dosa", "OD");
            Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/admin/menu/items/{old}")).StatusCode);
            var fresh = await AddItem(admin, category, "New Dosa", "od");
            Assert.Equal("OD", await AdminCode(admin, fresh));
        }
    }
}
