using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;

namespace RestaurantPOS.Tests.Architecture
{
    public static class ArchitectureScanner
    {
        private static readonly HashSet<string> KernelTypes = new(StringComparer.Ordinal)
        {
            "AppDbContext", "TenantEntity", "AppUser", "AuthSetup", "RateLimits",
            // SBP1: reading photos (Shared/Integrations/GeminiPhotos.cs) is shared by the menu scan and the grocery supplier bills.
            "GeminiPhotos", "PhotoFile", "PhotoReadException",
            // GCASH1: expenses take cash out of the grocery drawer through this interface (Shared/CounterCash.cs).
            "ICounterCash",
            // PAYFIX1: Cash made UPI or back on a restaurant or grocery bill (Shared/PaymentChange.cs).
            "PaymentChange",
            // OFFA9: the gate for the offline Android app, with its limits (Shared/OfflineApp.cs).
            "OfflineApp",
            "Capabilities", "CapabilityFilter", "PlanCapabilities", "LicenceService", "BusinessClock",
            // HELP3: a module answers for its own things in the Help box through this interface (Shared/HelpLook.cs).
            "IHelpLook", "LookAsk", "LookThing", "LookFact", "LookFound", "LookTold", "LookKinds", "LookNames", "PaymentLook", "HelpPeople",
            // HELP4: and makes the plan of its own changes through this one (Shared/HelpChange.cs).
            "IHelpChange", "ChangeKinds", "ChangeAsk", "ChangeLine", "ChangeRefusal", "ChangeOption", "ChangePlan", "ChangeMade", "ChangeRun", "ChangeState", "PriceRules",
            "Outlet", "OutletSettings", "Tenant", "TenantStatus", "AuditLog"
        };

        private static readonly HashSet<string> KernelSets = new(StringComparer.Ordinal)
        {
            "PaymentChanges",
            "Tenants", "Outlets", "AuditLogs", "OutletLogos"
        };

        private static readonly HashSet<string> IgnoredNames = new(StringComparer.Ordinal)
        {
            "Customer"
        };

        private static readonly Regex BlockCommentRegex = new(@"/\*.*?\*/", RegexOptions.Singleline | RegexOptions.Compiled);
        private static readonly Regex LineCommentRegex = new(@"//[^\n]*", RegexOptions.Compiled);
        private static readonly Regex VerbatimStringRegex = new(@"@""(?:""""|[^""])*""", RegexOptions.Compiled);
        private static readonly Regex NormalStringRegex = new(@"""(?:\\.|[^""\\\n])*""", RegexOptions.Compiled);
        private static readonly Regex DeclRegex = new(@"\b(?:class|record|struct|enum|interface)\s+([A-Z]\w*)", RegexOptions.Compiled);
        private static readonly Regex DbSetRegex = new(@"DbSet<(\w+)>\s+(\w+)", RegexOptions.Compiled);
        private static readonly Regex LocalConstRegex = new(@"\bconst\s+\w+\s+([A-Z]\w*)", RegexOptions.Compiled);
        private static readonly Regex IdentRegex = new(@"(?<![\w.])([A-Z]\w*)\b", RegexOptions.Compiled);
        private static readonly Regex ReadRegex = new(@"\b(?:_?db|_?context|_ctx|Db)\.([A-Z]\w*)\b", RegexOptions.Compiled);
        private static readonly Regex AllowedLineRegex = new(@"^(uses|reads) \w+ -> \w+ \S+\.cs \w+$", RegexOptions.Compiled);

        public static string? AreaOf(string path)
        {
            var parts = path.Replace('\\', '/').Split('/');
            if (parts.Length >= 2 && parts[0] == "Modules") return parts[1];
            if (parts.Length >= 1 && (parts[0] == "Shared" || parts[0] == "POSSystem")) return "Core";
            return null;
        }

        public static string Clean(string text)
        {
            var t = text.Replace("\r\n", "\n");
            t = BlockCommentRegex.Replace(t, "");
            t = LineCommentRegex.Replace(t, "");
            t = VerbatimStringRegex.Replace(t, "\"\"");
            t = NormalStringRegex.Replace(t, "\"\"");
            return t;
        }

        public static IReadOnlyDictionary<string, string> ReadRepo(string repoRoot)
        {
            var result = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var baseDirName in new[] { "Modules", "Shared", "POSSystem" })
            {
                var baseDir = Path.Combine(repoRoot, baseDirName);
                if (!Directory.Exists(baseDir)) continue;
                foreach (var path in EnumerateCs(baseDir))
                {
                    var rel = Path.GetRelativePath(repoRoot, path).Replace('\\', '/');
                    result[rel] = File.ReadAllText(path);
                }
            }
            return result;
        }

