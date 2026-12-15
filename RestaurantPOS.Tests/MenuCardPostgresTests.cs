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
using POSSystem.Menu;
using POSSystem.Data;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // MENU2a on real PostgreSQL: the menu tables exist (migration), a category sits in two menus, and deleting a menu keeps it.
    [Collection("Postgres")]
    public class MenuCardPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public MenuCardPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        [Fact]
        public async Task Menus_AreSaved_AndDeletingOneKeepsItsCategory()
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
            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(db.Database.HasPendingModelChanges(), "The model has changes that are not in a migration.");
            var category = new MenuCategory { Name = "MENU2a " + id, SortOrder = 1 };
            db.MenuCategories.Add(category);
            var lunch = new MenuCard { Name = "Lunch " + id, SortOrder = 1 };
            var bar = new MenuCard { Name = "Bar " + id, SortOrder = 2, IsActive = false };
            db.MenuCards.AddRange(lunch, bar);
            await db.SaveChangesAsync();
            db.MenuCardCategories.AddRange(new MenuCardCategory { MenuCardId = lunch.Id, CategoryId = category.Id }, new MenuCardCategory { MenuCardId = bar.Id, CategoryId = category.Id });
            await db.SaveChangesAsync();

            Assert.Equal(new[] { category.Id }, (await MenuCards.CategoryIdsFor(db, lunch.Id))!.ToArray());
            Assert.Null(await MenuCards.CategoryIdsFor(db, bar.Id));

            db.MenuCards.Remove(lunch);
            await db.SaveChangesAsync();
            Assert.True(await db.MenuCategories.AnyAsync(c => c.Id == category.Id));
            Assert.Equal(1, await db.MenuCardCategories.CountAsync(l => l.CategoryId == category.Id));
        }
    }
}
