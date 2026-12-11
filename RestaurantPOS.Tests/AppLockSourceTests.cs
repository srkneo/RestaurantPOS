using System;
using System.IO;
using Xunit;

namespace RestaurantPOS.Tests
{
    // APP2: the Android app's fingerprint lock uses Android's own prompt (fingerprint, face or phone PIN), is set only
    // from the bundled start screen, and is never offered on a TV or below Android 10. JUnit (AppLockLogicTest) checks
    // the timing; this checks the wiring that the PC build cannot compile.
    public class AppLockSourceTests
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

        private const string App = "mobile/android/app/src/main/java/pos/allinone/app/";

        [Fact]
        public void APP2_MainActivity_Uses_The_Android_Prompt_With_Phone_Pin()
        {
            var a = Read(App + "MainActivity.kt");
            Assert.Contains("BiometricPrompt.Builder(this)", a);
            Assert.Contains("BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL", a);
            Assert.Contains("setDeviceCredentialAllowed(true)", a);
            Assert.Contains("AppLockLogic.shouldLock(", a);
            Assert.Contains("override fun onResume()", a);
            Assert.Contains("override fun onPause()", a);
            Assert.Contains("locked -> moveTaskToBack(true)", a);
            Assert.DoesNotContain("setNegativeButton", a); // not allowed together with the phone PIN
        }

        [Fact]
        public void APP2_Setting_Only_From_The_Start_Screen_And_Asks_Once_First()
        {
            var a = Read(App + "MainActivity.kt");
            Assert.Contains("fun lockInfo(): String", a);
            Assert.Contains("fun setLock(on: Boolean, minutes: Int): String", a);
            Assert.Contains("if (!onStart() || !lockAvailable) return \"error\"", a);
            Assert.Contains("if (!deviceSecure()) return \"nolock\"", a);
            Assert.Contains("return \"asking\"", a);
            var s = Read("mobile/android/app/src/main/assets/start.html");
            Assert.Contains("Lock the app with fingerprint", s);
            Assert.Contains("app.setLock(", s);
            Assert.Contains("window.aioLockSaved", s);
            Assert.Contains("<section class=\"lock\" id=\"lock\" hidden>", s);
        }

        [Fact]
        public void APP2_Never_On_A_Tv_Or_Below_Android_10_And_Manifest_Allows_Biometrics()
        {
            var l = Read(App + "AppLockLogic.kt");
            Assert.Contains("const val MIN_API = 29", l);
            Assert.Contains("!isTv && apiLevel >= MIN_API", l);
            Assert.Contains("const val DEFAULT_MINUTES = 5", l);
            var m = Read("mobile/android/app/src/main/AndroidManifest.xml");
            Assert.Contains("<uses-permission android:name=\"android.permission.USE_BIOMETRIC\" />", m);
            Assert.True(File.Exists(Path.Combine(Root(), "mobile", "android", "app", "src", "test", "java", "pos", "allinone", "app", "AppLockLogicTest.kt")));
        }
    }
}
