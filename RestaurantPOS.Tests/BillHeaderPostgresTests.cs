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
    // BILL1b1 on real PostgreSQL: the outlet header and bill header columns exist (migration) and keep two full lines of 48 characters.
    [Collection("Postgres")]
    public class BillHeaderPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public BillHeaderPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        [Fact]
        public async Task HeaderColumns_KeepTwoFullLines()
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
            var header = new string('A', 48) + "\n" + new string('B', 48);
            int orderId;
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.False(db.Database.HasPendingModelChanges(), "The model has changes that are not in a migration.");
                var outlet = await db.Outlets.FirstAsync(o => o.Id == db.CurrentOutletId && o.TenantId == db.CurrentTenantId);
                outlet.ReceiptHeader = header;
                var category = new MenuCategory { Name = "BILL1b1 " + id, SortOrder = 1 };
                db.MenuCategories.Add(category);
                await db.SaveChangesAsync();
                var item = new MenuItem { Name = "Pizza " + id, Price = 300m, Category = category.Name, CategoryId = category.Id, TaxRate = 5m };
                db.MenuItems.Add(item);
                await db.SaveChangesAsync();
                var table = await db.RestaurantTables.FirstAsync();
                var order = new KitchenOrder
                {
                    OrderType = OrderType.DineIn, TableId = table.Id, TokenNumber = 8766, BusinessDate = DateOnly.FromDateTime(DateTime.UtcNow),
                    Status = OrderStatus.Received, TakenBy = "Ravi Kumar"
                };
                order.Items.Add(new OrderItem { MenuItemId = item.Id, ItemName = item.Name, UnitPrice = 300m, Quantity = 1 });
                db.KitchenOrders.Add(order);
                await db.SaveChangesAsync();
                orderId = order.Id;
            }

            int billId;
            using (var scope = factory.Services.CreateScope())
            {
                var service = scope.ServiceProvider.GetRequiredService<BillService>();
                var bill = await service.CreateBill(orderId, new CreateBillRequest(null, null), null, "Asha Shah");
                billId = bill.Id;
            }

            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var saved = await db.Bills.AsNoTracking().Include(b => b.Lines).Include(b => b.Payments).SingleAsync(b => b.Id == billId);
                Assert.Equal(header, saved.Header);
                Assert.Equal(header, BillService.ToDto(saved).Store.Header);
                var outlet = await db.Outlets.AsNoTracking().FirstAsync(o => o.Id == db.CurrentOutletId && o.TenantId == db.CurrentTenantId);
                Assert.Equal(header, outlet.ReceiptHeader);
            }
        }
    }
}
