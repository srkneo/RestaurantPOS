using System;
using System.IO;
using System.Text.RegularExpressions;
using Xunit;

namespace RestaurantPOS.Tests
{
    // SQ3e1 (Sonar Web:S6853): every label on the Android start screen has text in the page itself, so it is
    // readable before the script fills in the chosen language. The script still replaces the text (en/gu/hi).
    public class StartScreenLabelTests
    {
        private static string Page()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj")))
                dir = dir.Parent;
            Assert.NotNull(dir);
            var path = Path.Combine(dir!.FullName, "mobile", "android", "app", "src", "main", "assets", "start.html");
            Assert.True(File.Exists(path), "Missing start.html");
            return File.ReadAllText(path).Replace("\r\n", "\n");
        }

        [Fact]
        public void SQ3e1_Labels_Have_Default_Text()
        {
            var s = Page();
            Assert.Contains("<label for=\"address\" id=\"label\">POS address</label>", s);
            Assert.Contains("<span id=\"lockLabel\">Lock the app with fingerprint</span>", s);
            Assert.Contains("<span id=\"lockAfter\">Lock after</span>", s);
        }

        [Fact]
        public void SQ3e1_Script_Still_Sets_The_Label_Language()
        {
            var s = Page();
            Assert.Contains("document.getElementById('label').textContent = T.label;", s);
            Assert.Contains("document.getElementById('lockLabel').textContent = L.on;", s);
            Assert.Contains("document.getElementById('lockAfter').textContent = L.after;", s);
        }

        [Fact]
        public void SQ3e1_No_Empty_Label_Or_Label_Text_Is_Left()
        {
            var s = Page();
            Assert.DoesNotMatch(new Regex(@"<label[^>]*>\s*</label>"), s);
            Assert.DoesNotMatch(new Regex(@"<span id=""(lockLabel|lockAfter)"">\s*</span>"), s);
        }
    }
}
