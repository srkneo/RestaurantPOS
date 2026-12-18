using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using RestaurantPOS.Tests.Architecture;
using Xunit;

namespace RestaurantPOS.Tests
{
    // G4c (phase 4 option A): a retail module (Modules/Retail, later) sells items without tables, tokens, kitchen stations or reservations.
    // The QA1 scan already flags any module using another module's types; these tests pin that for retail and keep its debt list empty.
    public class RetailGuardTests
    {
        // Types and tables that only restaurants have (docs/product-structure.md, Restaurant-only fields).
        public static readonly string[] RestaurantOnlyTypes = { "RestaurantTable", "KitchenStation", "Reservation", "OrderCounter" };
        public static readonly string[] RestaurantOnlyTables = { "RestaurantTables", "KitchenStations", "Reservations", "OrderCounters" };

        private static string RepoRoot()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj")))
                dir = dir.Parent;
            Assert.NotNull(dir);
            return dir!.FullName;
        }

        private static Dictionary<string, string> RestaurantModules() => new()
        {
            ["Modules/Orders/Tables.cs"] = "class RestaurantTable {} class OrderCounter {}",
            ["Modules/Menu/Stations.cs"] = "class KitchenStation {}",
            ["Modules/Reservations/R.cs"] = "class Reservation {}",
            // The scan learns which module owns a table from the DbSets in AppDbContext files.
            ["Shared/AppDbContext.Restaurant.cs"] = "partial class AppDbContext { DbSet<RestaurantTable> RestaurantTables; DbSet<OrderCounter> OrderCounters; DbSet<KitchenStation> KitchenStations; DbSet<Reservation> Reservations; }",
        };

        [Theory]
        [InlineData("RestaurantTable", "uses Retail -> Orders Sale.cs RestaurantTable")]
        [InlineData("OrderCounter", "uses Retail -> Orders Sale.cs OrderCounter")]
        [InlineData("KitchenStation", "uses Retail -> Menu Sale.cs KitchenStation")]
        [InlineData("Reservation", "uses Retail -> Reservations Sale.cs Reservation")]
        public void Scan_FlagsRetailUsingARestaurantOnlyType(string type, string expected)
        {
            var files = RestaurantModules();
            files["Modules/Retail/Sale.cs"] = $"class Sale {{ {type} x; }}";
            Assert.Contains(expected, ArchitectureScanner.Scan(files));
        }

        [Theory]
        [InlineData("RestaurantTables", "reads Retail -> Orders Sale.cs RestaurantTables")]
        [InlineData("KitchenStations", "reads Retail -> Menu Sale.cs KitchenStations")]
        [InlineData("Reservations", "reads Retail -> Reservations Sale.cs Reservations")]
        public void Scan_FlagsRetailReadingARestaurantOnlyTable(string table, string expected)
        {
            var files = RestaurantModules();
            files["Modules/Retail/Sale.cs"] = $"class Sale {{ void Go() {{ var n = db.{table}.Count(); }} }}";
            Assert.Contains(expected, ArchitectureScanner.Scan(files));
        }

        [Fact]
        public void Scan_LetsRetailUseTheCore()
        {
            var files = RestaurantModules();
            files["Modules/Retail/Sale.cs"] = "class Sale : TenantEntity { AppDbContext db; Capabilities c; Outlet o; }";
            Assert.DoesNotContain(ArchitectureScanner.Scan(files), l => l.Contains("Retail"));
        }

        [Fact]
        public void Scan_IgnoresRestaurantWordsInRetailCommentsAndStrings()
        {
            var files = RestaurantModules();
            files["Modules/Retail/Sale.cs"] = "// no RestaurantTable here\nclass Sale { string s = \"KitchenStation\"; }";
            Assert.DoesNotContain(ArchitectureScanner.Scan(files), l => l.Contains("Retail"));
        }

        [Fact]
        public void AllowedList_HasNoRetailDebt()
        {
            var path = Path.Combine(RepoRoot(), "RestaurantPOS.Tests", "Architecture", "allowed-dependencies.txt");
            var allowed = ArchitectureScanner.ParseAllowed(File.ReadAllLines(path));
            var retail = allowed.Where(l => l.Split(' ')[1] == "Retail").ToList();
            Assert.True(retail.Count == 0, "G4c: a retail module may not take on known debt: " + string.Join(", ", retail));
        }

        [Fact]
        public void Repo_RetailCodeNeverTouchesRestaurantOnlyParts()
        {
            var scan = ArchitectureScanner.Scan(ArchitectureScanner.ReadRepo(RepoRoot()));
            var bad = scan.Where(l => l.Split(' ')[1] == "Retail"
                && (RestaurantOnlyTypes.Contains(l.Split(' ').Last()) || RestaurantOnlyTables.Contains(l.Split(' ').Last()))).ToList();
            Assert.Empty(bad);
        }

        [Fact]
        public void RestaurantOnlyParts_AreWrittenDown()
        {
            var doc = File.ReadAllText(Path.Combine(RepoRoot(), "docs", "product-structure.md"));
            Assert.Contains("## Restaurant-only fields", doc);
            foreach (var name in RestaurantOnlyTables.Concat(new[] { "TableId", "TokenNumber", "StationId", "Round", "IsVeg" }))
                Assert.Contains(name, doc);
        }
    }
}
