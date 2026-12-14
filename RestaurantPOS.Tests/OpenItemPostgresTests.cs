using System;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;
using POSSystem.Billing;
using POSSystem.Data;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // OPEN1a on real PostgreSQL: the open item columns exist (migration) and an open line is saved against the hidden item.
    [Collection("Postgres")]
    public class OpenItemPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public OpenItemPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        [Fact]
        public async Task OpenItem_IsSavedAgainstTheHiddenItem()
        {
            if (_pg.Container == null)
            {
                Assert.True(string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CI")), "Docker is required in CI: " + _pg.DockerError);
                return;
            }

            var cs = new NpgsqlConnectionStringBuilder(_pg.Container.GetConnectionString()) { Database = "pos_" + Guid.NewGuid().ToString("N") }.ConnectionString;
            using var factory = _factory.WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Development");
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseNpgsql(cs));
                });
            });

            var id = Guid.NewGuid().ToString("N")[..8];
            int orderId;
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.False(db.Database.HasPendingModelChanges(), "The model has changes that are not in a migration.");
                var outlet = db.Outlets.Single(o => o.Id == 1);
                var settings = outlet.GetSettings();
                settings.TakeawayNeedsName = false;
                outlet.Settings = settings.ToJson();
                await db.SaveChangesAsync();
                var orders = scope.ServiceProvider.GetRequiredService<POSSystem.Interfaces.IOrderService>();
                var order = await orders.CreateOrder(new OrderRequest
                {
                    OrderType = OrderType.Takeaway, ClientOrderId = Guid.NewGuid(),
                    Items = { new OrderItemRequest { Quantity = 2, OpenName = "Cake decoration " + id, OpenPrice = 349.5m } }
                });
                orderId = order.Id;
            }

            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var line = db.KitchenOrders.Include(o => o.Items).Single(o => o.Id == orderId).Items.Single();
                Assert.True(line.IsOpenItem);
                Assert.Equal("Cake decoration " + id, line.ItemName);
                Assert.Equal(349.5m, line.UnitPrice);
                var hidden = db.MenuItems.Single(m => m.Id == line.MenuItemId);
                Assert.True(hidden.IsOpenItem);
                Assert.True(hidden.IsDeleted);
                Assert.Equal(2000m, db.Outlets.Single(o => o.Id == 1).GetSettings().OpenItemMaxPrice);
            }
        }
    }
}
