using System;
using System.Linq;
using System.Net.Http.Json;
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
    // HELP1c on real PostgreSQL: the tables, the jsonb column, and the same reads and deletes as in the app.
    [Collection("Postgres")]
    public class HelpAnswersPostgresTests : IClassFixture<PostgresFixture>, IClassFixture<WebApplicationFactory<Program>>
    {
        private readonly PostgresFixture _pg;
        private readonly WebApplicationFactory<Program> _factory;

        public HelpAnswersPostgresTests(PostgresFixture pg, WebApplicationFactory<Program> factory)
        {
            _pg = pg;
            _factory = factory;
        }

        [Fact]
        public async Task Answers_and_questions_are_kept_in_their_own_schema()
        {
            if (_pg.Container == null)
            {
                Assert.True(string.IsNullOrEmpty(Environment.GetEnvironmentVariable("CI")), "Docker is required in CI: " + _pg.DockerError);
                return;
            }
            var cs = new NpgsqlConnectionStringBuilder(_pg.Container.GetConnectionString()) { Database = "help1c_" + Guid.NewGuid().ToString("N") }.ConnectionString;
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
            using var client = factory.CreateClient();
            using var scope = factory.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            Assert.False(db.Database.HasPendingModelChanges());

            var document = HelpAnswerRules.Clean(new HelpDocument(new HelpTexts("How do I print twice?", "બે વાર કેવી રીતે છાપું?", null), "two \"copies\"",
                new HelpSteps(new[] { "Orders -> Print", "You see: two bills." }, new[] { "ઓર્ડર -> પ્રિન્ટ", "બે બિલ." }, null), new[] { "cafe" }));
            Assert.Empty(HelpAnswerRules.Validate("print-twice-more", document));
            db.HelpAnswers.Add(new HelpAnswer { Id = "print-twice-more", Document = HelpAnswerRules.Write(document), On = true, ChangedBy = "me", ChangedAt = DateTime.UtcNow });
            await db.SaveChangesAsync();

            // jsonb: PostgreSQL can look into the document.
            await using (var conn = new NpgsqlConnection(cs))
            {
                await conn.OpenAsync();
                await using var cmd = new NpgsqlCommand("SELECT \"Document\"->'steps'->'en'->>0 FROM help.\"HelpAnswers\" WHERE \"Document\"->'types' ? 'cafe'", conn);
                Assert.Equal("Orders → Print", (string?)await cmd.ExecuteScalarAsync());
            }
            var read = Assert.Single(await HelpAnswerRules.List(db, default)).Answer;
            Assert.Equal(document.Steps.Gu, read.Steps.Gu);
            Assert.Equal(document.Words, read.Words);
            Assert.Contains("બે વાર", await client.GetStringAsync("/api/public/guide/help-answers"));

            db.CurrentTenantId = 1;
            var now = DateTime.UtcNow;
            db.HelpQuestions.Add(new HelpQuestion { TenantId = 1, Text = "Too old", AskedAt = now.AddDays(-91) });
            await db.SaveChangesAsync();
            Assert.True(await HelpQuestionLog.Keep(db, new AskedQuestion("ટેબલ કેમ લાલ છે?", "gu", "/tables", null), "3.2.3", now, default));
            Assert.True(await HelpQuestionLog.Keep(db, new AskedQuestion("ટેબલ કેમ લાલ છે", "gu", "/tables", null), "3.2.3", now, default));
            var line = Assert.Single(await HelpQuestionLog.List(db, 1, now, default));
            Assert.Equal(2, line.Count);
            Assert.Equal(2, await db.HelpQuestions.CountAsync());
            Assert.Empty(await HelpQuestionLog.List(db, 2, now, default));
            Assert.Equal(2, await HelpQuestionLog.Remove(db, "ટેબલ કેમ લાલ છે?!", default));
            Assert.Equal(0, await db.HelpQuestions.CountAsync());
        }
    }
}
