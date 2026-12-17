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
using Xunit;

namespace RestaurantPOS.Tests
{
    // CPN1a1 on real PostgreSQL: the coupon and group tables exist (migration AddOffers), and a code is unique per business.
    [Collection("Postgres")]
    public class OffersPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public OffersPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        [Fact]
        public async Task OfferTables_AreInTheDatabase_AndACodeIsUniquePerBusiness()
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

            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(db.Database.HasPendingModelChanges(), "The model has changes that are not in a migration.");
            Assert.Equal(0, await db.Customers.CountAsync(c => c.GroupId != null));

            db.CustomerGroups.Add(new CustomerGroup { Name = "Staff", DiscountPercent = 12.5m });
            db.Coupons.Add(new Coupon { Code = "PGTEST", Kind = CouponKind.Percent, Value = 10m, MaxDiscount = 99.99m, ValidFrom = new DateOnly(2026, 12, 1) });
            await db.SaveChangesAsync();
            Assert.Equal(12.5m, await db.CustomerGroups.Select(g => g.DiscountPercent).SingleAsync());
            Assert.Equal("Percent", (await db.Coupons.SingleAsync()).Kind.ToString());

            db.ChangeTracker.Clear();
            db.Coupons.Add(new Coupon { Code = "PGTEST", Kind = CouponKind.Amount, Value = 20m });
            await Assert.ThrowsAsync<DbUpdateException>(() => db.SaveChangesAsync());
        }
    }
}
