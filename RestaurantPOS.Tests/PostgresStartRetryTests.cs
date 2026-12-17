using System;
using System.IO;
using System.Threading.Tasks;
using Xunit;

namespace RestaurantPOS.Tests
{
    // FIX16 (Mahesh, 10 Dec 2026): GitHub failed to download postgres:17-alpine and 3 Postgres tests failed on a PR.
    // The image is now downloaded first in CI and the container start is tried 3 times.
    public class PostgresStartRetryTests
    {
        private static string Repo(params string[] parts)
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj")))
                dir = dir.Parent;
            Assert.NotNull(dir);
            var path = Path.Combine(dir!.FullName, Path.Combine(parts));
            Assert.True(File.Exists(path), "Missing " + path);
            return File.ReadAllText(path).Replace("\r\n", "\n");
        }

        [Fact]
        public async Task FIX16_Start_Succeeds_After_Two_Failed_Downloads()
        {
            var calls = 0;
            await PostgresFixture.RetryAsync(i => { calls++; if (i < 3) throw new InvalidOperationException("No such image"); return Task.CompletedTask; }, 3, TimeSpan.Zero);
            Assert.Equal(3, calls);
        }

        [Fact]
        public async Task FIX16_First_Success_Does_Not_Retry()
        {
            var calls = 0;
            await PostgresFixture.RetryAsync(_ => { calls++; return Task.CompletedTask; }, 3, TimeSpan.Zero);
            Assert.Equal(1, calls);
        }

        [Fact]
        public async Task FIX16_Negative_Gives_Up_After_Three_Tries_With_The_Last_Error()
        {
            var calls = 0;
            var ex = await Assert.ThrowsAsync<InvalidOperationException>(() =>
                PostgresFixture.RetryAsync(i => { calls++; throw new InvalidOperationException("fail " + i); }, 3, TimeSpan.Zero));
            Assert.Equal(3, calls);
            Assert.Equal("fail 3", ex.Message);
        }

        [Fact]
        public async Task FIX16_Negative_Zero_Tries_Is_Refused()
        {
            await Assert.ThrowsAsync<ArgumentOutOfRangeException>(() => PostgresFixture.RetryAsync(_ => Task.CompletedTask, 0, TimeSpan.Zero));
        }

        [Fact]
        public void FIX16_CI_Downloads_The_Image_Before_The_Tests()
        {
            var ci = Repo(".github", "workflows", "ci.yml");
            var pull = ci.IndexOf("docker pull postgres:17-alpine", StringComparison.Ordinal);
            // CI4: the server tests run in rounds through scripts/test-rounds.sh.
            var test = ci.IndexOf("bash scripts/test-rounds.sh", StringComparison.Ordinal);
            Assert.True(pull >= 0, "ci.yml must download postgres:17-alpine");
            Assert.True(test >= 0, "ci.yml must run the server tests with scripts/test-rounds.sh");
            Assert.True(pull < test, "the image must be downloaded before the tests");
            Assert.Contains("for i in 1 2 3", ci);
        }

        [Fact]
        public void FIX16_Fixture_Uses_The_Same_Image_As_CI()
        {
            var src = Repo("RestaurantPOS.Tests", "PostgresFlowTests.cs");
            Assert.Contains("new PostgreSqlBuilder(\"postgres:17-alpine\")", src);
            Assert.DoesNotContain("new PostgreSqlBuilder().WithImage", src);
        }
    }
}
