using System;
using System.IO;
using System.Text.RegularExpressions;
using Xunit;

namespace RestaurantPOS.Tests
{
    // SQ3c (Sonar kotlin:S7204): the Android release build is shrunk and obfuscated by R8, the methods of the two
    // JavaScript bridges (AioPrinter, AioApp) keep their names, and the Android check builds the release APK too.
    public class AndroidMinifyTests
    {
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

        private static string ReleaseBlock()
        {
            var g = Read("mobile/android/app/build.gradle.kts");
            var m = Regex.Match(g, @"buildTypes\s*\{\s*release\s*\{(?<b>[^}]*)\}");
            Assert.True(m.Success, "buildTypes { release { ... } } not found in build.gradle.kts");
            return m.Groups["b"].Value;
        }

        // The rules file without its comment lines.
        private static string Rules()
        {
            var lines = Read("mobile/android/app/proguard-rules.pro").Split('\n');
            return string.Join("\n", Array.FindAll(lines, l => !l.TrimStart().StartsWith('#')));
        }

        [Fact]
        public void SQ3c_Release_Build_Is_Minified_With_The_Project_Rules()
        {
            var b = ReleaseBlock();
            Assert.Contains("isMinifyEnabled = true", b);
            Assert.Contains("proguardFiles(getDefaultProguardFile(\"proguard-android-optimize.txt\"), \"proguard-rules.pro\")", b);
            Assert.Contains("if (aioKeystore != null) signingConfig = signingConfigs.getByName(\"release\")", b);
        }

        [Fact]
        public void SQ3c_Minify_Is_Never_Switched_Off()
        {
            var g = Read("mobile/android/app/build.gradle.kts");
            Assert.DoesNotMatch(new Regex(@"isMinifyEnabled\s*=\s*fal" + "se"), g);
            Assert.Single(Regex.Matches(g, @"isMinifyEnabled"));
        }

        [Fact]
        public void SQ3c_Bridge_Methods_Keep_Their_Names()
        {
            var r = Rules();
            Assert.Contains("-keepattributes *Annotation*", r);
            Assert.Contains("-keepattributes JavascriptInterface", r);
            Assert.Matches(new Regex(@"-keepclassmembers class \* \{\s*@android\.webkit\.JavascriptInterface <methods>;\s*\}"), r);
            // Both bridges mark their methods with the annotation, so the one rule covers them.
            var main = Read("mobile/android/app/src/main/java/pos/allinone/app/MainActivity.kt");
            Assert.Contains("\"AioPrinter\")", main);
            Assert.Contains("web.addJavascriptInterface(StartScreen(), \"AioApp\")", main);
            Assert.Contains("@JavascriptInterface", main);
            Assert.Contains("@JavascriptInterface", Read("mobile/android/app/src/main/java/pos/allinone/app/AioPrinter.kt"));
        }

        [Fact]
        public void SQ3c_Rules_Do_Not_Undo_The_Obfuscation()
        {
            var r = Rules();
            Assert.DoesNotContain("-dont" + "obfuscate", r);
            Assert.DoesNotContain("-dont" + "shrink", r);
            // Keeping whole classes would leave every name readable again.
            Assert.DoesNotMatch(new Regex(@"-keep\s+class\s+pos\.allinone\.app\.\*+\s*\{\s*\*;\s*\}"), r);
            Assert.DoesNotMatch(new Regex(@"-keep\s+class\s+\*+\s*\{\s*\*;\s*\}"), r);
        }

        [Fact]
        public void SQ3c_Android_Check_Builds_The_Release_Apk_After_The_Tests()
        {
            var y = Read(".github/workflows/android.yml");
            Assert.Contains("run: gradle --no-daemon assembleRelease", y);
            Assert.Contains("run: gradle --no-daemon assembleDebug", y);
            Assert.True(y.IndexOf("testOnlineDebugUnitTest testOfflineDebugUnitTest", StringComparison.Ordinal) is > 0 and var tests && tests < y.IndexOf("assembleRelease", StringComparison.Ordinal));
            // The check never signs: no signing secrets in the pull request workflow.
            Assert.DoesNotContain("secrets.ANDROID", y);
        }
    }
}
