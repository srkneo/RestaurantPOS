using System;
using System.IO;
using Xunit;

namespace RestaurantPOS.Tests
{
    // KDS3: the same APK installs on Android TV / TV sticks: leanback and touchscreen are optional, the app is on the
    // TV home screen (LEANBACK_LAUNCHER + banner), and on a TV the screen stays on.
    public class AndroidTvManifestTests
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

        [Fact]
        public void KDS3_Manifest_Makes_Tv_Features_Optional_And_Adds_The_Tv_Launcher()
        {
            var m = Read("mobile/android/app/src/main/AndroidManifest.xml");
            Assert.Contains("<uses-feature android:name=\"android.software.leanback\" android:required=\"false\" />", m);
            Assert.Contains("<uses-feature android:name=\"android.hardware.touchscreen\" android:required=\"false\" />", m);
            Assert.Contains("<category android:name=\"android.intent.category.LEANBACK_LAUNCHER\" />", m);
            Assert.Contains("<category android:name=\"android.intent.category.LAUNCHER\" />", m);
            Assert.Contains("android:banner=\"@drawable/banner\"", m);
            Assert.True(File.Exists(Path.Combine(Root(), "mobile", "android", "app", "src", "main", "res", "drawable", "banner.xml")));
        }

        [Fact]
        public void KDS3_Tv_Keeps_The_Screen_On_And_Tells_The_Page()
        {
            var a = Read("mobile/android/app/src/main/java/pos/allinone/app/MainActivity.kt");
            Assert.Contains("UI_MODE_TYPE_TELEVISION", a);
            Assert.Contains("FLAG_KEEP_SCREEN_ON", a);
            Assert.Contains("fun isTv(): Boolean", a);
        }
    }
}
