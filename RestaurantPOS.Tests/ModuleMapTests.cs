using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using Xunit;

namespace RestaurantPOS.Tests
{
    public class ModuleMapTests
    {
        private sealed record MapEntry(
            string Module,
            string Folder,
            string[] Namespaces,
            string[] ApiPrefixes,
            string[] Files,
            string[] Tests,
            string[] Frontend,
            string[] Keywords);

        private static readonly Regex EndpointRouteRegex = new(
            @"\.Map(?:Group|Get|Post|Put|Delete|Patch)\s*\(\s*""(?<route>/api/[^""]+)""",
            RegexOptions.Compiled);

        private static string RepoRoot()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj")))
                dir = dir.Parent;
            Assert.NotNull(dir);
            return dir!.FullName;
        }

        private static List<MapEntry> LoadMap(string root)
        {
            var jsonPath = Path.Combine(root, "docs", "module-map.json");
            Assert.True(File.Exists(jsonPath), "Missing docs/module-map.json");
            var entries = JsonSerializer.Deserialize<List<MapEntry>>(
                File.ReadAllText(jsonPath),
                new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
            Assert.NotNull(entries);
            Assert.NotEmpty(entries!);
            return entries!;
        }

        private static bool RouteMatchesPrefix(string route, string prefix)
        {
            var clean = prefix.TrimEnd('/');
            return route.Equals(clean, StringComparison.OrdinalIgnoreCase)
                || route.StartsWith(clean + "/", StringComparison.OrdinalIgnoreCase)
                || route.StartsWith(clean + ".", StringComparison.OrdinalIgnoreCase)
                || route.StartsWith(clean + "{", StringComparison.OrdinalIgnoreCase);
        }

        private static List<string> ScanRoutes(string dirPath)
        {
            var routes = new List<string>();
            if (!Directory.Exists(dirPath)) return routes;
            foreach (var file in Directory.EnumerateFiles(dirPath, "*.cs", SearchOption.AllDirectories))
            {
                var text = File.ReadAllText(file);
                foreach (Match m in EndpointRouteRegex.Matches(text))
                    routes.Add(m.Groups["route"].Value);
            }
            return routes;
        }

        [Fact]
        public void Every_Module_Shared_And_ClientApp_Has_MapEntry_And_Notes()
        {
            var root = RepoRoot();
            var entries = LoadMap(root);
            var mdPath = Path.Combine(root, "docs", "module-map.md");
            Assert.True(File.Exists(mdPath), "Missing docs/module-map.md");
            var md = File.ReadAllText(mdPath);

            var expectedFolders = Directory.GetDirectories(Path.Combine(root, "Modules"))
                .Select(d => "Modules/" + Path.GetFileName(d))
                .Concat(new[] { "Shared", "ClientApp/ClientApp/src" })
                .OrderBy(x => x, StringComparer.Ordinal)
                .ToList();

            foreach (var folder in expectedFolders)
            {
                var entry = entries.FirstOrDefault(e => string.Equals(e.Folder, folder, StringComparison.OrdinalIgnoreCase));
                Assert.True(entry != null, $"Missing module-map.json entry for {folder}");
                Assert.Contains($"## {entry!.Module}", md);
                var notesPath = Path.Combine(root, folder.Replace('/', Path.DirectorySeparatorChar), "NOTES.md");
                Assert.True(File.Exists(notesPath), $"Missing {folder}/NOTES.md");
                var lines = File.ReadAllLines(notesPath).Length;
                Assert.True(lines <= 60, $"{folder}/NOTES.md has {lines} lines (max 60)");
                Assert.True((entry.Files?.Length ?? 0) <= 6, $"{entry.Module} lists more than 6 main files");
            }
        }

        [Fact]
        public void Every_Listed_File_Exists()
        {
            var root = RepoRoot();
            var entries = LoadMap(root);
            foreach (var entry in entries)
            {
                foreach (var rel in (entry.Files ?? Array.Empty<string>())
                    .Concat(entry.Tests ?? Array.Empty<string>())
                    .Concat(entry.Frontend ?? Array.Empty<string>()))
                {
                    var full = Path.Combine(root, rel.Replace('/', Path.DirectorySeparatorChar));
                    Assert.True(File.Exists(full), $"Missing file in {entry.Module} map entry: {rel}");
                }
            }
        }

        [Fact]
        public void Every_ApiPrefix_Is_Mapped_By_Source_Endpoints()
        {
            var root = RepoRoot();
            var entries = LoadMap(root);
            foreach (var entry in entries)
            {
                var routes = ScanRoutes(Path.Combine(root, entry.Folder.Replace('/', Path.DirectorySeparatorChar)));
                foreach (var prefix in entry.ApiPrefixes ?? Array.Empty<string>())
                {
                    Assert.StartsWith("/api/", prefix, StringComparison.Ordinal);
                    Assert.True(
                        routes.Any(r => RouteMatchesPrefix(r, prefix)),
                        $"apiPrefix '{prefix}' in {entry.Module} is not mapped by any endpoint under {entry.Folder}");
                }
            }
        }
    }
}
