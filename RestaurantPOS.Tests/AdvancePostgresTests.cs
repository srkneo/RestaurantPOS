using System;
using System.Collections.Generic;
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
    // ADV1a on real PostgreSQL: the advance tables exist (migration), an order is booked with an advance,
    // released by the job and its bill takes the advance as a payment.
    [Collection("Postgres")]
    public class AdvancePostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public AdvancePostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        [Fact]
        public async Task AdvanceOrder_IsBookedReleasedAndBilled()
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

            int itemId;
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.False(db.Database.HasPendingModelChanges(), "The model has changes that are not in a migration.");
                var outlet = db.Outlets.Single(o => o.Id == 1);
                var settings = outlet.GetSettings();
                settings.AdvanceOrdersEnabled = true;
                settings.TakeawayEnabled = true;
                outlet.Settings = settings.ToJson();
                await db.SaveChangesAsync();
                itemId = (await db.MenuItems.FirstAsync(m => m.Price > 0 && m.IsAvailable)).Id;
            }

            var when = DateTime.UtcNow.AddDays(1);
            AdvanceOrder booked;
            using (var scope = factory.Services.CreateScope())
            {
                booked = await scope.ServiceProvider.GetRequiredService<AdvanceService>().Book(new BookAdvanceRequest("Takeaway", "Riya", "9876543210", null, when,
                    new List<OrderItemRequest> { new() { MenuItemId = itemId, Quantity = 2 } }, "Write Happy birthday", "Upi", 10m, "UPI1"));
                Assert.Equal(AdvanceStatus.Booked, booked.Status);
                Assert.Single(booked.Payments);
            }

            Assert.Equal(1, await AdvanceService.ReleaseDue(factory.Services.GetRequiredService<IServiceScopeFactory>(), when));

            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var released = await db.AdvanceOrders.Include(a => a.Payments).SingleAsync(a => a.Id == booked.Id);
                Assert.Equal(AdvanceStatus.Released, released.Status);
                var bill = await scope.ServiceProvider.GetRequiredService<BillService>().CreateBill(released.KitchenOrderId!.Value, new CreateBillRequest(null, null));
                Assert.Contains(bill.Payments, p => p.Method == PaymentMethod.Advance && p.Amount == 10m);
            }
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var payment = await db.AdvancePayments.SingleAsync(p => p.AdvanceOrderId == booked.Id);
                Assert.NotNull(payment.BillId);
                Assert.Equal(10m, payment.Used);
            }
        }
    }
}
