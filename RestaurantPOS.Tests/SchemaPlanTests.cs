using System;
using System.IO;
using System.Linq;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using Xunit;

namespace RestaurantPOS.Tests
{
    // M3: every table in the model is placed in docs/schema-plan.md, so M4 moves none by mistake and misses none.
    public class SchemaPlanTests
    {
        private static string RepoRoot()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj")))
                dir = dir.Parent;
            Assert.NotNull(dir);
            return dir!.FullName;
        }

        private static string Plan() => File.ReadAllText(Path.Combine(RepoRoot(), "docs", "schema-plan.md"));

        private static string[] PlanRows() =>
            Plan().Split('\n').Where(l => l.StartsWith("| ") && !l.StartsWith("| Schema") && !l.StartsWith("|---")).ToArray();

        private static string[] ModelTables()
        {
            // Building the model needs no database server.
            var options = new DbContextOptionsBuilder<AppDbContext>().UseNpgsql("Host=localhost;Database=schema_plan_only").Options;
            using var db = new AppDbContext(options);
            return db.Model.GetEntityTypes().Select(e => e.GetTableName()).Where(t => t != null).Select(t => t!).Distinct().ToArray();
        }

        private static string[] TablesIn(string row) =>
            row.Split('|', StringSplitOptions.TrimEntries)[3].Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);

        [Fact]
        public void EveryModelTable_IsInThePlan()
        {
            var planned = PlanRows().SelectMany(TablesIn).ToHashSet(StringComparer.Ordinal);
            var missing = ModelTables().Where(t => !planned.Contains(t)).OrderBy(t => t).ToList();
            Assert.True(missing.Count == 0, "Add these tables to docs/schema-plan.md: " + string.Join(", ", missing));
        }

        [Fact]
        public void NoTable_IsPlannedTwice()
        {
            var twice = PlanRows().SelectMany(TablesIn).GroupBy(t => t).Where(g => g.Count() > 1).Select(g => g.Key).ToList();
            Assert.Empty(twice);
        }

        [Fact]
        public void ThePlan_NamesNoTableThatDoesNotExist()
        {
            var model = ModelTables().ToHashSet(StringComparer.Ordinal);
            var unknown = PlanRows().SelectMany(TablesIn).Where(t => t != "__EFMigrationsHistory" && !model.Contains(t)).ToList();
            Assert.True(unknown.Count == 0, "Not tables in the model: " + string.Join(", ", unknown));
        }

        [Fact]
        public void IdentityTables_StayInPublic()
        {
            var publicRow = PlanRows().Single(r => r.StartsWith("| public "));
            foreach (var t in new[] { "AspNetUsers", "AspNetRoles", "AspNetUserRoles", "__EFMigrationsHistory" })
                Assert.Contains(t, TablesIn(publicRow));
        }

        [Fact]
        public void SchemaNames_AreLowerCase()
        {
            foreach (var row in PlanRows())
            {
                var schema = row.Split('|', StringSplitOptions.TrimEntries)[1];
                Assert.Equal(schema.ToLowerInvariant(), schema);
                Assert.False(string.IsNullOrWhiteSpace(schema));
            }
        }

        [Fact]
        public void NoTable_HasASchemaYet()
        {
            // M3 only writes the plan; M4 sets the schemas after Mahesh's go.
            var options = new DbContextOptionsBuilder<AppDbContext>().UseNpgsql("Host=localhost;Database=schema_plan_only").Options;
            using var db = new AppDbContext(options);
            var withSchema = db.Model.GetEntityTypes().Where(e => e.GetSchema() != null).Select(e => e.ClrType.Name).ToList();
            Assert.Empty(withSchema);
        }
    }
}
