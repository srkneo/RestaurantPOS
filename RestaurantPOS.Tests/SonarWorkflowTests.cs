using System;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using Xunit;

namespace RestaurantPOS.Tests
{
    // SQ1: the SonarQube Cloud workflow scans every PR and master, keeps the token secret and never blocks
    // Dependabot or fork pull requests (they get no secrets).
    public class SonarWorkflowTests
    {
        private static string RepoRoot()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj")))
                dir = dir.Parent;
            Assert.NotNull(dir);
            return dir!.FullName;
        }

        private static string Workflow()
        {
            var path = Path.Combine(RepoRoot(), ".github", "workflows", "sonar.yml");
            Assert.True(File.Exists(path), "Missing .github/workflows/sonar.yml (SQ1)");
            return File.ReadAllText(path).Replace("\r\n", "\n");
        }

        [Fact]
        public void SQ1_Runs_On_Every_Pull_Request_And_On_Master()
        {
            var y = Workflow();
            Assert.Contains("\n  pull_request:", y);
            Assert.Matches(new Regex(@"push:\s*\n\s*branches:\s*\[master\]"), y);
        }

        [Fact]
        public void SQ1_Checks_Out_Full_History_For_New_Code()
        {
            Assert.Contains("fetch-depth: 0", Workflow());
        }

        [Fact]
        public void SQ1_Uses_The_Project_And_Organization_Keys()
        {
            var y = Workflow();
            Assert.Contains("/k:\"srkneo_RestaurantPOS\"", y);
            Assert.Contains("/o:\"srkneo\"", y);
            Assert.Contains("sonar.host.url=\"https://sonarcloud.io\"", y);
        }

        [Fact]
        public void SQ1_Sends_Coverage_From_Server_And_Screens()
        {
            var y = Workflow();
            Assert.Contains("coverage.opencover.xml", y);
            Assert.Contains("Format=opencover", y);
            Assert.Contains("ClientApp/ClientApp/coverage/lcov.info", y);
            Assert.Contains("--coverage.reporter=lcov", y);
            Assert.Contains("dotnet sonarscanner end", y);
        }

        [Fact]
        public void SQ1_Token_Only_Comes_From_The_Secret_And_Is_Never_Printed()
        {
            var y = Workflow();
            Assert.Equal(1, Regex.Matches(y, @"secrets\.SONAR_TOKEN").Count);
            Assert.DoesNotMatch(new Regex(@"echo[^\n]*SONAR_TOKEN"), y);
            Assert.DoesNotMatch(new Regex(@"sqp_|squ_|sqa_"), y);
            Assert.DoesNotMatch(new Regex(@"(?m)^\s*-?\s*run:.*\$\{\{\s*secrets\."), y);
        }

        [Fact]
        public void SQ1_Without_A_Token_The_Job_Skips_And_Passes()
        {
            var y = Workflow();
            Assert.Contains("if: env.SONAR_TOKEN == ''", y);
            Assert.Contains("Sonar skipped: no token", y);
            var steps = y.Split("\n      - ").Skip(1).ToList();
            Assert.NotEmpty(steps);
            foreach (var step in steps.Where(s => !s.Contains("Sonar skipped without a token")))
                Assert.Contains("if: env.SONAR_TOKEN != ''", step);
        }

        [Fact]
        public void SQ1b_No_Unquoted_Run_Value_Contains_Colon_Space()
        {
            // PR #382: `run: echo "Sonar skipped: no token"` is invalid YAML (": " inside a plain value),
            // so GitHub never started the Sonar job. Use a block (|) or quote the whole value.
            var bad = new Regex(@"(?m)^\s*(?:-\s*)?run: (?![""'|>])[^\n]*: ");
            foreach (var file in Directory.GetFiles(Path.Combine(RepoRoot(), ".github", "workflows"), "*.yml"))
                Assert.False(bad.IsMatch(File.ReadAllText(file).Replace("\r\n", "\n")), $"Unquoted ': ' in a run value: {Path.GetFileName(file)}");
        }

        [Fact]
        public void SQ1_Has_Time_Limits_So_It_Is_Never_Stuck()
        {
            var y = Workflow();
            Assert.Matches(new Regex(@"(?m)^    timeout-minutes: \d+"), y);
            Assert.True(Regex.Matches(y, @"(?m)^        timeout-minutes: \d+").Count >= 5);
        }
    }
}
