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
    // CHG1a on real PostgreSQL: the charge columns exist (migration) and a delivery bill saves its charge lines.
    [Collection("Postgres")]
    public class BillChargePostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public BillChargePostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        [Fact]
        public async Task DeliveryBill_SavesItsCharges()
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
            int billId;
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.False(db.Database.HasPendingModelChanges(), "The model has changes that are not in a migration.");
                var outlet = db.Outlets.Single(o => o.Id == 1);
                var settings = outlet.GetSettings();
                settings.TaxMode = TaxMode.None;
                settings.DeliveryEnabled = true;
                settings.PackingCharge = 12.5m;
                settings.DeliveryCharge = 40m;
                outlet.Settings = settings.ToJson();
                var category = new MenuCategory { Name = "CHG1a " + id, SortOrder = 1 };
                db.MenuCategories.Add(category);
                await db.SaveChangesAsync();
                var item = new MenuItem { Name = "Thali " + id, Price = 200m, Category = category.Name, CategoryId = category.Id, TaxRate = 5m };
                db.MenuItems.Add(item);
                await db.SaveChangesAsync();
                var order = new KitchenOrder
                {
                    OrderType = OrderType.Delivery, TokenNumber = 9877, BusinessDate = DateOnly.FromDateTime(DateTime.UtcNow), Status = OrderStatus.Received,
                    CustomerName = "Asha Patel", CustomerPhone = "9825012345", DeliveryAddress = "12 Station Road, Anand"
                };
                order.Items.Add(new OrderItem { MenuItemId = item.Id, ItemName = item.Name, UnitPrice = item.Price, Quantity = 1 });
                db.KitchenOrders.Add(order);
                await db.SaveChangesAsync();
                var service = scope.ServiceProvider.GetRequiredService<BillService>();
                billId = (await service.CreateBill(order.Id, new CreateBillRequest(null, null))).Id;
            }

            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var bill = db.Bills.Include(b => b.Lines).Single(b => b.Id == billId);
                Assert.Equal(12.5m, bill.PackingCharge);
                Assert.Equal(40m, bill.DeliveryCharge);
                Assert.Equal(253m, bill.Total);
                Assert.Equal(new[] { "Packing", "Delivery" }, bill.Lines.Where(l => l.ChargeKind != null).OrderBy(l => l.Id).Select(l => l.ChargeKind).ToArray());
            }
        }
    }
}
