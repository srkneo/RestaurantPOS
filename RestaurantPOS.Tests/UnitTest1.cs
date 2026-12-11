using System;
using System.IO;
using System.Text.RegularExpressions;
using Xunit;

namespace RestaurantPOS.Tests;

// SQ3a (Sonar High, 11 Dec 2026): this file held an empty Test1 with no assertion (csharpsquid:S2699).
// Task files cannot delete a file, so it now checks the SQ3a fixes in the sources.
public class UnitTest1
{
    private static readonly TimeSpan RegexTimeout = TimeSpan.FromSeconds(2);

    private static string RepoRoot()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj")))
            dir = dir.Parent;
        Assert.NotNull(dir);
        return dir!.FullName;
    }

    private static string Read(params string[] parts)
    {
        var path = Path.Combine(RepoRoot(), Path.Combine(parts));
        Assert.True(File.Exists(path), "Missing " + path);
        return File.ReadAllText(path).Replace("\r\n", "\n");
    }

    [Fact]
    public void SQ3a_Outside_Actions_Are_Pinned_To_A_Full_Commit_Sha()
    {
        var pinned = 0;
        foreach (var file in Directory.GetFiles(Path.Combine(RepoRoot(), ".github", "workflows"), "*.yml"))
        {
            var text = File.ReadAllText(file);
            foreach (Match m in Regex.Matches(text, @"uses:\s*([^\s@]+)@(\S+)", RegexOptions.None, RegexTimeout))
            {
                var action = m.Groups[1].Value;
                if (action.StartsWith("actions/", StringComparison.Ordinal) || action.StartsWith("github/", StringComparison.Ordinal))
                    continue;
                Assert.True(Regex.IsMatch(m.Groups[2].Value, "^[0-9a-f]{40}$", RegexOptions.None, RegexTimeout),
                    Path.GetFileName(file) + ": " + action + " must use a full commit SHA (githubactions:S7637)");
                pinned++;
            }
        }
        Assert.True(pinned >= 7, "Expected at least 7 pinned outside actions, found " + pinned);
    }

    [Fact]
    public void SQ3a_Negative_No_Outside_Action_Keeps_A_Moving_Tag()
    {
        var release = Read(".github", "workflows", "release.yml");
        Assert.DoesNotContain("docker/build-push-action@v7", release);
        Assert.DoesNotContain("docker/login-action@v4", release);
        Assert.DoesNotContain("docker/setup-buildx-action@v4", release);
        Assert.DoesNotContain("gradle/actions/setup-gradle@v4", Read(".github", "workflows", "android.yml"));
        Assert.DoesNotContain("gradle/actions/setup-gradle@v4", Read(".github", "workflows", "android-release.yml"));
        Assert.DoesNotContain("dependabot/fetch-metadata@v3", Read(".github", "workflows", "dependabot-automerge.yml"));
    }

    [Fact]
    public void SQ3a_Licence_Gate_Passes_RequestAborted_When_It_Writes_The_Lock_Message()
    {
        var gate = Read("Modules", "Platform", "LicenceGate.cs");
        Assert.Contains("code = \"licence-locked\" }, context.RequestAborted);", gate);
        Assert.DoesNotContain("code = \"licence-locked\" });", gate);
    }

    [Fact]
    public void SQ3a_Sonar_Script_Puts_Null_On_The_Left()
    {
        var script = Read("scripts", "sonar-issues.ps1");
        Assert.Contains("$null -ne $res.paging.total", script);
        Assert.Contains("$null -ne $res.total", script);
        Assert.DoesNotContain("-ne $null", script);
    }
}
