using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using RestaurantPOS.Tests.Architecture;
using Xunit;

namespace RestaurantPOS.Tests
{
    public class ArchitectureTests
    {
        private static string RepoRoot()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj")))
                dir = dir.Parent;
            Assert.NotNull(dir);
            return dir!.FullName;
        }

        private static string AllowedPath(string root) =>
            Path.Combine(root, "RestaurantPOS.Tests", "Architecture", "allowed-dependencies.txt");

        [Fact]
        public void Repo_HasTheEightModulesAndCore()
        {
            var files = ArchitectureScanner.ReadRepo(RepoRoot());
            var areas = files.Keys
                .Select(ArchitectureScanner.AreaOf)
                .Where(a => a != null)
                .Distinct(StringComparer.Ordinal)
                .OrderBy(a => a, StringComparer.Ordinal)
                .ToArray();

            // RTL01 (Mahesh, 15 Dec 2026): the grocery module (Modules/Retail) is one of the areas now.
            Assert.Equal(new[] { "Billing", "Core", "Inventory", "Loyalty", "Menu", "Orders", "Platform", "Reservations", "Retail", "Staff" }, areas);
        }

        [Fact]
        public void NoNewDependencies()
        {
            var root = RepoRoot();
            var scan = ArchitectureScanner.Scan(ArchitectureScanner.ReadRepo(root));
            var allowed = new HashSet<string>(
                ArchitectureScanner.ParseAllowed(File.ReadAllLines(AllowedPath(root))),
                StringComparer.Ordinal);

            var unexpected = scan
                .Where(line => !allowed.Contains(line))
                .Select(ArchitectureScanner.ViolationMessage)
                .ToList();

            Assert.True(unexpected.Count == 0, string.Join(Environment.NewLine, unexpected));
        }

        [Fact]
        public void AllowedList_HasNoStaleLines()
        {
            var root = RepoRoot();
            var scan = new HashSet<string>(
                ArchitectureScanner.Scan(ArchitectureScanner.ReadRepo(root)),
                StringComparer.Ordinal);
            var allowed = ArchitectureScanner.ParseAllowed(File.ReadAllLines(AllowedPath(root)));

            var stale = allowed
                .Where(line => !scan.Contains(line))
                .Select(line => $"QA1: {line} no longer happens - remove it from allowed-dependencies.txt (the debt list only shrinks).")
                .ToList();

            Assert.True(stale.Count == 0, string.Join(Environment.NewLine, stale));
        }

        [Fact]
        public void AllowedList_LinesAreWellFormed()
        {
            var allowed = ArchitectureScanner.ParseAllowed(File.ReadAllLines(AllowedPath(RepoRoot())));
            Assert.NotEmpty(allowed);

            var ex = Assert.Throws<FormatException>(() => ArchitectureScanner.ParseAllowed(new[] { "uses Billing Orders" }));
            Assert.Equal("QA1: bad line 1 in allowed-dependencies.txt: uses Billing Orders", ex.Message);
        }

        [Fact]
        public void Scan_FindsAModuleUsingAnotherModulesClass()
        {
            var files = new Dictionary<string, string>
            {
                ["Modules/Loyalty/L.cs"] = "class LoyaltyMove {}",
                ["Modules/Reservations/R.cs"] = "class R { LoyaltyMove m; }"
            };

            Assert.Equal(new[] { "uses Reservations -> Loyalty R.cs LoyaltyMove" }, ArchitectureScanner.Scan(files));
        }

        [Fact]
        public void Scan_FindsCoreUsingAModule()
        {
            var files = new Dictionary<string, string>
            {
                ["Modules/Billing/B.cs"] = "class Bill {}",
                ["Shared/S.cs"] = "class S { Bill b; }"
            };

            Assert.Equal(new[] { "uses Core -> Billing S.cs Bill" }, ArchitectureScanner.Scan(files));
        }

        [Fact]
        public void Scan_FindsAModuleReadingAnotherModulesTable()
        {
            var files = new Dictionary<string, string>
            {
                ["Shared/AppDbContext.X.cs"] = "class AppDbContext { DbSet<Bill> Bills { get; set; } }",
                ["Modules/Billing/B.cs"] = "class Bill {}",
                ["Modules/Orders/O.cs"] = "class O { void M(AppDbContext db) { var x = db.Bills; } }"
            };

            Assert.Contains("reads Orders -> Billing O.cs Bills", ArchitectureScanner.Scan(files));
        }

        [Fact]
        public void Scan_IgnoresCommentsStringsAndMemberAccess()
        {
            var files = new Dictionary<string, string>
            {
                ["Modules/Billing/B.cs"] = "class Bill {}",
                ["Modules/Orders/O.cs"] = "class O { void M() { // Bill\n var a = \"Bill\"; /* Bill */ var b = x.Bill; } }"
            };

            Assert.Empty(ArchitectureScanner.Scan(files));
        }

        [Fact]
        public void Scan_IgnoresKernelTypesAndTables()
        {
            var files = new Dictionary<string, string>
            {
                ["POSSystem/Models/Kernel.cs"] = "class Outlet {} class AppDbContext { DbSet<Outlet> Outlets { get; set; } }",
                ["Modules/Orders/O.cs"] = "class O { Outlet o; void M(AppDbContext db) { var x = db.Outlets; } }"
            };

            Assert.Empty(ArchitectureScanner.Scan(files));
        }

        [Fact]
        public void Scan_IgnoresTheFilesOwnConstant()
        {
            var files = new Dictionary<string, string>
            {
                ["Modules/Menu/M.cs"] = "class Combos {}",
                ["Modules/Platform/Caps.cs"] = "class Caps { const string Combos = \"\"; void M() { var k = Combos; } }"
            };

            Assert.Empty(ArchitectureScanner.Scan(files));
        }

        [Fact]
        public void Scan_SameFolderIsNotReported()
        {
            var files = new Dictionary<string, string>
            {
                ["Modules/Menu/A.cs"] = "class MenuItem {}",
                ["Modules/Menu/B.cs"] = "class MenuService { MenuItem item; }"
            };

            Assert.Empty(ArchitectureScanner.Scan(files));
        }
    }
}
