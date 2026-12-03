using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    public class CapabilityKeysInSyncTests
    {
        private static string RepoRoot()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj")))
                dir = dir.Parent;
            Assert.NotNull(dir);
            return dir!.FullName;
        }

        private static IReadOnlyList<(string Path, string Key)> ReadRouteCapabilities(string contextText)
        {
            var block = Regex.Match(contextText, @"export\s+const\s+ROUTE_CAPABILITIES\s*=\s*\[(?<body>.*?)\];", RegexOptions.Singleline);
            Assert.True(block.Success, "ROUTE_CAPABILITIES not found in CapabilityContext.jsx");
            return Regex.Matches(block.Groups["body"].Value, @"\[\s*'([^']+)'\s*,\s*'([^']+)'\s*\]")
                .Select(m => (m.Groups[1].Value, m.Groups[2].Value))
                .ToList();
        }

        private static IReadOnlyList<string> ReadObjectMapKeys(string contextText, string exportName)
        {
            var block = Regex.Match(contextText, $@"export\s+const\s+{Regex.Escape(exportName)}\s*=\s*\{{(?<body>.*?)\}};", RegexOptions.Singleline);
            Assert.True(block.Success, $"{exportName} not found in CapabilityContext.jsx");
            return Regex.Matches(block.Groups["body"].Value, @":\s*'([^']+)'")
                .Select(m => m.Groups[1].Value)
                .ToList();
        }

        [Fact]
        public void FrontendCapabilityMaps_OnlyReferenceKnownCapabilities()
        {
            var root = RepoRoot();
            var contextText = File.ReadAllText(Path.Combine(root, "ClientApp", "ClientApp", "src", "CapabilityContext.jsx"));
            var routerText = File.ReadAllText(Path.Combine(root, "ClientApp", "ClientApp", "src", "AppRouter.jsx"));
            var known = new HashSet<string>(Capabilities.Keys, StringComparer.Ordinal);

            foreach (var (path, key) in ReadRouteCapabilities(contextText))
                Assert.True(known.Contains(key), $"Unknown capability '{key}' for route '{path}' in ROUTE_CAPABILITIES.");

            foreach (var key in ReadObjectMapKeys(contextText, "SETUP_STEP_CAPABILITIES"))
                Assert.True(known.Contains(key), $"Unknown capability '{key}' in SETUP_STEP_CAPABILITIES.");

            foreach (var key in ReadObjectMapKeys(contextText, "SETTINGS_SECTION_CAPABILITIES"))
                Assert.True(known.Contains(key), $"Unknown capability '{key}' in SETTINGS_SECTION_CAPABILITIES.");

            foreach (Match m in Regex.Matches(routerText, @"capability=""([^""]+)"""))
            {
                var key = m.Groups[1].Value;
                Assert.True(known.Contains(key), $"Unknown capability '{key}' in AppRouter.jsx.");
            }
        }

        [Fact]
        public void GuardedRoutesInAppRouter_MatchRouteCapabilities()
        {
            var root = RepoRoot();
            var contextText = File.ReadAllText(Path.Combine(root, "ClientApp", "ClientApp", "src", "CapabilityContext.jsx"));
            var routerText = File.ReadAllText(Path.Combine(root, "ClientApp", "ClientApp", "src", "AppRouter.jsx"));
            var routeCaps = ReadRouteCapabilities(contextText);

            var routeMatches = Regex.Matches(routerText, @"<Route\s+path=""([^""]+)""[^\n]*?capability=""([^""]+)""");
            Assert.NotEmpty(routeMatches);

            foreach (Match m in routeMatches)
            {
                var path = m.Groups[1].Value;
                var expectedKey = m.Groups[2].Value;
                var matched = routeCaps.FirstOrDefault(rc => path == rc.Path || path.StartsWith(rc.Path + "/", StringComparison.Ordinal));
                Assert.False(string.IsNullOrEmpty(matched.Key), $"Route '{path}' (capability '{expectedKey}') in AppRouter.jsx has no matching entry in ROUTE_CAPABILITIES.");
                Assert.Equal(expectedKey, matched.Key);
            }
        }
    }
}
