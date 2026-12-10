using System;
using System.IO;
using System.Text.RegularExpressions;
using Xunit;

namespace RestaurantPOS.Tests
{
    // APP1b1: every release tag builds the Android app and attaches it to the GitHub release. Signing secrets stay in
    // env, a missing keystore only gives a notice (never a failed release), release candidates get no app.
    public class AndroidReleaseWorkflowTests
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
            var path = Path.Combine(RepoRoot(), ".github", "workflows", "android-release.yml");
            Assert.True(File.Exists(path), "Missing .github/workflows/android-release.yml (APP1b1)");
            return File.ReadAllText(path).Replace("\r\n", "\n");
        }

        [Fact]
        public void APP1b1_Runs_On_Release_Tags_And_Skips_Release_Candidates()
        {
            var y = Workflow();
            Assert.Contains("tags: ['v*.*.*']", y);
            Assert.Contains("^[0-9]+\\.[0-9]+\\.[0-9]+$", y);
            Assert.Contains("release candidates and other tags get no app", y);
        }

        [Fact]
        public void APP1b1_Version_Code_Comes_From_The_Tag()
        {
            var y = Workflow();
            Assert.Contains("major * 10000 + minor * 100 + patch", y);
            Assert.Contains("-PaioVersionName=\"$VERSION\"", y);
            Assert.Contains("-PaioVersionCode=\"$CODE\"", y);
        }

        [Fact]
        public void APP1b1_Signing_Secrets_Stay_In_Env_And_Their_Absence_Is_Only_A_Notice()
        {
            var y = Workflow();
            foreach (var name in new[] { "ANDROID_KEYSTORE_B64", "ANDROID_KEYSTORE_PASSWORD", "ANDROID_KEY_ALIAS", "ANDROID_KEY_PASSWORD" })
                Assert.Equal(1, Regex.Matches(y, @"secrets\." + name + @"\b").Count);
            Assert.DoesNotMatch(new Regex(@"(?m)^\s*-?\s*run:.*\$\{\{\s*secrets\."), y);
            Assert.DoesNotMatch(new Regex(@"echo[^\n]*\$ANDROID_KEY"), y);
            Assert.Contains("::notice::No Android signing secrets yet", y);
            Assert.DoesNotContain("exit 1", y);
        }

        [Fact]
        public void APP1b1_Keystore_Is_Removed_Even_When_A_Step_Fails()
        {
            var y = Workflow();
            Assert.Matches(new Regex(@"- name: Remove the keystore\n\s+if: always\(\)\n\s+run: rm -f ""\$RUNNER_TEMP/aio-release.jks"""), y);
        }

        [Fact]
        public void APP1b1b_Manual_Run_Defaults_To_The_Latest_Release_And_Skips_Versions_Without_The_App()
        {
            var y = Workflow();
            Assert.Contains("required: false", y);
            Assert.Contains("gh release view -R \"$REPO\" --json tagName --jq .tagName", y);
            Assert.Contains("if [ -f mobile/android/settings.gradle.kts ]; then", y);
            Assert.Contains("is older than the Android app", y);
            Assert.Contains("steps.has.outputs.app == 'true'", y);
        }

        [Fact]
        public void APP1b1_Has_Time_Limits()
        {
            var y = Workflow();
            Assert.Matches(new Regex(@"(?m)^    timeout-minutes: \d+"), y);
            Assert.True(Regex.Matches(y, @"(?m)^        timeout-minutes: \d+").Count >= 2);
        }
    }
}
