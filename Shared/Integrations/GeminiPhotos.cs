using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.Configuration;

namespace POSSystem.Integrations
{
    public sealed record PhotoFile(byte[] Bytes, string ContentType)
    {
        // The content decides what a picture is, not its name or the type the browser sent. null = no PNG, JPG or WebP.
        public static string? TypeOf(byte[] b)
        {
            if (b.AsSpan().StartsWith(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A })) return "image/png";
            if (b.AsSpan().StartsWith(new byte[] { 0xFF, 0xD8, 0xFF })) return "image/jpeg";
            return b.Length >= 12 && b.AsSpan().StartsWith("RIFF"u8) && b.AsSpan(8).StartsWith("WEBP"u8) ? "image/webp" : null;
        }
    }

    // NotSetUp = this server has no key, so nothing was tried.
    public sealed class PhotoReadException : Exception
    {
        public PhotoReadException(string message, bool notSetUp = false, Exception? inner = null) : base(message, inner) => NotSetUp = notSetUp;
        public bool NotSetUp { get; }
    }

    // SBP1: Google's Gemini vision model reads photos and answers in the JSON shape asked for (menu photos, supplier bills). Settings: Gemini__ApiKey
    // (required), Gemini__Model and Gemini__FallbackModel (optional). Busy answers (429/500/503) are retried, then the fallback model is tried. A
    // retired model (404) goes straight to the fallback.
    public sealed class GeminiPhotos
    {
        public const string DefaultModel = "gemini-3.6-flash";
        public const string DefaultFallbackModel = "gemini-3.5-flash";
        public const int AttemptsPerModel = 2;

        // Pause before retry number n (1-based). Tests set it to zero.
        public Func<int, TimeSpan> RetryDelay { get; set; } = n => TimeSpan.FromSeconds(n * 3);

        private readonly HttpClient _http;
        private readonly string? _apiKey;
        private readonly string[] _models;
        private readonly string _reader;

        // reader: how the messages call it, for example "menu reader".
        public GeminiPhotos(HttpClient http, IConfiguration config, string reader)
        {
            _http = http;
            _reader = reader;
            _apiKey = config["Gemini:ApiKey"];
            var model = string.IsNullOrWhiteSpace(config["Gemini:Model"]) ? DefaultModel : config["Gemini:Model"]!.Trim();
            var fallback = string.IsNullOrWhiteSpace(config["Gemini:FallbackModel"]) ? DefaultFallbackModel : config["Gemini:FallbackModel"]!.Trim();
            _models = string.Equals(fallback, model, StringComparison.OrdinalIgnoreCase) ? new[] { model } : new[] { model, fallback };
        }

        public bool IsSetUp => !string.IsNullOrWhiteSpace(_apiKey);

        private static bool IsBusy(int status) => status is 0 or 429 or 500 or 503;

        // The body of Google's answer.
        public async Task<string> AskAsync(string prompt, object shape, IReadOnlyList<PhotoFile> photos, CancellationToken ct)
        {
            if (!IsSetUp) throw new PhotoReadException($"The {_reader} is not set up on this server (Gemini__ApiKey is missing).", notSetUp: true);
            var payload = Request(prompt, shape, photos);
            var last = 0;
            foreach (var model in _models)
            {
                for (var attempt = 1; attempt <= AttemptsPerModel; attempt++)
                {
                    if (attempt > 1) await Task.Delay(RetryDelay(attempt - 1), ct);
                    var (status, body) = await SendAsync(model, payload, ct);
                    if (status is >= 200 and < 300) return body;
                    last = status;
                    if (status == 404) break; // this model is retired: try the next one
                    if (!IsBusy(status)) // bad key, bad request: retrying will not help
                        throw new PhotoReadException($"The {_reader} refused the request ({status}). Check the Gemini key and model on the server.");
                }
            }
            throw new PhotoReadException(last == 404 ? $"The {_reader} model is no longer available. Set Gemini__Model on the server to a current model."
                : $"Google's {_reader} is busy right now. Try again in a few minutes.");
        }

        // Status 0 = no answer (network problem or timeout), treated like busy.
        private async Task<(int Status, string Body)> SendAsync(string model, object payload, CancellationToken ct)
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, $"https://generativelanguage.googleapis.com/v1beta/models/{Uri.EscapeDataString(model)}:generateContent");
            request.Headers.Add("x-goog-api-key", _apiKey);
            request.Content = JsonContent.Create(payload);
            try
            {
                using var response = await _http.SendAsync(request, ct);
                return ((int)response.StatusCode, await response.Content.ReadAsStringAsync(ct));
            }
            catch (Exception e) when (e is HttpRequestException || (e is TaskCanceledException && !ct.IsCancellationRequested))
            {
                return (0, string.Empty);
            }
        }

        public static object Request(string prompt, object shape, IReadOnlyList<PhotoFile> photos)
        {
            var parts = new List<object> { new { text = prompt } };
            parts.AddRange(photos.Select(p => (object)new { inline_data = new { mime_type = p.ContentType, data = Convert.ToBase64String(p.Bytes) } }));
            return new { contents = new[] { new { parts } }, generationConfig = new { temperature = 0, responseMimeType = "application/json", responseSchema = shape } };
        }

        // Gemini answers { candidates: [ { content: { parts: [ { text: "<our JSON>" } ] } } ] }. Gives that JSON.
        public static JsonDocument Answer(string body, string reader)
        {
            try
            {
                using var doc = JsonDocument.Parse(body);
                if (!doc.RootElement.TryGetProperty("candidates", out var candidates) || candidates.GetArrayLength() == 0)
                    throw new PhotoReadException($"The {reader} gave no answer. Try clearer photos.");
                if (!candidates[0].TryGetProperty("content", out var content) || !content.TryGetProperty("parts", out var parts))
                    throw new PhotoReadException($"The {reader} could not read these photos. Try clearer photos.");
                return JsonDocument.Parse(string.Concat(parts.EnumerateArray().Where(p => p.TryGetProperty("text", out _)).Select(p => p.GetProperty("text").GetString())));
            }
            catch (JsonException e)
            {
                throw new PhotoReadException($"The {reader}'s answer could not be understood. Try again.", inner: e);
            }
        }
    }
}
