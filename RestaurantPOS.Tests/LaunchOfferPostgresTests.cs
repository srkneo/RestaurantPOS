using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // LCH1a: the LaunchOfferUntil column exists on real PostgreSQL and the model has no pending changes.
    [Collection("Postgres")]
    public class LaunchOfferPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public LaunchOfferPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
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
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container!.GetConnectionString()) { Database = "lch1a_" + Guid.NewGuid().ToString("N") }.ConnectionString;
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
        public async Task LaunchOfferUntil_column_is_a_nullable_date()
        {
            if (DockerMissing()) return;
            using var factory = CreateFactory();
            var client = factory.CreateClient();
            var login = await client.PostAsJsonAsync("/api/auth/login", new { email = "admin@test.local", password = "Test-Passw0rd!" });
            Assert.Equal(HttpStatusCode.OK, login.StatusCode);

            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(db.Database.HasPendingModelChanges());

            await using var conn = new NpgsqlConnection(db.Database.GetConnectionString());
            await conn.OpenAsync();
            await using (var cmd = new NpgsqlCommand("SELECT data_type, is_nullable FROM information_schema.columns WHERE table_name = 'Tenants' AND column_name = 'LaunchOfferUntil'", conn))
            await using (var reader = await cmd.ExecuteReaderAsync())
            {
                Assert.True(await reader.ReadAsync());
                Assert.Equal("date", reader.GetString(0));
                Assert.Equal("YES", reader.GetString(1));
            }

            var tenant = await db.Tenants.OrderBy(t => t.Id).FirstAsync();
            var day = new DateOnly(2027, 2, 14);
            tenant.LaunchOfferUntil = day;
            await db.SaveChangesAsync();
            db.ChangeTracker.Clear();
            Assert.Equal(day, (await db.Tenants.SingleAsync(t => t.Id == tenant.Id)).LaunchOfferUntil);
            Assert.Equal(1, await db.Tenants.CountAsync(t => t.LaunchOfferUntil != null));

            // SIGN1b: the count of paying businesses and the closing run as real SQL.
            var config = new ConfigurationBuilder().AddInMemoryCollection(new[] { new KeyValuePair<string, string?>("LaunchOffer:Places", "1") }).Build();
            Assert.Equal(0, await LaunchOffer.TakenAsync(db));
            Assert.Equal(0, await LaunchOffer.CloseIfFullAsync(db, config));
            var other = new Tenant { Name = "Unpaid Cafe", LaunchOfferUntil = day };
            db.Tenants.Add(other);
            db.TenantPayments.Add(new TenantPayment { TenantId = tenant.Id, Plan = "monthly", Amount = 300, PeriodFrom = day, PeriodTo = day });
            await db.SaveChangesAsync();
            Assert.Equal(1, await LaunchOffer.TakenAsync(db));
            Assert.Equal(1, await LaunchOffer.CloseIfFullAsync(db, config));
            db.ChangeTracker.Clear();
            Assert.Null((await db.Tenants.SingleAsync(t => t.Id == other.Id)).LaunchOfferUntil);
            Assert.Equal(day, (await db.Tenants.SingleAsync(t => t.Id == tenant.Id)).LaunchOfferUntil);
        }
    }
}
