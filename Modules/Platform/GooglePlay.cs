using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.Caching.Memory;

namespace POSSystem.Platform
{
    // OFFA9b: what Google says about one subscription. State without "SUBSCRIPTION_STATE_": ACTIVE, CANCELED (runs to its end), IN_GRACE_PERIOD, ON_HOLD,
    // PAUSED, EXPIRED, PENDING (not paid yet). Replaced: the payment that this one took over, when somebody changed from a month to a year.
    public record PlayState(string State, string? Product, string? Plan, DateTime? Expires, bool Renews, bool Acknowledged, string? Replaced);
    public record PlayPlan(string Id, bool Active, decimal? Price);
    public record PlayKey(string Email, string PrivateKey);

    // Known: Google answered with a clear no; the words are for the platform owner.
    public class PlayException : Exception
    {
        public PlayException(string message, bool gone = false) : base(message) => Gone = gone;
        // This payment is not known (any more).
        public bool Gone { get; }
    }

    public interface IPlayStore
    {
        Task<PlayState> Read(PlayKey key, string package, string token, CancellationToken ct);
        Task Acknowledge(PlayKey key, string package, string product, string token, CancellationToken ct);
        Task<List<PlayPlan>> Plans(PlayKey key, string package, string product, CancellationToken ct);
    }

    // The Google Play Developer API, version 3. Only these two addresses are ever called; an address inside the key file is not used.
    public class GooglePlay : IPlayStore
    {
        public const string TokenAddress = "https://oauth2.googleapis.com/token";
        public const string Api = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications/";
        private const string Scope = "https://www.googleapis.com/auth/androidpublisher";
        private const string Prefix = "SUBSCRIPTION_STATE_";
        private readonly HttpClient _http;
        private readonly IMemoryCache _cache;
        private readonly TimeProvider _time;

        public GooglePlay(HttpClient http, IMemoryCache cache, TimeProvider time) => (_http, _cache, _time) = (http, cache, time);

        // The JSON file of a service account: its address and its key. Null: another file, or not whole.
        public static PlayKey? ReadKey(string? json)
        {
            try
            {
                using var doc = JsonDocument.Parse(json ?? "");
                var root = doc.RootElement;
                var (email, key) = (root.GetProperty("client_email").GetString(), root.GetProperty("private_key").GetString());
                if (root.GetProperty("type").GetString() != "service_account" || string.IsNullOrWhiteSpace(email) || string.IsNullOrWhiteSpace(key)) return null;
                using var rsa = RSA.Create();
                rsa.ImportFromPem(key);
                return new PlayKey(email.Trim(), key);
            }
            catch (Exception e) when (e is JsonException or KeyNotFoundException or InvalidOperationException or ArgumentException or CryptographicException)
            {
                return null;
            }
        }

        public static string Signed(PlayKey key, DateTimeOffset now)
        {
            static string Part(byte[] bytes) => Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
            var claims = new { iss = key.Email, scope = Scope, aud = TokenAddress, iat = now.ToUnixTimeSeconds(), exp = now.AddMinutes(55).ToUnixTimeSeconds() };
            var text = Part(JsonSerializer.SerializeToUtf8Bytes(new { alg = "RS256", typ = "JWT" })) + "." + Part(JsonSerializer.SerializeToUtf8Bytes(claims));
            using var rsa = RSA.Create();
            rsa.ImportFromPem(key.PrivateKey);
            return text + "." + Part(rsa.SignData(Encoding.ASCII.GetBytes(text), HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1));
        }

        public async Task<PlayState> Read(PlayKey key, string package, string token, CancellationToken ct)
        {
            var root = await Ask(key, HttpMethod.Get, $"{Uri.EscapeDataString(package)}/purchases/subscriptionsv2/tokens/{Uri.EscapeDataString(token)}", true, ct);
            var state = Text(root, "subscriptionState") ?? "";
            var item = root.TryGetProperty("lineItems", out var items) && items.ValueKind == JsonValueKind.Array
                ? items.EnumerateArray().OrderByDescending(i => Time(i, "expiryTime") ?? DateTime.MinValue).Cast<JsonElement?>().FirstOrDefault() : null;
            var plan = item is { } i1 && i1.TryGetProperty("offerDetails", out var offer) ? Text(offer, "basePlanId") : null;
            var renews = item is { } i2 && i2.TryGetProperty("autoRenewingPlan", out var auto) && auto.TryGetProperty("autoRenewEnabled", out var on) && on.ValueKind == JsonValueKind.True;
            return new PlayState(state.StartsWith(Prefix, StringComparison.Ordinal) ? state[Prefix.Length..] : state, item is { } i3 ? Text(i3, "productId") : null, plan,
                item is { } i4 ? Time(i4, "expiryTime") : null, renews, Text(root, "acknowledgementState") == "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED", Text(root, "linkedPurchaseToken"));
        }

