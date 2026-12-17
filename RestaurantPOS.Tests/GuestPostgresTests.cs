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
    // GUEST1a on real PostgreSQL: the guests columns exist (migration), the bill copies them and the report averages the spend.
    [Collection("Postgres")]
    public class GuestPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public GuestPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        [Fact]
        public async Task Guests_AreSavedOnTheBill_AndReported()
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

            int orderId;
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.False(db.Database.HasPendingModelChanges(), "The model has changes that are not in a migration.");
                var item = await db.MenuItems.FirstAsync(m => m.Price > 0);
                var order = new KitchenOrder
                {
                    OrderType = OrderType.DineIn,
                    Guests = 4,
                    TokenNumber = 3101,
                    BusinessDate = DateOnly.FromDateTime(DateTime.UtcNow),
                    Items = { new OrderItem { MenuItemId = item.Id, ItemName = item.Name, UnitPrice = item.Price, Quantity = 3 } }
                };
                db.KitchenOrders.Add(order);
                await db.SaveChangesAsync();
                orderId = order.Id;
            }

            Bill bill;
            using (var scope = factory.Services.CreateScope())
            {
                bill = await scope.ServiceProvider.GetRequiredService<BillService>().CreateBill(orderId, new CreateBillRequest(null, null));
                Assert.Equal(4, bill.Guests);
            }
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.Equal(4, (await db.Bills.AsNoTracking().SingleAsync(b => b.Id == bill.Id)).Guests);
                var report = await GuestReport.Build(db, bill.BusinessDate, bill.BusinessDate);
                Assert.Equal(4, report.Guests);
                Assert.Equal(1, report.BillsWithGuests);
                Assert.Equal(BillCalculator.Paise(bill.Total / 4), report.AveragePerGuest);
            }
        }
    }
}
