using System;
using System.Linq;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // SUB1a columns on real PostgreSQL: rows from before the migration get AutoSuspend true, Status confirmed and
    // 10 default grace days; false and 0 saved by the app are kept (no database default overwrites them).
    [Collection("Postgres")]
    public class SubscriptionTierPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public SubscriptionTierPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        private bool DockerMissing()
        {
            if (_pg.Container != null) return false;
            Assert.True(string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CI")), "Docker is required in CI: " + _pg.DockerError);
            return true;
        }

        private WebApplicationFactory<Program> CreateFactory()
        {
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "sub1_" + Guid.NewGuid().ToString("N") }.ConnectionString;
            return _factory.WithWebHostBuilder(builder =>
            {
                builder.UseEnvironment("Development");
                builder.UseSetting("Admin:Email", "admin@test.local");
                builder.UseSetting("Admin:Password", "Test-Passw0rd!");
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseNpgsql(cs));
                });
            });
        }

        [Fact]
        public async Task Migration_defaults_for_old_rows_and_saved_values_are_kept()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            int noStopId;
            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                Assert.False(db.Database.HasPendingModelChanges());
                await db.Database.MigrateAsync();
                db.Database.ExecuteSqlRaw("INSERT INTO core.\"Tenants\" (\"Name\", \"IsActive\", \"CreatedAt\") VALUES ('Sub1RawTenant', true, now())");
                db.Database.ExecuteSqlRaw("INSERT INTO platform.\"SupportSettings\" (\"Id\", \"CompanyName\", \"ProductName\", \"UpdatedAt\") VALUES (77, 'Raw', 'Raw', now())");
                db.Database.ExecuteSqlRaw("INSERT INTO platform.\"TenantPayments\" (\"TenantId\", \"Plan\", \"Amount\", \"Reference\", \"PeriodFrom\", \"PeriodTo\", \"RecordedAt\") VALUES (1, 'monthly', 500, 'Sub1Raw', DATE '2026-01-01', DATE '2026-01-31', now())");
                var noStop = new Tenant { Name = "Sub1NoStop", AutoSuspend = false, GraceDays = 0, PriceTier = "shop" };
                db.Tenants.Add(noStop);
                db.SupportSettings.Add(new SupportSetting { Id = 78, CompanyName = "Zero", ProductName = "Zero", UpdatedAt = DateTime.UtcNow, DefaultGraceDays = 0 });
                await db.SaveChangesAsync();
                noStopId = noStop.Id;
            }

            using (var scope = factory.Services.CreateScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var raw = await db.Tenants.AsNoTracking().SingleAsync(t => t.Name == "Sub1RawTenant");
                Assert.True(raw.AutoSuspend);
                Assert.Null(raw.GraceDays);
                Assert.Null(raw.PriceTier);
                var seeded = await db.Tenants.AsNoTracking().SingleAsync(t => t.Id == 1);
                Assert.True(seeded.AutoSuspend);
                var noStop = await db.Tenants.AsNoTracking().SingleAsync(t => t.Id == noStopId);
                Assert.False(noStop.AutoSuspend);
                Assert.Equal(0, noStop.GraceDays);
                Assert.Equal("shop", noStop.PriceTier);
                Assert.Equal(10, (await db.SupportSettings.AsNoTracking().SingleAsync(x => x.Id == 77)).DefaultGraceDays);
                Assert.Equal(0, (await db.SupportSettings.AsNoTracking().SingleAsync(x => x.Id == 78)).DefaultGraceDays);
                var payment = await db.TenantPayments.AsNoTracking().SingleAsync(p => p.Reference == "Sub1Raw");
                Assert.Equal("confirmed", payment.Status);
                Assert.Null(payment.ClaimedAt);
                Assert.Null(payment.PreviousPaidUntil);
            }
        }
    }
}
