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
using POSSystem.Loyalty;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // CUST1a on real PostgreSQL: the new guest columns exist (migration) and the history query runs.
    [Collection("Postgres")]
    public class CustomerPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public CustomerPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        [Fact]
        public async Task GuestDetails_AreSaved_AndHistoryRuns()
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

            int customerId;
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.False(db.Database.HasPendingModelChanges(), "The model has changes that are not in a migration.");
                var customer = new Customer
                {
                    Name = "Asha", Phone = "9876543210", ConsentAt = DateTime.UtcNow, Email = "asha@example.com",
                    BirthdayDay = 29, BirthdayMonth = 2, AnniversaryDay = 14, AnniversaryMonth = 11, NoMessages = true, Favourite = true
                };
                db.Customers.Add(customer);
                await db.SaveChangesAsync();
                customerId = customer.Id;
            }
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var saved = await db.Customers.AsNoTracking().SingleAsync(c => c.Id == customerId);
                Assert.Equal("asha@example.com", saved.Email);
                Assert.Equal(29, saved.BirthdayDay);
                Assert.True(saved.Favourite);
                var history = await CustomerHistory.Build(db, customerId, DateTime.UtcNow);
                Assert.NotNull(history);
                Assert.Equal(0, history!.Visits);
            }
        }
    }
}
