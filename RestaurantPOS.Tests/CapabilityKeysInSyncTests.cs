using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using POSSystem.Platform;
using Xunit;
using Xunit.Sdk;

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

        // M5 moved route capabilities from CapabilityContext.jsx to modules/registry.js.
        internal static IReadOnlyList<(string Path, string Key)> ReadRouteCapabilities(string contextText, string? registryText = null)
        {
            var arrayBlock = Regex.Match(contextText, @"export\s+const\s+ROUTE_CAPABILITIES\s*=\s*\[(?<body>[^;]*?)\];", RegexOptions.Singleline);
            if (arrayBlock.Success)
            {
                return Regex.Matches(arrayBlock.Groups["body"].Value, @"\[\s*'([^']+)'\s*,\s*'([^']+)'\s*\]")
                    .Select(m => (m.Groups[1].Value, m.Groups[2].Value))
                    .ToList();
            }

            var moduleBlock = Regex.Match(contextText, @"export\s+const\s+ROUTE_CAPABILITIES\s*=\s*MODULE_ROUTES(?<body>[^;]*);", RegexOptions.Singleline);
            Assert.True(moduleBlock.Success, "ROUTE_CAPABILITIES not found in CapabilityContext.jsx");
            Assert.False(string.IsNullOrWhiteSpace(registryText), "modules/registry.js not found");

            var modulesBlock = Regex.Match(registryText!, @"export\s+const\s+MODULES\s*=\s*\[(?<body>.*?)\n\];", RegexOptions.Singleline);
            Assert.True(modulesBlock.Success, "MODULES not found in modules/registry.js");

            var routes = new List<(string Path, string Key)>();
            foreach (Match mod in Regex.Matches(modulesBlock.Groups["body"].Value, @"capability:\s*'(?<key>[^']+)'\s*,\s*routes:\s*\[(?<routes>[^\]]*?)\]", RegexOptions.Singleline))
            {
                var key = mod.Groups["key"].Value;
                foreach (Match r in Regex.Matches(mod.Groups["routes"].Value, @"path:\s*'(?<path>[^']+)'"))
                    routes.Add((r.Groups["path"].Value, key));
            }
            Assert.NotEmpty(routes);
            return routes;
        }

        private static string? ReadRegistryText(string root)
        {
            var path = Path.Combine(root, "ClientApp", "ClientApp", "src", "modules", "registry.js");
            return File.Exists(path) ? File.ReadAllText(path) : null;
        }

        private static IReadOnlyList<string> ReadObjectMapKeys(string contextText, string exportName)
        {
            var block = Regex.Match(contextText, $@"export\s+const\s+{Regex.Escape(exportName)}\s*=\s*\{{(?<body>[^}}]*?)\}};", RegexOptions.Singleline);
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
            var registryText = ReadRegistryText(root);
            var known = new HashSet<string>(Capabilities.Keys, StringComparer.Ordinal);

            foreach (var (path, key) in ReadRouteCapabilities(contextText, registryText))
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
            var routeCaps = ReadRouteCapabilities(contextText, ReadRegistryText(root));

            var usesRegistryRoutes = routerText.Contains("MODULE_ROUTES.map", StringComparison.Ordinal)
                && routerText.Contains("<RequireCapability capability={r.capability}>", StringComparison.Ordinal);
            var routeMatches = Regex.Matches(routerText, @"<Route\s+path=""([^""]+)""[^\n]*?capability=""([^""]+)""");
            Assert.True(usesRegistryRoutes || routeMatches.Count > 0, "No guarded routes found in AppRouter.jsx.");

            foreach (Match m in routeMatches)
            {
                var path = m.Groups[1].Value;
                var expectedKey = m.Groups[2].Value;
                var matched = routeCaps.FirstOrDefault(rc => path == rc.Path || path.StartsWith(rc.Path + "/", StringComparison.Ordinal));
                Assert.False(string.IsNullOrEmpty(matched.Key), $"Route '{path}' (capability '{expectedKey}') in AppRouter.jsx has no matching entry in ROUTE_CAPABILITIES.");
                Assert.Equal(expectedKey, matched.Key);
            }
        }

        [Fact]
        public void ReadRouteCapabilities_RefusesMissingRegistryText_Negative()
        {
            Assert.ThrowsAny<XunitException>(() => ReadRouteCapabilities("export const ROUTE_CAPABILITIES = MODULE_ROUTES;", null));
        }
    }
}
