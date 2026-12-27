using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using POSSystem.Data;
using POSSystem.Models;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // HELP2 on real PostgreSQL: the two tables, and the limits when many tills ask at the same moment.
    [Collection("Postgres")]
    public class HelpAiPostgresTests : IClassFixture<PostgresFixture>
    {
        private readonly PostgresFixture _pg;

        public HelpAiPostgresTests(PostgresFixture pg) => _pg = pg;

        private sealed class Cheap : IBedrock
        {
            public int Asked;
            public Task<BedrockSaid> AskAsync(string model, string instructions, string prompt, CancellationToken ct)
            {
                Interlocked.Increment(ref Asked);
                return Task.FromResult(new BedrockSaid("add-staff", 400, 5));
            }
        }

        [Fact]
        public async Task The_limits_hold_and_the_cost_is_added_up()
        {
            if (_pg.Container == null)
            {
                Assert.True(string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CI")), "Docker is required in CI: " + _pg.DockerError);
                return;
            }
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container.GetConnectionString()) { Database = "help2_" + Guid.NewGuid().ToString("N") }.ConnectionString;
            AppDbContext Open() => new(new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(cs).Options);
            await using (var db = Open())
            {
                await db.Database.MigrateAsync();
                var setup = HelpAiSetupRules.Default();
                (setup.On, setup.QuestionsPerDay, setup.ChangedAt) = (true, 7, DateTime.UtcNow);
                db.HelpAiSetups.Add(setup);
                await db.SaveChangesAsync();
            }
            var bedrock = new Cheap();
            var question = HelpAiRules.Check(new AskHelpAi("waiter umerva che", new[] { new HelpAiChoice("add-staff", "How do I add a waiter?") }), 3)!;
            var replies = await Task.WhenAll(Enumerable.Range(0, 20).Select(async _ =>
            {
                await using var db = Open();
                return await new CloudHelpAi(db, bedrock, TimeProvider.System, NullLogger<CloudHelpAi>.Instance).AskAsync(question, default);
            }));
            Assert.Equal(7, replies.Count(r => r is not null));
            Assert.Equal(7, bedrock.Asked);
            await using var read = Open();
            var use = Assert.Single(await read.HelpAiUses.AsNoTracking().ToListAsync());
            Assert.Equal((3, 7, 2800L, 35L), (use.TenantId, use.Questions, use.TokensIn, use.TokensOut));
            // 7 x (400 x 0.05 + 5 x 0.09) / 1,000,000 dollars, each rounded to a millionth.
            Assert.InRange(use.Dollars, 0.000133m, 0.000147m);
        }
    }
}