        private static IEnumerable<string> EnumerateCs(string dir)
        {
            foreach (var file in Directory.EnumerateFiles(dir, "*.cs"))
                yield return file;
            foreach (var sub in Directory.EnumerateDirectories(dir))
            {
                var name = Path.GetFileName(sub);
                if (string.Equals(name, "bin", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(name, "obj", StringComparison.OrdinalIgnoreCase))
                    continue;
                foreach (var file in EnumerateCs(sub))
                    yield return file;
            }
        }

        public static IReadOnlyList<string> Scan(IReadOnlyDictionary<string, string> files)
        {
            var cleaned = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var kv in files)
            {
                var rel = kv.Key.Replace('\\', '/');
                if (AreaOf(rel) == null) continue;
                cleaned[rel] = Clean(kv.Value);
            }

            var decl = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);
            foreach (var kv in cleaned)
            {
                var area = AreaOf(kv.Key)!;
                foreach (Match m in DeclRegex.Matches(kv.Value))
                {
                    var name = m.Groups[1].Value;
                    if (!decl.TryGetValue(name, out var set))
                    {
                        set = new HashSet<string>(StringComparer.Ordinal);
                        decl[name] = set;
                    }
                    set.Add(area);
                }
            }

            var owner = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var kv in decl)
            {
                if (kv.Value.Count == 1)
                    owner[kv.Key] = kv.Value.First();
            }

            var sets = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var kv in cleaned)
            {
                if (Path.GetFileName(kv.Key).StartsWith("AppDbContext", StringComparison.Ordinal))
                {
                    foreach (Match m in DbSetRegex.Matches(kv.Value))
                    {
                        if (owner.TryGetValue(m.Groups[1].Value, out var o))
                            sets[m.Groups[2].Value] = o;
                    }
                }
            }

            var lines = new HashSet<string>(StringComparer.Ordinal);
            foreach (var kv in cleaned)
            {
                var a = AreaOf(kv.Key)!;
                var f = Path.GetFileName(kv.Key);
                var localConsts = new HashSet<string>(StringComparer.Ordinal);
                foreach (Match m in LocalConstRegex.Matches(kv.Value))
                    localConsts.Add(m.Groups[1].Value);

                foreach (Match m in IdentRegex.Matches(kv.Value))
                {
                    var n = m.Groups[1].Value;
                    if (localConsts.Contains(n)) continue;
                    if (owner.TryGetValue(n, out var o) && o != a && !KernelTypes.Contains(n) && !IgnoredNames.Contains(n))
                        lines.Add($"uses {a} -> {o} {f} {n}");
                }

                if (a != "Core")
                {
                    foreach (Match m in ReadRegex.Matches(kv.Value))
                    {
                        var s = m.Groups[1].Value;
                        if (sets.TryGetValue(s, out var o) && o != a && !KernelSets.Contains(s))
                            lines.Add($"reads {a} -> {o} {f} {s}");
                    }
                }
            }

            return lines.OrderBy(l => l, StringComparer.Ordinal).ToList();
        }

        public static IReadOnlyList<string> ParseAllowed(IEnumerable<string> rawLines)
        {
            var result = new List<string>();
            var lineNumber = 0;
            foreach (var raw in rawLines)
            {
                lineNumber++;
                var line = raw.Trim();
                if (line.Length == 0 || line.StartsWith('#')) continue;
                if (!AllowedLineRegex.IsMatch(line))
                    throw new FormatException($"QA1: bad line {lineNumber} in allowed-dependencies.txt: {line}");
                result.Add(line);
            }
            return result;
        }

        public static string ViolationMessage(string scanLine)
        {
            var parts = scanLine.Split(' ');
            var kind = parts[0];
            var from = parts[1];
            var to = parts[3];
            var file = parts[4];
            var target = parts[5];
            var detail = kind == "reads"
                ? $"reads table {target} of {to}"
                : $"uses {target} from {to}";
            return $"QA1: {file} ({from}) {detail}. Modules talk through small interfaces or events, not each other's classes or tables. If this is really needed, add the line to RestaurantPOS.Tests/Architecture/allowed-dependencies.txt and say why in the task title.";
        }
    }
}
