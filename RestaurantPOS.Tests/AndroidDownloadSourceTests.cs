using System;
using System.IO;
using Xunit;

namespace RestaurantPOS.Tests
{
    // APP1b2: the wiring of the Android app download that the PC build cannot run: Caddy serves ./app, the API reads it,
    // deploy.sh creates it, the Android release workflow fills it with SIGNED apps only, and the app shows the bar.
    public class AndroidDownloadSourceTests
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
            Assert.True(File.Exists(path), "Missing " + rel);
            return File.ReadAllText(path).Replace("\r\n", "\n");
        }

        [Fact]
        public void APP1b2_Caddy_Serves_The_Apk_From_The_App_Folder()
        {
            var caddy = Read("deploy/Caddyfile");
            Assert.Contains("handle /app/allinone-pos.apk {", caddy);
            Assert.Contains("root * /srv", caddy);
            Assert.Contains("header Content-Type application/vnd.android.package-archive", caddy);
            Assert.True(caddy.IndexOf("handle /app/allinone-pos.apk", StringComparison.Ordinal) < caddy.IndexOf("handle @api", StringComparison.Ordinal));
        }

        [Fact]
        public void APP1b2_Compose_Mounts_The_App_Folder_Read_Only()
        {
            var compose = Read("deploy/docker-compose.prod.yml");
            Assert.Contains("App__AndroidDir: /app/android", compose);
            Assert.Contains("- ./app:/app/android:ro", compose);
            Assert.Contains("- ./app:/srv/app:ro", compose);
            Assert.Contains("mkdir -p backups update app", Read("deploy/deploy.sh"));
        }

        [Fact]
        public void APP1b2_Only_Signed_Apps_Go_To_The_Server_And_The_Previous_One_Is_Kept()
        {
            var y = Read(".github/workflows/android-release.yml");
            Assert.Contains("if: needs.apk.outputs.signed == 'true'", y);
            Assert.Contains("environment: production", y);
            Assert.Contains("mv -f allinone-pos.apk allinone-pos-previous.apk", y);
            Assert.Contains("printf '%s\\n' \"$1\" > version.txt", y);
            Assert.Contains("::notice::No production server secrets", y);
            Assert.Contains("- name: Remove the SSH key\n        if: always()\n        run: rm -f ~/.ssh/deploy", y);
        }

        [Fact]
        public void APP1b2_App_Asks_Its_Own_Server_And_Shows_The_Bar()
        {
            var main = Read("mobile/android/app/src/main/java/pos/allinone/app/MainActivity.kt");
            Assert.Contains("checkForNewVersion()", main);
            Assert.Contains("UpdateLogic.showBar(latest, appVersion())", main);
            Assert.Contains("conn.instanceFollowRedirects = false", main);
            var logic = Read("mobile/android/app/src/main/java/pos/allinone/app/UpdateLogic.kt");
            Assert.Contains("const val API_PATH = \"/api/app/android\"", logic);
            Assert.Contains("A new version of the app is ready.", logic);
        }
    }
}
