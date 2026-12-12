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
using POSSystem.Loyalty;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // BILL1a3 on real PostgreSQL: the PointsEarned and PointsBalance columns exist (migration) and keep what a loyalty
    // guest's paid bill earned.
    [Collection("Postgres")]
    public class BillLoyaltyPointsPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public BillLoyaltyPointsPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        [Fact]
        public async Task PointsEarnedAndBalance_AreStoredOnThePaidBill()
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
                var outlet = await db.Outlets.FirstAsync(o => o.Id == 1);
                var settings = outlet.GetSettings();
                settings.LoyaltyEnabled = true;
                settings.LoyaltyRupeesPerPoint = 100m;
                outlet.Settings = settings.ToJson();
                db.Customers.Add(new Customer { Name = "Asha " + id, Phone = "9825012345", ConsentAt = DateTime.UtcNow, Points = 20 });
                var category = new MenuCategory { Name = "BILL1a3 " + id, SortOrder = 1 };
                db.MenuCategories.Add(category);
                await db.SaveChangesAsync();
                var item = new MenuItem { Name = "Thali " + id, Price = 300m, Category = category.Name, CategoryId = category.Id, TaxRate = 5m };
                db.MenuItems.Add(item);
                await db.SaveChangesAsync();
                var table = await db.RestaurantTables.FirstAsync();
                var order = new KitchenOrder
                {
                    OrderType = OrderType.DineIn, TableId = table.Id, TokenNumber = 8766, BusinessDate = DateOnly.FromDateTime(DateTime.UtcNow),
                    Status = OrderStatus.Received, CustomerPhone = "9825012345"
                };
                order.Items.Add(new OrderItem { MenuItemId = item.Id, ItemName = item.Name, UnitPrice = 300m, Quantity = 2 });
                db.KitchenOrders.Add(order);
                await db.SaveChangesAsync();
                orderId = order.Id;
            }

            int billId;
            using (var scope = factory.Services.CreateScope())
            {
                var service = scope.ServiceProvider.GetRequiredService<BillService>();
                var bill = await service.CreateBill(orderId, new CreateBillRequest(null, null));
                billId = bill.Id;
            }

            int earned;
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var bill = await db.Bills.Include(b => b.Payments).SingleAsync(b => b.Id == billId);
                earned = (int)Math.Floor(bill.Total / 100m);
                await LoyaltyRules.EarnAsync(db, bill);
                await db.SaveChangesAsync();
            }

            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var saved = await db.Bills.AsNoTracking().Include(b => b.Lines).Include(b => b.Payments).SingleAsync(b => b.Id == billId);
                Assert.True(earned > 0);
                Assert.Equal(earned, saved.PointsEarned);
                Assert.Equal(20 + earned, saved.PointsBalance);
                Assert.Equal(20 + earned, (await db.Customers.FirstAsync(c => c.Phone == "9825012345")).Points);
                var dto = BillService.ToDto(saved);
                Assert.Equal(earned, dto.PointsEarned);
                Assert.Equal(20 + earned, dto.PointsBalance);
            }
        }
    }
}
