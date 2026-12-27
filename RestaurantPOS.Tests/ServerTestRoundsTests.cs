using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.RegularExpressions;
using Xunit;

namespace RestaurantPOS.Tests
{
    // CI4 (Mahesh, 17 Dec 2026): one dotnet test run kept a test server in memory for every test, so the
    // server tests on GitHub took too long. scripts/test-rounds.sh runs them in 8 rounds by the first letter
    // of the test class (A B / C / D to I / J to N / O P / Q R / S / everything else), the same rounds as the
    // runner on Mahesh's PC, each its own "dotnet test --no-build --filter" run. It fails when a round fails
    // or when the rounds together do not run exactly the tests that "dotnet test --list-tests" lists.
    // The job names build-test and sonar stay, because branch protection and the runner wait for them.
    public class ServerTestRoundsTests
    {
        private static readonly string[] Rounds = { "A B", "C", "D E F G H I", "J K L M N", "O P", "Q R", "S", "" };

        private static string RepoFile(params string[] parts)
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj")))
                dir = dir.Parent;
            Assert.NotNull(dir);
            var path = Path.Combine(new[] { dir!.FullName }.Concat(parts).ToArray());
            Assert.True(File.Exists(path), "Missing " + string.Join("/", parts));
            return File.ReadAllText(path).Replace("\r\n", "\n");
        }

        private static string Script() => RepoFile("scripts", "test-rounds.sh");

        // The job block from "  name:" to the next job (or the end of the file).
        private static string Job(string workflow, string name)
        {
            var m = Regex.Match(workflow, @"(?ms)^  " + Regex.Escape(name) + @":\n(.*?)(?=^  [A-Za-z0-9_-]+:\n|\z)");
            Assert.True(m.Success, "Missing job " + name);
            return m.Groups[1].Value;
        }

        [Fact]
        public void CI4_Rounds_Follow_The_Runner()
        {
            Assert.Contains("ROUNDS=(\"A B\" \"C\" \"D E F G H I\" \"J K L M N\" \"O P\" \"Q R\" \"S\" \"\")", Script());
        }

        [Fact]
        public void CI4_Every_Letter_Is_In_At_Most_One_Round_And_T_To_Z_Go_To_The_Last()
        {
            var letters = Rounds.SelectMany(r => r.Split(' ', StringSplitOptions.RemoveEmptyEntries)).ToList();
            Assert.Equal(letters.Count, letters.Distinct().Count());
            Assert.Equal("ABCDEFGHIJKLMNOPQRS", string.Concat(letters));
            Assert.Equal("", Rounds[^1]);
            Assert.Contains("ALL=\"A B C D E F G H I J K L M N O P Q R S\"", Script());
        }

        // The round a test class goes to: the first lettered round with its first letter, or the last one.
        private static int RoundOf(string fullName)
        {
            const string ns = "RestaurantPOS.Tests.";
            if (!fullName.StartsWith(ns, StringComparison.Ordinal) || fullName.Length == ns.Length) return Rounds.Length - 1;
            var first = char.ToUpperInvariant(fullName[ns.Length]).ToString();
            var hits = Enumerable.Range(0, Rounds.Length - 1).Where(i => Rounds[i].Split(' ').Contains(first)).ToList();
            Assert.True(hits.Count <= 1, fullName + " is in more than one round");
            return hits.Count == 1 ? hits[0] : Rounds.Length - 1;
        }

        [Fact]
        public void CI4_Every_Test_Class_Lands_In_One_Round_And_No_Round_Is_Empty()
        {
            var classes = typeof(ServerTestRoundsTests).Assembly.GetTypes()
                .Where(t => t.IsClass && t.GetMethods().Any(m => m.GetCustomAttributes<FactAttribute>(true).Any()))
                .ToList();
            var perRound = classes.GroupBy(c => RoundOf(c.FullName!)).ToDictionary(g => g.Key, g => g.Count());
            for (var i = 0; i < Rounds.Length; i++)
                Assert.True(perRound.GetValueOrDefault(i) > 0, "Round " + (i + 1) + " has no test class");
            Assert.Equal(classes.Count, perRound.Values.Sum());
        }

        [Theory]
        [InlineData("RestaurantPOS.Tests.AccountsTests", 0)]
        [InlineData("RestaurantPOS.Tests.Architecture.ModuleTests", 0)]
        [InlineData("RestaurantPOS.Tests.ShiftTests", 6)]
        [InlineData("RestaurantPOS.Tests.TenantTests", 7)]
        [InlineData("RestaurantPOS.Tests.ZoneTests", 7)]
        [InlineData("POSSystem.Tests.AlertHelpers.HelperTests", 7)]
        public void CI4_Negative_Classes_After_S_Or_Outside_The_Namespace_Go_To_The_Last_Round(string fullName, int round)
        {
            Assert.Equal(round, RoundOf(fullName));
        }

        [Fact]
        public void CI4_Each_Round_Is_Its_Own_Run_Without_A_Build()
        {
            var s = Script();
            Assert.Contains("dotnet test \"$P\" --no-build --filter \"$(filter \"$r\")\"", s);
            Assert.Contains("FullyQualifiedName~$NS$l", s);
            Assert.Contains("FullyQualifiedName!~$NS$l", s);
            Assert.Contains("for r in \"${ROUNDS[@]}\"", s);
        }

