using System;
using System.IO;
using Xunit;

namespace RestaurantPOS.Tests
{
    // CI2 (Mahesh, 10 Dec 2026): E2E tests split over parallel shards; the job named e2e stays as the check
    // that runner2.ps1 and branch protection wait for, and it fails when any shard failed.
    // 8CI01 (Mahesh, 17 Dec 2026): 4 shards instead of 2, because the grocery tests made each shard too long.
    public class E2eShardTests
    {
        private static string Workflow()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj")))
                dir = dir.Parent;
            Assert.NotNull(dir);
            var path = Path.Combine(dir!.FullName, ".github", "workflows", "e2e.yml");
            Assert.True(File.Exists(path), "Missing .github/workflows/e2e.yml");
            return File.ReadAllText(path).Replace("\r\n", "\n");
        }

        [Fact]
        public void CI01_Tests_Run_In_Four_Shards()
        {
            var w = Workflow();
            Assert.Contains("shard: [1, 2, 3, 4]", w);
            Assert.Contains("npx playwright test --shard=${{ matrix.shard }}/4", w);
        }

        [Fact]
        public void CI01_Negative_No_Two_Shard_Leftovers()
        {
            var w = Workflow();
            Assert.DoesNotContain("shard: [1, 2]\n", w);
            Assert.DoesNotContain("--shard=${{ matrix.shard }}/2", w);
            Assert.Single(System.Text.RegularExpressions.Regex.Matches(w, @"--shard="));
        }

        [Fact]
        public void CI2_One_Failing_Shard_Does_Not_Cancel_The_Other()
        {
            Assert.Contains("fail-fast: false", Workflow());
        }

        [Fact]
        public void CI2_Job_Named_E2e_Still_Exists_And_Waits_For_All_Shards()
        {
            var w = Workflow();
            Assert.Contains("\n  e2e:\n", w);
            Assert.Contains("needs: e2e-shard", w);
            Assert.Contains("if: always()", w);
            Assert.Contains("needs.e2e-shard.result }}\" != \"success\"", w);
        }

        [Fact]
        public void CI2_Negative_Each_Shard_Uploads_Its_Own_Report()
        {
            var w = Workflow();
            Assert.Contains("name: playwright-report-${{ matrix.shard }}", w);
            Assert.DoesNotContain("name: playwright-report\n", w);
        }

        [Fact]
        public void CI2_Negative_Tests_Are_Not_Run_Unsharded()
        {
            Assert.DoesNotContain("- run: npx playwright test\n", Workflow());
        }
    }
}
