using System;
using System.IO;
using System.Text.RegularExpressions;
using Xunit;

namespace RestaurantPOS.Tests
{
    // SQ5 (Mahesh, 10 Dec 2026): PR #395 (Android only) had no Sonar issues but failed the gate on new_coverage 0.0 < 80,
    // because Kotlin, PowerShell and shell coverage is never sent to Sonar. Those folders keep their own tests.
    public class SonarCoverageScopeTests
    {
        private static string Workflow()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj")))
                dir = dir.Parent;
            Assert.NotNull(dir);
            var path = Path.Combine(dir!.FullName, ".github", "workflows", "sonar.yml");
            Assert.True(File.Exists(path), "Missing .github/workflows/sonar.yml");
            return File.ReadAllText(path).Replace("\r\n", "\n");
        }

        private static string[] CoverageExclusions()
        {
            var m = Regex.Match(Workflow(), "sonar\\.coverage\\.exclusions=\"([^\"]*)\"");
            Assert.True(m.Success, "sonar.coverage.exclusions is missing");
            return m.Groups[1].Value.Split(',');
        }

        [Theory]
        [InlineData("mobile/**")]
        [InlineData("scripts/**")]
        [InlineData("deploy/**")]
        [InlineData("infra/**")]
        [InlineData("loadtest/**")]
        [InlineData(".github/**")]
        [InlineData("**/*.ps1")]
        [InlineData("**/*.test.*")]
        [InlineData("RestaurantPOS.Tests/**")]
        public void SQ5_Code_Without_Coverage_Reports_Is_Left_Out_Of_The_Coverage_Rule(string pattern)
        {
            Assert.Contains(pattern, CoverageExclusions());
        }

        [Theory]
        [InlineData("Modules/**")]
        [InlineData("ClientApp/**")]
        [InlineData("**/*.cs")]
        [InlineData("**/*.js")]
        [InlineData("**/*.jsx")]
        [InlineData("**")]
        public void SQ5_Server_And_Screen_Code_Still_Needs_Coverage(string pattern)
        {
            Assert.DoesNotContain(pattern, CoverageExclusions());
        }

        [Fact]
        public void SQ5_Issues_Are_Still_Reported_For_The_Android_App_And_Scripts()
        {
            var m = Regex.Match(Workflow(), "sonar\\.exclusions=\"([^\"]*)\"");
            Assert.True(m.Success);
            foreach (var folder in new[] { "mobile", "scripts", "deploy" })
                Assert.DoesNotContain(folder, m.Groups[1].Value);
        }
    }
}
