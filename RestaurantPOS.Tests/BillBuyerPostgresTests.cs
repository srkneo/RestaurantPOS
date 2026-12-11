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
    // GST1a1 on real PostgreSQL: the customer GSTIN and address columns exist (migration), and a Rs 50,000+ GST bill
    // is paid only after the customer's name and address are on it.
    [Collection("Postgres")]
    public class BillBuyerPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public BillBuyerPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        [Fact]
        public async Task BuyerDetails_AreStored_AndTheLargeBillRuleWorks()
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
                var category = new MenuCategory { Name = "GST1a1 " + id, SortOrder = 1 };
                db.MenuCategories.Add(category);
                await db.SaveChangesAsync();
                var item = new MenuItem { Name = "Banquet " + id, Price = 60000m, Category = category.Name, CategoryId = category.Id, TaxRate = 5m };
                db.MenuItems.Add(item);
                await db.SaveChangesAsync();
                var today = DateOnly.FromDateTime(DateTime.UtcNow);
                var order = new KitchenOrder { OrderType = OrderType.Takeaway, TokenNumber = 9876, BusinessDate = today, Status = OrderStatus.Received };
                order.Items.Add(new OrderItem { MenuItemId = item.Id, ItemName = item.Name, UnitPrice = item.Price, Quantity = 1 });
                db.KitchenOrders.Add(order);
                await db.SaveChangesAsync();
                var bill = new Bill
                {
                    KitchenOrderId = order.Id, InvoiceNumber = "G1/26-27/999001", FinancialYear = 2026, Sequence = 999001,
                    BusinessDate = today, TaxMode = TaxMode.Regular, ItemsTotal = 60000m, TaxableValue = 60000m, Cgst = 1500m, Sgst = 1500m,
                    Total = 63000m, OrderLabel = "Takeaway", TokenNumber = 9876, Gstin = "24ABCDE1234F1Z5",
                };
                db.Bills.Add(bill);
                await db.SaveChangesAsync();
                billId = bill.Id;
            }

            using (var scope = factory.Services.CreateScope())
            {
                var service = scope.ServiceProvider.GetRequiredService<BillService>();
                var ex = await Assert.ThrowsAsync<ArgumentException>(() => service.AddPayment(billId, new AddPaymentRequest("Cash", 63000m, null, null, 1)));
                Assert.Equal(BillService.LargeBillMessage, ex.Message);
                await service.SetBuyer(billId, new SetBillBuyerRequest("27aaacc1206d1zm", "Mehta Traders", "12 MG Road, Mumbai", 1));
            }

            using (var scope = factory.Services.CreateScope())
            {
                var service = scope.ServiceProvider.GetRequiredService<BillService>();
                var paid = await service.AddPayment(billId, new AddPaymentRequest("Cash", 63000m, null, null, 2));
                Assert.Equal(BillStatus.Paid, paid.Status);
            }

            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var saved = await db.Bills.AsNoTracking().SingleAsync(b => b.Id == billId);
                Assert.Equal("27AAACC1206D1ZM", saved.BuyerGstin);
                Assert.Equal("Mehta Traders", saved.CustomerName);
                Assert.Equal("12 MG Road, Mumbai", saved.BuyerAddress);
                Assert.Equal(BillStatus.Paid, saved.Status);
                Assert.Equal("996331", BillService.ToDto(saved).Sac);
            }
        }
    }
}
