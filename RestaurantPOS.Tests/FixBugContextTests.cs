using System;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using Xunit;

namespace RestaurantPOS.Tests
{
    // BUGFIX2 (Mahesh, 10 Dec 2026): the drill showed qwen2.5-coder:14b at 32k context running 34% on the CPU.
    // fix-bug.ps1 now sends only the files named in the alert and caps the context at 16k.
    public class FixBugContextTests
    {
        private static string Repo(params string[] parts)
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj")))
                dir = dir.Parent;
            Assert.NotNull(dir);
            return Path.Combine(dir!.FullName, Path.Combine(parts));
        }

        private static string Script() => File.ReadAllText(Repo("scripts", "fix-bug.ps1")).Replace("\r\n", "\n");
        private static string Settings() => File.ReadAllText(Repo("scripts", "fix-bug", "aider.model.settings.yml")).Replace("\r\n", "\n");

        [Fact]
        public void BUGFIX2_Only_The_Files_In_The_Stack_Frames_Go_To_The_Model()
        {
            var s = Script();
            Assert.Contains("$hasFrames = $list.Count -gt 0", s);
            Assert.Contains("if (-not $hasFrames -and -not ($kind -eq 'frontend'", s);
        }

        [Fact]
        public void BUGFIX2_Aider_Gets_The_Model_Settings_File()
        {
            Assert.Contains("\"--model-settings-file\", (Join-Path $PSScriptRoot \"fix-bug\\aider.model.settings.yml\")", Script());
            Assert.True(File.Exists(Repo("scripts", "fix-bug", "aider.model.settings.yml")));
        }

        [Fact]
        public void BUGFIX2_Settings_Name_The_Same_Model_As_The_Script()
        {
            var model = Regex.Match(Script(), "\\$script:AiderModel = \"([^\"]+)\"").Groups[1].Value;
            Assert.False(string.IsNullOrEmpty(model));
            Assert.Contains("- name: " + model + "\n", Settings());
        }

        [Fact]
        public void BUGFIX2_Negative_Context_Is_Capped_At_16k_Or_Less()
        {
            var m = Regex.Match(Settings(), "num_ctx: (\\d+)");
            Assert.True(m.Success, "num_ctx missing");
            var n = int.Parse(m.Groups[1].Value);
            Assert.InRange(n, 8192, 16384);
        }

        [Fact]
        public void BUGFIX2_Negative_Script_Stays_Ascii_Only_For_PowerShell_5()
        {
            var bytes = File.ReadAllBytes(Repo("scripts", "fix-bug.ps1"));
            var start = bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF ? 3 : 0;
            for (var i = start; i < bytes.Length; i++) Assert.True(bytes[i] < 128, "non-ASCII byte at " + i);
        }
    }
}