        public Task Acknowledge(PlayKey key, string package, string product, string token, CancellationToken ct) =>
            Ask(key, HttpMethod.Post, $"{Uri.EscapeDataString(package)}/purchases/subscriptions/{Uri.EscapeDataString(product)}/tokens/{Uri.EscapeDataString(token)}:acknowledge", true, ct);

        public async Task<List<PlayPlan>> Plans(PlayKey key, string package, string product, CancellationToken ct)
        {
            var root = await Ask(key, HttpMethod.Get, $"{Uri.EscapeDataString(package)}/subscriptions/{Uri.EscapeDataString(product)}", false, ct);
            return !root.TryGetProperty("basePlans", out var plans) || plans.ValueKind != JsonValueKind.Array ? new List<PlayPlan>()
                : plans.EnumerateArray().Select(p => new PlayPlan(Text(p, "basePlanId") ?? "", Text(p, "state") == "ACTIVE", IndianPrice(p))).ToList();
        }

        // Google writes 120.50 as { units: "120", nanos: 500000000 }.
        private static decimal? IndianPrice(JsonElement plan)
        {
            if (!plan.TryGetProperty("regionalConfigs", out var regions) || regions.ValueKind != JsonValueKind.Array) return null;
            foreach (var region in regions.EnumerateArray().Where(r => Text(r, "regionCode") == "IN"))
            {
                if (!region.TryGetProperty("price", out var price)) return null;
                var units = decimal.TryParse(Text(price, "units"), NumberStyles.Integer, CultureInfo.InvariantCulture, out var u) ? u : 0;
                return units + (price.TryGetProperty("nanos", out var nanos) && nanos.TryGetInt32(out var n) ? n / 1_000_000_000m : 0);
            }
            return null;
        }

        private static string? Text(JsonElement e, string name) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

        private static DateTime? Time(JsonElement e, string name) =>
            DateTimeOffset.TryParse(Text(e, name), CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var at) ? at.UtcDateTime : null;

        private async Task<JsonElement> Ask(PlayKey key, HttpMethod method, string path, bool payment, CancellationToken ct)
        {
            using var request = new HttpRequestMessage(method, Api + path);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", await Access(key, ct));
            if (method == HttpMethod.Post) request.Content = JsonContent.Create(new { });
            var (status, body) = await Send(request, ct);
            if ((int)status is >= 200 and < 300) return body;
            if (status is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
                throw new PlayException("Google does not let this service account in yet. In the Play Console invite it under Users and permissions; it can take a day until it works.");
            if (payment && status is HttpStatusCode.NotFound or HttpStatusCode.Gone or HttpStatusCode.BadRequest) throw new PlayException("Google does not know this payment.", true);
            if (status == HttpStatusCode.NotFound) throw new PlayException("Google does not know this app or this subscription. Check both names in the Play Console.");
            throw new PlayException($"Google did not answer ({(int)status}). Try again later.");
        }

        private async Task<string> Access(PlayKey key, CancellationToken ct)
        {
            var name = "google-play:" + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(key.Email + key.PrivateKey)));
            if (_cache.TryGetValue(name, out string? kept) && kept != null) return kept;
            using var request = new HttpRequestMessage(HttpMethod.Post, TokenAddress)
            {
                Content = new FormUrlEncodedContent(new Dictionary<string, string> { ["grant_type"] = "urn:ietf:params:oauth:grant-type:jwt-bearer", ["assertion"] = Signed(key, _time.GetUtcNow()) }),
            };
            var (status, body) = await Send(request, ct);
            if (status != HttpStatusCode.OK || Text(body, "access_token") is not { } access)
                throw new PlayException((int)status is >= 400 and < 500 ? "Google does not take this key. Make a new key for the service account and paste it here." : $"Google did not answer ({(int)status}). Try again later.");
            _cache.Set(name, access, TimeSpan.FromMinutes(50));
            return access;
        }

        private async Task<(HttpStatusCode, JsonElement)> Send(HttpRequestMessage request, CancellationToken ct)
        {
            try
            {
                using var answer = await _http.SendAsync(request, ct);
                var text = await answer.Content.ReadAsStringAsync(ct);
                using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(text) ? "{}" : text);
                return (answer.StatusCode, doc.RootElement.Clone());
            }
            catch (Exception e) when (e is HttpRequestException or JsonException || (e is TaskCanceledException && !ct.IsCancellationRequested))
            {
                throw new PlayException("Google did not answer. Try again later.");
            }
        }
    }
}
