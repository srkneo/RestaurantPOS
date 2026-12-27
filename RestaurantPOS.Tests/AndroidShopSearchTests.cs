using System;
using System.IO;
using System.Text;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // TVFIND1: the Android and TV app asks the same question on the same port as the shop PC answers, and only its own start screen may ask.
    public class AndroidShopSearchTests
    {
        private const string App = "mobile/android/app/src/main/";

        private static string Read(string rel)
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj"))) dir = dir.Parent;
            Assert.NotNull(dir);
            return File.ReadAllText(Path.Combine(dir!.FullName, rel.Replace('/', Path.DirectorySeparatorChar))).Replace("\r\n", "\n");
        }

        [Fact]
        public void The_App_Asks_What_The_Shop_Pc_Answers()
        {
            var search = Read(App + "java/pos/allinone/app/ShopSearch.kt");
            Assert.Contains($"const val PORT = {ShopAnswer.Port}\n", search);
            Assert.Contains($"const val QUESTION = \"{ShopAnswer.Question}\"", search);
            var answer = Encoding.UTF8.GetString(ShopAnswer.Reply(Encoding.ASCII.GetBytes(ShopAnswer.Question), "Chaas Cafe", 8080)!);
            Assert.Equal("{\"pos\":\"AllInOnePOS\",\"name\":\"Chaas Cafe\",\"port\":8080}", answer);
        }

        [Fact]
        public void Only_The_Start_Screen_May_Search_And_It_Has_The_Button()
        {
            var main = Read(App + "java/pos/allinone/app/MainActivity.kt");
            Assert.Contains("fun findShops(milliseconds: Int) {\n            if (!onStart()) return\n", main);
            var page = Read(App + "assets/start.html");
            Assert.Contains("window.aioShopsFound = function (list)", page);
            Assert.Contains("find: 'Find my shop PC'", page);
            Assert.DoesNotContain("innerHTML", page);
        }
    }
}
