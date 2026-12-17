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
    // DUE1a on real PostgreSQL: the due columns exist (migration), a bill goes on due, part is collected and the day report counts both.
    [Collection("Postgres")]
    public class DuePostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public DuePostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        [Fact]
        public async Task DueBill_IsSavedCollectedAndReported()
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

            int orderId, guestId;
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.False(db.Database.HasPendingModelChanges(), "The model has changes that are not in a migration.");
                var outlet = db.Outlets.Single(o => o.Id == 1);
                var settings = outlet.GetSettings();
                settings.DueEnabled = true;
                settings.MaxDuePerGuest = 100000m;
                outlet.Settings = settings.ToJson();
                var guest = new POSSystem.Loyalty.Customer { Name = "Asha", Phone = "98765" + Random.Shared.Next(10000, 99999), ConsentAt = DateTime.UtcNow };
                db.Customers.Add(guest);
                var item = await db.MenuItems.FirstAsync(m => m.Price > 0);
                var order = new KitchenOrder
                {
                    TokenNumber = 3001,
                    BusinessDate = DateOnly.FromDateTime(DateTime.UtcNow),
                    Items = { new OrderItem { MenuItemId = item.Id, ItemName = item.Name, UnitPrice = item.Price, Quantity = 3 } }
                };
                db.KitchenOrders.Add(order);
                await db.SaveChangesAsync();
                orderId = order.Id;
                guestId = guest.Id;
            }

            Bill bill;
            using (var scope = factory.Services.CreateScope())
            {
                bill = await scope.ServiceProvider.GetRequiredService<BillService>().CreateBill(orderId, new CreateBillRequest(null, null));
            }
            using (var scope = factory.Services.CreateScope())
            {
                var onDue = await scope.ServiceProvider.GetRequiredService<DueService>()
                    .PutOnDue(bill.Id, new PutOnDueRequest(guestId, bill.Version), () => Task.FromResult("not asked"));
                Assert.Equal(guestId, onDue.DueCustomerId);
                Assert.Equal(bill.Total, onDue.DueAmount);
                Assert.Null(onDue.DueApprovedBy);
                bill = onDue;
            }
            using (var scope = factory.Services.CreateScope())
            {
                await scope.ServiceProvider.GetRequiredService<BillService>().AddPayment(bill.Id, new AddPaymentRequest("Upi", 10m, null, null, bill.Version));
            }
            using (var scope = factory.Services.CreateScope())
            {
                var dues = scope.ServiceProvider.GetRequiredService<DueService>();
                Assert.Equal(bill.Total - 10m, (await dues.GuestBills(guestId)).Total);
                Assert.Contains(await dues.Guests(), g => g.CustomerId == guestId);
                var report = await scope.ServiceProvider.GetRequiredService<DayCloseService>().DayReport(bill.BusinessDate);
                Assert.Equal(bill.Total, report.DueGiven);
                Assert.Equal(10m, report.DueCollected);
            }
        }
    }
}
