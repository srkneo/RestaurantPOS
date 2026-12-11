using System;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;
using POSSystem.Data;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // ADD1a: the add-on group tables, the new order line column and the endpoints' queries on real PostgreSQL.
    [Collection("Postgres")]
    public class AddOnGroupPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public AddOnGroupPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        private bool DockerMissing()
        {
            if (_pg.Container != null) return false;
            Assert.True(string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CI")), "Docker is required in CI: " + _pg.DockerError);
            return true;
        }

        private WebApplicationFactory<Program> CreateFactory()
        {
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "add1a_" + Guid.NewGuid().ToString("N") }.ConnectionString;
            return _factory.WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Development");
                builder.UseSetting("Admin:Email", "admin@test.local");
                builder.UseSetting("Admin:Password", "Test-Passw0rd!");
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseNpgsql(cs));
                });
            });
        }

        private static async Task<JsonElement> Read(HttpResponseMessage response)
        {
            using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return doc.RootElement.Clone();
        }

        [Fact]
        public async Task AddOnGroups_TablesEndpointsAndOrderLines_WorkOnPostgreSql()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);

            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.False(db.Database.HasPendingModelChanges());
            }

            var cat = await client.PostAsJsonAsync("/api/admin/menu/categories", new { name = "Add1 Pg", sortOrder = 1, isActive = true });
            Assert.Equal(HttpStatusCode.Created, cat.StatusCode);
            var categoryId = (await Read(cat)).GetProperty("id").GetInt32();
            var item = await client.PostAsJsonAsync("/api/admin/menu/items", new
            {
                name = "Add1 Pg Pizza", price = 250m, categoryId, description = (string?)null, isVeg = true, isAvailable = true, taxRate = 5m, sortOrder = 1,
                stationId = (int?)null, shortCode = (string?)null
            });
            Assert.Equal(HttpStatusCode.Created, item.StatusCode);

            int pizzaId;
            int tableId;
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                pizzaId = await db.MenuItems.IgnoreQueryFilters().Where(m => m.Name == "Add1 Pg Pizza").Select(m => m.Id).SingleAsync();
                tableId = await db.RestaurantTables.IgnoreQueryFilters().Where(t => t.IsActive).OrderBy(t => t.Id).Select(t => t.Id).FirstAsync();
            }

            var sizes = await client.PutAsJsonAsync($"/api/admin/menu/items/{pizzaId}/options", new
            {
                variants = new object[] { new { name = "Regular", price = 250m }, new { name = "Large", price = 350m } },
                addOns = Array.Empty<object>()
            });
            Assert.Equal(HttpStatusCode.OK, sizes.StatusCode);
            var largeId = (await Read(sizes)).GetProperty("variants")[1].GetProperty("id").GetInt32();

            var created = await client.PostAsJsonAsync("/api/admin/menu/addon-groups", new
            {
                name = "Pg Crust", minChoices = 1, maxChoices = 1,
                choices = new object[]
                {
                    new { name = "Thin", price = 0m },
                    new { name = "Cheese burst", price = 60m, sizePrices = new object[] { new { size = "Large", price = 90m } } }
                }
            });
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            var group = await Read(created);
            var groupId = group.GetProperty("id").GetInt32();
            var burstId = group.GetProperty("choices")[1].GetProperty("id").GetInt32();

            var dup = await client.PostAsJsonAsync("/api/admin/menu/addon-groups", new
            {
                name = "PG CRUST", minChoices = 0, maxChoices = 1, choices = new object[] { new { name = "A", price = 1m } }
            });
            Assert.Equal(HttpStatusCode.BadRequest, dup.StatusCode);

            Assert.Equal(HttpStatusCode.OK, (await client.PutAsJsonAsync($"/api/admin/menu/items/{pizzaId}/addon-groups", new { groupIds = new[] { groupId } })).StatusCode);

            var placed = await client.PostAsJsonAsync("/api/orders", new
            {
                table = tableId,
                items = new[] { new { menuItemId = pizzaId, quantity = 1, variantId = largeId, choiceIds = new[] { burstId } } },
                clientOrderId = Guid.NewGuid()
            });
            Assert.True(placed.StatusCode == HttpStatusCode.OK, await placed.Content.ReadAsStringAsync());
            var orderId = (await Read(placed)).GetProperty("orderId").GetInt32();

            var order = await Read(await client.GetAsync($"/api/orders/{orderId}"));
            var line = order.GetProperty("items")[0];
            Assert.Equal(440m, line.GetProperty("unitPrice").GetDecimal());
            Assert.Equal("Pg Crust: Cheese burst", line.GetProperty("options").GetString());
            Assert.Equal(burstId, line.GetProperty("choiceIds")[0].GetInt32());

            var list = await Read(await client.GetAsync("/api/admin/menu/addon-groups"));
            Assert.Equal(1, list.EnumerateArray().Single(g => g.GetProperty("id").GetInt32() == groupId).GetProperty("usedBy").GetInt32());

            Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/admin/menu/addon-groups/{groupId}")).StatusCode);
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.False(await db.MenuItemAddOnGroups.IgnoreQueryFilters().AnyAsync(l => l.AddOnGroupId == groupId));
                var saved = await db.OrderItems.IgnoreQueryFilters().Where(i => i.KitchenOrderId == orderId).Select(i => i.ChoiceIds).SingleAsync();
                Assert.Equal(burstId.ToString(System.Globalization.CultureInfo.InvariantCulture), saved);
            }
        }
    }
}
