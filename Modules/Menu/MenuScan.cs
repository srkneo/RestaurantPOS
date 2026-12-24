using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.Configuration;
using POSSystem.Integrations;

namespace POSSystem.Menu
{
    public record MenuPhoto(byte[] Bytes, string ContentType);

    // One dish read from a menu photo. Nothing is saved until the owner confirms the review table.
    public record MenuDraftItem(string Category, string Name, decimal Price, bool IsVeg, string? Description);

    public class MenuScanUnavailableException : Exception
    {
        public MenuScanUnavailableException(string message) : base(message) { }
    }

    public class MenuScanFailedException : Exception
    {
        public MenuScanFailedException(string message, Exception? inner = null) : base(message, inner) { }
    }

    // Reads dishes from photos of a paper menu. Replaced by a fake in tests.
    public interface IMenuReader
    {
        Task<IReadOnlyList<MenuDraftItem>> ReadAsync(IReadOnlyList<MenuPhoto> photos, CancellationToken ct);
    }

    // Google Gemini vision model. Settings: Gemini__ApiKey (required), Gemini__Model and Gemini__FallbackModel (optional).
    // Busy answers (429/500/503) are retried; then the fallback model is tried. A retired model (404) goes straight to the fallback.
    public class GeminiMenuReader : IMenuReader
    {
        public const string DefaultModel = GeminiPhotos.DefaultModel;
        public const string BusyMessage = "Google's menu reader is busy right now. Try again in a few minutes.";

        // Pause before retry number n (1-based). Tests set it to zero.
        public Func<int, TimeSpan> RetryDelay { get; set; } = n => TimeSpan.FromSeconds(n * 3);

        public const string Prompt =
            "These photos are the pages of one restaurant's printed menu, in order. List every dish with its price.\n" +
            "Rules:\n" +
            "- Keep each dish name exactly as printed, in the same script (Gujarati, Hindi or English). Do not translate.\n" +
            "- category: the section heading the dish is under, as printed. If there is none, use \"Other\".\n" +
            "- price: the rupee price of one portion, as a number. If a dish has several sizes or prices (for example half and full), " +
            "make one entry per size and add the size to the name, like \"Paneer Tikka (Half)\".\n" +
            "- isVeg: false only for egg, chicken, mutton, fish, prawn or other meat; otherwise true.\n" +
            "- description: only if a description is printed under the dish; otherwise an empty string.\n" +
            "- Skip headings without a price, phone numbers, addresses, timings, taxes and notes. Never invent dishes or prices.";

        private const string Reader = "menu reader";
        private readonly GeminiPhotos _photos;

        public GeminiMenuReader(HttpClient http, IConfiguration config) => _photos = new GeminiPhotos(http, config, Reader);

        public async Task<IReadOnlyList<MenuDraftItem>> ReadAsync(IReadOnlyList<MenuPhoto> photos, CancellationToken ct)
        {
            if (!_photos.IsSetUp) throw new MenuScanUnavailableException("Menu scan is not set up on this server (Gemini__ApiKey is missing).");
            _photos.RetryDelay = RetryDelay;
            try { return ParseResponse(await _photos.AskAsync(Prompt, Shape, photos.Select(p => new PhotoFile(p.Bytes, p.ContentType)).ToList(), ct)); }
            catch (PhotoReadException e) { throw new MenuScanFailedException(e.Message, e); }
        }

        private static readonly object Shape = new
        {
            type = "OBJECT",
            properties = new
            {
                items = new
                {
                    type = "ARRAY",
                    items = new
                    {
                        type = "OBJECT",
                        properties = new
                        {
                            category = new { type = "STRING" },
                            name = new { type = "STRING" },
                            price = new { type = "NUMBER" },
                            isVeg = new { type = "BOOLEAN" },
                            description = new { type = "STRING" }
                        },
                        required = new[] { "category", "name", "price", "isVeg" }
                    }
                }
            },
            required = new[] { "items" }
        };

        // Gemini answers { candidates: [ { content: { parts: [ { text: "<our JSON>" } ] } } ] }.
        public static IReadOnlyList<MenuDraftItem> ParseResponse(string body)
        {
            try
            {
                using var menu = GeminiPhotos.Answer(body, Reader);
                if (!menu.RootElement.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array)
                    return Array.Empty<MenuDraftItem>();

                var raw = new List<MenuDraftItem>();
                foreach (var item in items.EnumerateArray())
                {
                    raw.Add(new MenuDraftItem(
                        Str(item, "category"),
                        Str(item, "name"),
                        item.TryGetProperty("price", out var price) && price.ValueKind == JsonValueKind.Number && price.TryGetDecimal(out var p) ? p : -1m,
                        !item.TryGetProperty("isVeg", out var veg) || veg.ValueKind != JsonValueKind.False,
                        Str(item, "description")));
                }
                return MenuDraftRules.Clean(raw);
            }
            catch (PhotoReadException e)
            {
                throw new MenuScanFailedException(e.Message, e);
            }
        }

        private static string Str(JsonElement e, string name) =>
            e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? string.Empty : string.Empty;
    }

    public static class MenuDraftRules
    {
        public const int MaxItems = 300;

        // Tidy what the AI (or a CSV) produced: trim, fit the field sizes, drop rows without a name or a sensible price, drop repeats.
        public static IReadOnlyList<MenuDraftItem> Clean(IEnumerable<MenuDraftItem> items)
        {
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var result = new List<MenuDraftItem>();
            foreach (var i in items)
            {
                var name = Fit(i.Name, 100);
                if (name.Length == 0) continue;
                if (i.Price < 0 || i.Price > 100000) continue;
                var category = Fit(i.Category, 100);
                if (category.Length == 0) category = "Other";
                if (!seen.Add(category + "\n" + name)) continue;
                var description = Fit(i.Description, 500);
                result.Add(new MenuDraftItem(category, name, Math.Round(i.Price, 2), i.IsVeg, description.Length == 0 ? null : description));
                if (result.Count == MaxItems) break;
            }
            return result;
        }

        private static string Fit(string? value, int max)
        {
            var v = string.Join(' ', (value ?? string.Empty).Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
            return v.Length <= max ? v : v[..max].TrimEnd();
        }
    }
}
