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
    // COMP1a on real PostgreSQL: the complimentary columns exist (migration) and the bill maths is saved.
    [Collection("Postgres")]
    public class ComplimentaryPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public ComplimentaryPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        [Fact]
        public async Task FreeDish_IsSavedAtZeroWithItsValue()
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
                outlet.Gstin = "24ABCDE1234F1Z5";
                var settings = outlet.GetSettings();
                settings.TaxMode = TaxMode.Regular;
                settings.PricesIncludeTax = false;
                outlet.Settings = settings.ToJson();
                var category = new MenuCategory { Name = "COMP1a " + id, SortOrder = 1 };
                db.MenuCategories.Add(category);
                await db.SaveChangesAsync();
                var thali = new MenuItem { Name = "Thali " + id, Price = 200m, Category = category.Name, CategoryId = category.Id, TaxRate = 5m };
                var jamun = new MenuItem { Name = "Jamun " + id, Price = 60m, Category = category.Name, CategoryId = category.Id, TaxRate = 5m };
                db.MenuItems.AddRange(thali, jamun);
                await db.SaveChangesAsync();
                var order = new KitchenOrder
                {
                    OrderType = OrderType.Takeaway, TokenNumber = 9876, BusinessDate = DateOnly.FromDateTime(DateTime.UtcNow), Status = OrderStatus.Received,
                    ComplimentaryReason = "Birthday guest"
                };
                order.Items.Add(new OrderItem { MenuItemId = thali.Id, ItemName = thali.Name, UnitPrice = 200m, Quantity = 1 });
                order.Items.Add(new OrderItem { MenuItemId = jamun.Id, ItemName = jamun.Name, UnitPrice = 60m, Quantity = 2, Complimentary = true });
                db.KitchenOrders.Add(order);
                await db.SaveChangesAsync();
                var service = scope.ServiceProvider.GetRequiredService<BillService>();
                billId = (await service.CreateBill(order.Id, new CreateBillRequest(null, null))).Id;
            }

            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var bill = db.Bills.Include(b => b.Lines).Single(b => b.Id == billId);
                Assert.Equal(120m, bill.ComplimentaryValue);
                Assert.Equal("Birthday guest", bill.ComplimentaryReason);
                Assert.Equal(210m, bill.Total);
                var free = bill.Lines.Single(l => l.Complimentary);
                Assert.Equal(0m, free.Amount);
                Assert.Equal(0m, free.Cgst + free.Sgst);
                Assert.Equal(2, free.Quantity);
            }
        }
    }
}
