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
    // CPN1a2 on real PostgreSQL: two tills paying bills that carry the coupon's last use at the same moment give one success,
    // and voiding the paid bill gives the use back.
    [Collection("Postgres")]
    public class CouponPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public CouponPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        [Fact]
        public async Task TwoTills_TakingTheLastUse_GiveOneSuccess()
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

            int couponId;
            int[] orderIds;
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.False(db.Database.HasPendingModelChanges(), "The model has changes that are not in a migration.");
                var coupon = new Coupon { Code = "LASTONE", Kind = CouponKind.Percent, Value = 10m, MaxUses = 1 };
                db.Coupons.Add(coupon);
                var item = await db.MenuItems.FirstAsync(m => m.Price > 0);
                var table = await db.RestaurantTables.FirstAsync();
                var today = DateOnly.FromDateTime(DateTime.UtcNow);
                var orders = Enumerable.Range(1, 2).Select(i => new KitchenOrder
                {
                    TableId = table.Id,
                    TokenNumber = 2000 + i,
                    BusinessDate = today,
                    Items = { new OrderItem { MenuItemId = item.Id, ItemName = item.Name, UnitPrice = item.Price, Quantity = 2 } }
                }).ToList();
                db.KitchenOrders.AddRange(orders);
                await db.SaveChangesAsync();
                couponId = coupon.Id;
                orderIds = orders.Select(o => o.Id).ToArray();
            }

            var bills = new Bill[2];
            for (var i = 0; i < 2; i++)
            {
                using var scope = factory.Services.CreateScope();
                bills[i] = await scope.ServiceProvider.GetRequiredService<BillService>()
                    .CreateBill(orderIds[i], new CreateBillRequest(null, null, CouponCode: "lastone"));
                Assert.Equal("LASTONE", bills[i].CouponCode);
                Assert.True(bills[i].Discount > 0);
            }

            var results = await Task.WhenAll(bills.Select(b => Task.Run(async () =>
            {
                using var scope = factory.Services.CreateScope();
                var service = scope.ServiceProvider.GetRequiredService<BillService>();
                try
                {
                    await service.AddPayment(b.Id, new AddPaymentRequest("Cash", b.Total, null, null, b.Version));
                    return true;
                }
                catch (ArgumentException)
                {
                    return false;
                }
            })));
            Assert.Equal(1, results.Count(ok => ok));

            int paidId, unpaidId;
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.Equal(1, (await db.Coupons.SingleAsync(c => c.Id == couponId)).UsedCount);
                var saved = await db.Bills.Include(b => b.Payments).Where(b => orderIds.Contains(b.KitchenOrderId)).ToListAsync();
                var paid = saved.Single(b => b.Status == BillStatus.Paid);
                var unpaid = saved.Single(b => b.Status == BillStatus.Unpaid);
                Assert.True(paid.CouponUseCounted);
                Assert.False(unpaid.CouponUseCounted);
                Assert.Empty(unpaid.Payments);
                paidId = paid.Id;
                unpaidId = unpaid.Id;
            }

            // Voiding the paid bill gives the use back, so the other bill can now be paid with it.
            using (var scope = factory.Services.CreateScope())
            {
                var service = scope.ServiceProvider.GetRequiredService<BillService>();
                var paid = (await service.GetBill(paidId))!;
                await service.VoidBill(paidId, new VoidBillRequest("Wrong table", paid.Version));
                var unpaid = (await service.GetBill(unpaidId))!;
                await service.AddPayment(unpaidId, new AddPaymentRequest("Cash", unpaid.Total, null, null, unpaid.Version));
            }
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.Equal(1, (await db.Coupons.SingleAsync(c => c.Id == couponId)).UsedCount);
                Assert.Equal(BillStatus.Paid, (await db.Bills.SingleAsync(b => b.Id == unpaidId)).Status);
            }
        }
    }
}
