using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace AllInOnePOS.Core;

// WIN1c: a newer version of this edition, as GET /api/app/windows on the server names it.
public sealed partial record UpdateOffer(string Version, string Url, string FileName, string Sha256, long Size)
{
    public const string ApiPath = "/api/app/windows";
    public const long MaxSize = 600L * 1024 * 1024;

    // Updates come only over https: a till that opens a shop PC's plain http address asks the cloud instead.
    public static string Source(string server) => server.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ? server : Edition.Cloud;

    // Null: nothing newer for this edition, or an answer that is not to be trusted (another site, an odd name, no hash).
    public static UpdateOffer? Read(string json, Edition edition, string current, string source)
    {
        Release? release;
        try
        {
            release = JsonSerializer.Deserialize<Release>(json, Json.Options);
        }
        catch (JsonException)
        {
            return null;
        }
        if (release?.Version is not { } version || !IsNewer(version, current)) return null;
        var name = edition.InstallerName(version);
        var found = release.Installers?.FirstOrDefault(i => i is not null && i.Edition == edition.Key && i.Shop == edition.Shop);
        if (found is not { Url: { } url, Sha256: { } hash, Size: > 0 and <= MaxSize } || !Sha().IsMatch(hash)) return null;
        // Exactly this file on the server that was asked, never an address the answer made up.
        return url == $"/app/windows/{name}" ? new UpdateOffer(version, source + url, name, hash, found.Size) : null;
    }

    public static bool IsNewer(string version, string current) =>
        Number().IsMatch(version) && System.Version.TryParse(version, out var next) && System.Version.TryParse(current, out var now) && next > now;

    // WINUP1: the promised file is on the PC already, for example because Windows was not allowed to install it the first time.
    public async Task<bool> IsThere(string file)
    {
        var here = new FileInfo(file);
        if (!here.Exists || here.Length != Size) return false;
        await using var read = here.OpenRead();
        return Convert.ToHexStringLower(await SHA256.HashDataAsync(read)) == Sha256;
    }

    // Copies the download to the file and says whether it is the promised one. A wrong or longer download is deleted.
    // step: how many bytes are there, after each part.
    public async Task<bool> SaveChecked(Stream download, string file, CancellationToken stop = default, Action<long>? step = null)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(file)!);
        var good = false;
        try
        {
            using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            await using (var to = File.Create(file))
            {
                var buffer = new byte[128 * 1024];
                long total = 0;
                int read;
                while ((read = await download.ReadAsync(buffer, stop)) > 0)
                {
                    total += read;
                    if (total > Size) return false;
                    hash.AppendData(buffer, 0, read);
                    await to.WriteAsync(buffer.AsMemory(0, read), stop);
                    step?.Invoke(total);
                }
                good = total == Size && Convert.ToHexStringLower(hash.GetHashAndReset()) == Sha256;
            }
            return good;
        }
        finally
        {
            if (!good) File.Delete(file);
        }
    }

    [GeneratedRegex(@"^\d{1,3}\.\d{1,3}\.\d{1,3}$")]
    private static partial Regex Number();

    [GeneratedRegex("^[0-9a-f]{64}$")]
    private static partial Regex Sha();

    private sealed record Release(string? Version, List<Installer?>? Installers);
    private sealed record Installer(string? Edition, bool Shop, string? Url, string? Sha256, long Size);
}
