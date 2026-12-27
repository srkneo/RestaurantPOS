using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using POSSystem.Data;
using Xunit;

namespace RestaurantPOS.Tests
{
    // M3: every table in the model is placed in docs/schema-plan.md, so M4 moves none by mistake and misses none.
    // M4: moved tables are in their planned schema, the code list matches the plan, and raw SQL names their schema.
    public class SchemaPlanTests
    {
        // Schemas already moved; each M4 task adds its own (M4a loyalty ... M4e billing).
        private static readonly string[] Moved = { "loyalty", "stock", "platform", "core", "menu", "restaurant", "billing", "retail", "catalog" };

        // Schemas that never needed a move: their tables were made there.
        private static readonly string[] InUse = Moved.Append("help").Append("tests").Append("service").ToArray();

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

        private static AppDbContext ModelOnly()
        {
            // Building the model needs no database server.
            var options = new DbContextOptionsBuilder<AppDbContext>().UseNpgsql("Host=localhost;Database=schema_plan_only").Options;
            return new AppDbContext(options);
        }

        private static string[] ModelTables()
        {
            using var db = ModelOnly();
            return db.Model.GetEntityTypes().Select(e => e.GetTableName()).Where(t => t != null).Select(t => t!).Distinct().ToArray();
        }

        private static string SchemaIn(string row) => row.Split('|', StringSplitOptions.TrimEntries)[1];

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
            Assert.DoesNotContain("public", InUse);
        }

        [Fact]
        public void SchemaNames_AreLowerCase()
        {
            foreach (var row in PlanRows())
            {
                var schema = SchemaIn(row);
                Assert.Equal(schema.ToLowerInvariant(), schema);
                Assert.False(string.IsNullOrWhiteSpace(schema));
            }
        }

        [Fact]
        public void MovedTables_AreInTheirPlannedSchema_OthersStayInPublic()
        {
            var plannedSchema = PlanRows().SelectMany(r => TablesIn(r).Select(t => (Table: t, Schema: SchemaIn(r)))).ToDictionary(x => x.Table, x => x.Schema);
            using var db = ModelOnly();
            var wrong = new List<string>();
            foreach (var entity in db.Model.GetEntityTypes())
            {
                var table = entity.GetTableName();
                if (table == null || !plannedSchema.TryGetValue(table, out var planned)) continue;
                var expected = InUse.Contains(planned) ? planned : null;
                if (entity.GetSchema() != expected)
                    wrong.Add($"{table} is in {entity.GetSchema() ?? "public"}, should be in {expected ?? "public"}");
            }
            Assert.True(wrong.Count == 0, "Fix AppDbContext.TableSchemas (Shared/AppDbContext.Schemas.cs): " + string.Join("; ", wrong));
        }

        [Fact]
        public void SchemaList_MatchesThePlan()
        {
            Assert.Equal(InUse.OrderBy(s => s, StringComparer.Ordinal), AppDbContext.TableSchemas.Select(s => s.Schema).OrderBy(s => s, StringComparer.Ordinal));
            foreach (var (schema, tables) in AppDbContext.TableSchemas)
            {
                var row = PlanRows().Single(r => SchemaIn(r) == schema);
                Assert.Equal(TablesIn(row).OrderBy(t => t, StringComparer.Ordinal), tables.OrderBy(t => t, StringComparer.Ordinal));
            }
        }

        // M4 is finished: every planned schema is in use, so only the framework tables are left in public.
        [Fact]
        public void EveryPlannedSchema_IsMoved()
        {
            var planned = PlanRows().Select(SchemaIn).Where(s => s != "public").OrderBy(s => s, StringComparer.Ordinal);
            Assert.Equal(planned, InUse.OrderBy(s => s, StringComparer.Ordinal));
        }

        [Fact]
        public void SchemaList_RefusesNoSchemaAndNamesNoTableTwice()
        {
            Assert.All(AppDbContext.TableSchemas, s => Assert.False(string.IsNullOrWhiteSpace(s.Schema)));
            Assert.All(AppDbContext.TableSchemas, s => Assert.NotEmpty(s.Tables));
            var twice = AppDbContext.TableSchemas.SelectMany(s => s.Tables).GroupBy(t => t).Where(g => g.Count() > 1).Select(g => g.Key).ToList();
            Assert.Empty(twice);
        }

        // Folders with code, scripts and tests that may hold raw SQL. Migrations are never edited, so they are not scanned.
        private static readonly string[] ScanFolders = { "Shared", "Modules", "POSSystem", "RestaurantPOS.Tests", "deploy", "loadtest" };

        private static bool IsBuildOutput(string path) =>
            path.Split(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar).Any(p => p == "bin" || p == "obj" || p == "node_modules");

        [Fact]
        public void RawSql_GivesEveryMovedTableItsSchema()
        {
            var root = RepoRoot();
            var moved = AppDbContext.TableSchemas.SelectMany(s => s.Tables.Select(t => (Table: t, s.Schema))).ToList();
            var files = ScanFolders.Select(f => Path.Combine(root, f)).Where(Directory.Exists)
                .SelectMany(d => Directory.EnumerateFiles(d, "*.*", SearchOption.AllDirectories))
                .Append(Path.Combine(root, "Program.cs"))
                .Where(f => f.EndsWith(".cs", StringComparison.Ordinal) || f.EndsWith(".sql", StringComparison.Ordinal) || f.EndsWith(".sh", StringComparison.Ordinal))
                .Where(f => !IsBuildOutput(f))
                // MigrationUpgradeTests writes rows at an old migration, when every table is still in public;
                // this file holds examples of plain names for the pattern test below.
                .Where(f => Path.GetFileName(f) != "MigrationUpgradeTests.cs" && Path.GetFileName(f) != "SchemaPlanTests.cs")
                .ToList();
            Assert.Contains(files, f => f.EndsWith("SeedData.cs", StringComparison.Ordinal));

            var problems = new List<string>();
            foreach (var file in files)
            {
                var text = File.ReadAllText(file);
                if (text.Contains("search_path", StringComparison.Ordinal)) continue;   // scripts that set the schemas once for all their queries
                foreach (var (table, schema) in moved)
                {
                    var plain = new Regex(@"\b(?:FROM|JOIN|INTO|UPDATE)\s+(?:\\?""){1,2}" + Regex.Escape(table) + @"(?:\\?""){1,2}");
                    if (plain.IsMatch(text))
                        problems.Add($"{Path.GetRelativePath(root, file)}: write {schema}.\"{table}\"");
                }
            }
            Assert.True(problems.Count == 0, "Raw SQL names a moved table without its schema: " + string.Join("; ", problems));
        }

        [Theory]
        [InlineData("SELECT 1 FROM \"Customers\"", true)]
        [InlineData("INSERT INTO \\\"Customers\\\" (\\\"Name\\\")", true)]
        [InlineData("UPDATE \"\"Customers\"\" AS c", true)]
        [InlineData("SELECT 1 FROM loyalty.\"Customers\"", false)]
        [InlineData("JOIN loyalty.\"\"Customers\"\" c", false)]
        [InlineData(".WithTags(\"Customers\")", false)]
        [InlineData("SELECT 1 FROM \"CustomersOld\"", false)]
        public void RawSqlPattern_FindsOnlyPlainTableNames(string sql, bool found)
        {
            var plain = new Regex(@"\b(?:FROM|JOIN|INTO|UPDATE)\s+(?:\\?""){1,2}" + Regex.Escape("Customers") + @"(?:\\?""){1,2}");
            Assert.Equal(found, plain.IsMatch(sql));
        }
    }
}