        [Fact]
        public void CI4_The_Rounds_Must_Run_Every_Listed_Test()
        {
            var s = Script();
            Assert.Contains("--no-build --list-tests", s);
            Assert.Contains("The rounds hold $planned tests, but the test list has $listed", s);
            Assert.Contains("The rounds ran $total tests, but the test list has $chosen for them", s);
            Assert.Contains("ran $got tests, expected $want", s);
            Assert.Contains("exit $fail", s);
        }

        [Fact]
        public void CI4_Negative_A_Failed_Round_Does_Not_Stop_The_Others_But_Fails_The_Job()
        {
            var s = Script();
            Assert.Contains("code=${PIPESTATUS[0]}", s);
            Assert.Contains("[ \"$code\" -ne 0 ] && fail=1", s);
            Assert.DoesNotContain("set -e", s);
        }

        [Fact]
        public void CI5_The_Machines_Build_Once_Then_Run_Their_Rounds()
        {
            var job = Job(RepoFile(".github", "workflows", "ci.yml"), "server-tests");
            var pull = job.IndexOf("docker pull postgres:17-alpine", StringComparison.Ordinal);
            var build = job.IndexOf("run: dotnet build RestaurantPOS.Tests", StringComparison.Ordinal);
            var rounds = job.IndexOf("bash scripts/test-rounds.sh", StringComparison.Ordinal);
            Assert.True(pull >= 0 && build > pull && rounds > build, "pull the image, build, then the rounds");
            Assert.DoesNotContain("run: dotnet test RestaurantPOS.Tests", job);
        }

        // CI5 (28 Dec 2026): 4 machines, each with 2 of the 8 rounds; none left out, none twice, and one failed machine does not stop the others.
        [Theory]
        [InlineData("ci.yml", "server-tests")]
        [InlineData("sonar.yml", "coverage")]
        public void CI5_The_Machines_Share_All_Eight_Rounds(string file, string name)
        {
            var job = Job(RepoFile(".github", "workflows", file), name);
            var rounds = Regex.Match(job, @"rounds: \[(.+)\]").Groups[1].Value;
            Assert.Equal(Enumerable.Range(1, 8), Regex.Matches(rounds, @"\d").Select(m => int.Parse(m.Value)));
            Assert.Contains("fail-fast: false", job);
            Assert.Contains("bash scripts/test-rounds.sh --rounds \"${{ matrix.rounds }}\"", job);
        }

        [Fact]
        public void CI5_Build_Test_Fails_When_Any_Part_Failed_Or_Was_Skipped()
        {
            var job = Job(RepoFile(".github", "workflows", "ci.yml"), "build-test");
            Assert.Contains("needs: [server-tests, screens]", job);
            Assert.Contains("if: always()", job);
            Assert.Contains("needs.server-tests.result }}\" != \"success\"", job);
            Assert.Contains("needs.screens.result }}\" != \"success\"", job);
        }

        [Theory]
        [InlineData("ci.yml")]
        [InlineData("e2e.yml")]
        [InlineData("sonar.yml")]
        public void CI5_Negative_A_Branch_Is_Not_Tested_Twice(string file)
        {
            var y = RepoFile(".github", "workflows", file);
            Assert.DoesNotContain("feature/**", y);
            Assert.Contains("branches: [master]", y);
            Assert.Contains("cancel-in-progress: true", y);
        }

        [Fact]
        public void CI4_Sonar_Joins_The_Coverage_Of_All_Rounds()
        {
            var y = RepoFile(".github", "workflows", "sonar.yml");
            var tests = Job(y, "coverage");
            Assert.Contains("dotnet build RestaurantPOS.Tests", tests);
            Assert.Contains("--collect \"XPlat Code Coverage\" -- DataCollectionRunSettings.DataCollectors.DataCollector.Configuration.Format=opencover", tests);
            Assert.Contains("path: TestResults/rounds/**/coverage.opencover.xml", tests);
            var job = Job(y, "sonar");
            Assert.Contains("needs: coverage", job);
            Assert.Contains("needs.coverage.result != 'success'", job);
            Assert.Contains("pattern: coverage-*", job);
            // The build stands between begin and end, else the scanner sees no code.
            Assert.True(job.IndexOf("sonarscanner begin", StringComparison.Ordinal) < job.IndexOf("run: dotnet build RestaurantPOS.Tests", StringComparison.Ordinal));
            Assert.True(job.IndexOf("run: dotnet build RestaurantPOS.Tests", StringComparison.Ordinal) < job.IndexOf("sonarscanner end", StringComparison.Ordinal));
            // Every round writes its own coverage.opencover.xml; the scanner reads them all.
            Assert.Contains("sonar.cs.opencover.reportsPaths=\"**/coverage.opencover.xml\"", job);
            Assert.DoesNotContain("dotnet test RestaurantPOS.Tests --collect", job);
        }

        [Fact]
        public void CI4_Negative_No_Job_Is_Renamed()
        {
            Assert.Contains("\n  build-test:\n", RepoFile(".github", "workflows", "ci.yml"));
            Assert.Contains("\n  sonar:\n", RepoFile(".github", "workflows", "sonar.yml"));
        }
    }
}
