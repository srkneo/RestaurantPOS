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
    // GST1a3a on real PostgreSQL: the OutsideGst and SpecifiedPremises columns exist (migration); an outside-GST order
    // gets a plain bill without GSTIN and a specified-premises GST bill is marked.
    [Collection("Postgres")]
    public class BillOutsideGstPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public BillOutsideGstPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        [Fact]
        public async Task OutsideGstAndSpecifiedPremises_AreStored()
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
            int barOrderId, roomOrderId;
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.False(db.Database.HasPendingModelChanges(), "The model has changes that are not in a migration.");
                var outlet = await db.Outlets.SingleAsync(o => o.Id == 1);
                var settings = outlet.GetSettings();
                settings.TaxMode = TaxMode.Regular;
                settings.SpecifiedPremises = true;
                outlet.Settings = settings.ToJson();
                outlet.Gstin = "24ABCDE1234F1Z5";
                var category = new MenuCategory { Name = "GST1a3 " + id, SortOrder = 1 };
                db.MenuCategories.Add(category);
                await db.SaveChangesAsync();
                var whisky = new MenuItem { Name = "Whisky " + id, Price = 300m, Category = category.Name, CategoryId = category.Id, TaxRate = 0m, OutsideGst = true };
                var thali = new MenuItem { Name = "Room thali " + id, Price = 500m, Category = category.Name, CategoryId = category.Id, TaxRate = 18m };
                db.MenuItems.AddRange(whisky, thali);
                await db.SaveChangesAsync();
                var today = DateOnly.FromDateTime(DateTime.UtcNow);
                var bar = new KitchenOrder { OrderType = OrderType.Takeaway, TokenNumber = 9871, BusinessDate = today, Status = OrderStatus.Received };
                bar.Items.Add(new OrderItem { MenuItemId = whisky.Id, ItemName = whisky.Name, UnitPrice = whisky.Price, Quantity = 1 });
                var room = new KitchenOrder { OrderType = OrderType.Takeaway, TokenNumber = 9872, BusinessDate = today, Status = OrderStatus.Received };
                room.Items.Add(new OrderItem { MenuItemId = thali.Id, ItemName = thali.Name, UnitPrice = thali.Price, Quantity = 1 });
                db.KitchenOrders.AddRange(bar, room);
                await db.SaveChangesAsync();
                barOrderId = bar.Id;
                roomOrderId = room.Id;
            }

            using (var scope = factory.Services.CreateScope())
            {
                var service = scope.ServiceProvider.GetRequiredService<BillService>();
                await service.CreateBill(barOrderId, new CreateBillRequest(null, null));
                await service.CreateBill(roomOrderId, new CreateBillRequest(null, null));
            }

            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.True((await db.MenuItems.AsNoTracking().SingleAsync(m => m.Name == "Whisky " + id)).OutsideGst);
                var barBill = await db.Bills.AsNoTracking().SingleAsync(b => b.KitchenOrderId == barOrderId);
                Assert.True(barBill.OutsideGst);
                Assert.False(barBill.SpecifiedPremises);
                Assert.Equal(TaxMode.None, barBill.TaxMode);
                Assert.Null(barBill.Gstin);
                Assert.Equal(300m, barBill.Total);
                var roomBill = await db.Bills.AsNoTracking().SingleAsync(b => b.KitchenOrderId == roomOrderId);
                Assert.True(roomBill.SpecifiedPremises);
                Assert.False(roomBill.OutsideGst);
                Assert.Equal(TaxMode.Regular, roomBill.TaxMode);
                Assert.Equal(45m, roomBill.Cgst);
                Assert.Equal(BillService.SpecifiedPremisesNote, BillService.ToDto(roomBill).TaxNote);
            }
        }
    }
}
