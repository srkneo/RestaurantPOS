using System;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using Xunit;

namespace RestaurantPOS.Tests
{
    // SQ3d: the Sonar former security hotspots. Downloads from GitHub only follow https (shell/githubactions:S6506),
    // npm ci runs no install scripts (githubactions/docker:S6505), and every hotspot that is safe as it is has its
    // reason in docs/sonar-false-positives.md for Mahesh to mark in SonarCloud.
    public class SonarHotspotFixTests
    {
        private const string HttpsOnly = "curl --proto '=https' --proto-redir '=https' -fsSL";

        private static string Root()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj")))
                dir = dir.Parent;
            Assert.NotNull(dir);
            return dir!.FullName;
        }

        private static string Read(string rel)
        {
            var path = Path.Combine(Root(), rel.Replace('/', Path.DirectorySeparatorChar));
            Assert.True(File.Exists(path), $"Missing {rel}");
            return File.ReadAllText(path).Replace("\r\n", "\n");
        }

        [Fact]
        public void SQ3d_Auto_Update_Downloads_Only_Over_Https()
        {
            var s = Read("deploy/auto-update.sh");
            var curls = s.Split('\n').Where(l => l.Contains("curl ") && !l.TrimStart().StartsWith('#')).ToList();
            Assert.Equal(3, curls.Count);
            Assert.All(curls, l => Assert.Contains(HttpsOnly, l));
            Assert.Contains("https://api.github.com/repos/$repo/tags?per_page=100", s);
            Assert.Contains("https://raw.githubusercontent.com/$repo/v$target/deploy/shop-install.sh", s);
        }

        [Fact]
        public void SQ3d_No_Curl_Without_The_Https_Limit_In_Auto_Update()
        {
            var s = Read("deploy/auto-update.sh");
            Assert.DoesNotMatch(new Regex(@"curl\s+-fsSL"), s);
            Assert.DoesNotMatch(new Regex(@"curl[^\n]*http://"), s);
        }

        [Fact]
        public void SQ3d_Deploy_Check_Asks_GitHub_Over_Https_Only()
        {
            var y = Read(".github/workflows/deploy-check.yml");
            Assert.Contains("for v in $(" + HttpsOnly + " -H \"Authorization: Bearer $GHCR_TOKEN\"", y);
            Assert.DoesNotMatch(new Regex(@"curl\s+-fsSL\s+-H"), y);
            // The health checks stay plain http on the test machine itself.
            Assert.Contains("curl -fsS -o /dev/null http://localhost/health", y);
        }

        [Theory]
        [InlineData(".github/workflows/ci.yml", "- run: npm ci --ignore-scripts && npm run build && npm test")]
        [InlineData(".github/workflows/e2e.yml", "- run: npm ci --ignore-scripts\n")]
        [InlineData(".github/workflows/sonar.yml", "          npm ci --ignore-scripts\n")]
        [InlineData("ClientApp/ClientApp/Dockerfile", "RUN npm ci --ignore-scripts\n")]
        public void SQ3d_Npm_Ci_Runs_No_Install_Scripts(string file, string line)
        {
            var text = Read(file);
            Assert.Contains(line, text);
            // Negative: no npm ci without the flag is left in the file.
            Assert.DoesNotMatch(new Regex(@"npm ci(?! --ignore-scripts)"), text);
        }

        [Fact]
        public void SQ3d_Every_Safe_Hotspot_Has_Its_Reason()
        {
            var d = Read("docs/sonar-false-positives.md");
            foreach (var rule in new[] { "kotlin:S1313", "javascript:S2245", "shell:S2612", "githubactions:S2612",
                         "githubactions:S6505", "terraform:S6258", "yaml:S2068", "json:S2068", "csharpsquid:S2068", "javascript:S3403" })
                Assert.Contains(rule, d);
            Assert.Contains("docs/sonar-false-positives.md", Read("docs/quality.md"));
        }
    }
}
