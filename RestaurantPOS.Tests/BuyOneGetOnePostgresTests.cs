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
    // BOGO1a on real PostgreSQL: the buy one get one columns exist (migration) and the bill maths is saved.
    [Collection("Postgres")]
    public class BuyOneGetOnePostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public BuyOneGetOnePostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        [Fact]
        public async Task BuyOneGetOne_IsSavedOnTheBillAndItsLines()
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
                var category = new MenuCategory { Name = "BOGO1a " + id, SortOrder = 1 };
                db.MenuCategories.Add(category);
                await db.SaveChangesAsync();
                var pizza = new MenuItem { Name = "Pizza " + id, Price = 200m, Category = category.Name, CategoryId = category.Id, TaxRate = 5m, BuyOneGetOne = true };
                db.MenuItems.Add(pizza);
                await db.SaveChangesAsync();
                var order = new KitchenOrder
                {
                    OrderType = OrderType.Takeaway, TokenNumber = 9877, BusinessDate = DateOnly.FromDateTime(DateTime.UtcNow), Status = OrderStatus.Received
                };
                order.Items.Add(new OrderItem { MenuItemId = pizza.Id, ItemName = pizza.Name, UnitPrice = 200m, Quantity = 3 });
                db.KitchenOrders.Add(order);
                await db.SaveChangesAsync();
                var service = scope.ServiceProvider.GetRequiredService<BillService>();
                billId = (await service.CreateBill(order.Id, new CreateBillRequest(10m, null, ApplyBuyOneGetOne: true))).Id;
            }

            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var bill = db.Bills.Include(b => b.Lines).Single(b => b.Id == billId);
                // 600 of pizza, 200 free, 10% of the 400 left = 40, taxable 360, GST 9 + 9 = 378.
                Assert.True(bill.BuyOneGetOne);
                Assert.Equal(200m, bill.BuyOneGetOneValue);
                Assert.Equal(40m, bill.Discount);
                Assert.Equal(360m, bill.TaxableValue);
                Assert.Equal(378m, bill.Total);
                var line = bill.Lines.Single();
                Assert.Equal(200m, line.OfferDiscount);
                Assert.Equal(240m, line.Discount);
            }
        }
    }
}
