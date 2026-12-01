using System;
using System.IO;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    public class OutletTypeE2eCoverageTests : IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly WebApplicationFactory<Program> _factory;

        public OutletTypeE2eCoverageTests(WebApplicationFactory<Program> factory) => _factory = factory;

        private WebApplicationFactory<Program> Build(string email, string password)
        {
            var dbName = Guid.NewGuid().ToString();
            return _factory.WithWebHostBuilder(builder =>
            {
                builder.UseSetting("Platform:Email", email);
                builder.UseSetting("Platform:Password", password);
                builder.ConfigureServices(services =>
                {
                    services.RemoveAll(typeof(DbContextOptions<AppDbContext>));
                    services.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
                    services.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
                });
            });
        }

        private static string RepoRoot()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj")))
                dir = dir.Parent;
            Assert.NotNull(dir);
            return dir!.FullName;
        }

        [Fact]
        public void EveryOutletType_HasItsOwnPlaywrightSpec()
        {
            var e2eDir = Path.Combine(RepoRoot(), "e2e", "tests");
            foreach (var type in OutletTypes.All)
            {
                var specPath = Path.Combine(e2eDir, $"outlet-type-{type.Key}.spec.ts");
                Assert.True(File.Exists(specPath), $"Missing Playwright spec for outlet type '{type.Key}': {specPath}");
                var body = File.ReadAllText(specPath);
                Assert.Contains($"'{type.Key}'", body);
            }
        }

        [Fact]
        public async Task IdentitySeed_SeedsPlatformAccount_OnlyWhenConfigured()
        {
            using var withoutPlatform = Build("", "");
            using (withoutPlatform.CreateClient())
            using (var scope = withoutPlatform.Services.CreateScope())
            {
                var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
                Assert.Empty(await users.GetUsersInRoleAsync(AuthSetup.PlatformRole));
            }

            using var withPlatform = Build("platform-e2e@pos.local", "Platform#E2E12345");
            using (withPlatform.CreateClient())
            using (var scope = withPlatform.Services.CreateScope())
            {
                var users = scope.ServiceProvider.GetRequiredService<UserManager<AppUser>>();
                var seeded = Assert.Single(await users.GetUsersInRoleAsync(AuthSetup.PlatformRole));
                Assert.Equal("platform-e2e@pos.local", seeded.Email);
            }
        }
    }
}
