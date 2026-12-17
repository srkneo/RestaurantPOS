using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using POSSystem.Models;

namespace POSSystem.Platform
{
    public record StoreProfileDto(string RestaurantName, string OutletName, string? Address, string? Phone, string? Gstin, string? Fssai, string? ReceiptFooter, bool HasLogo,
        string? ReceiptHeader = null);
    // BILL1b1: ReceiptHeader left out (null) by older screens keeps the saved header; blank text clears it.
    public record StoreProfileRequest(string? RestaurantName, string? OutletName, string? Address, string? Phone, string? Gstin, string? Fssai, string? ReceiptFooter,
        string? ReceiptHeader = null);
    public record StoreSummaryDto(string RestaurantName, string OutletName, bool HasLogo);
    public record OutletSettingsDto(string TimeZone, int BusinessDayStartHour, bool DineInEnabled, bool TakeawayEnabled, OrderType DefaultOrderType,
        bool TakeawayNeedsName, int MaxItemQuantity, int FirstToken, bool KitchenScreenEnabled, string? MenuTextSize = null, bool? SimpleCounter = null,
        bool? AllowSupportAccess = null, bool? PayFirst = null, string? TokenSound = null, string? TokenVoiceLanguage = null,
        bool? ShowPosPhotos = null, int? ReadyTokenMinutes = null, string? TouchSize = null, int? LateAfterMinutes = null,
        bool? DeliveryEnabled = null, decimal? PackingCharge = null, decimal? DeliveryCharge = null, decimal? OpenItemMaxPrice = null,
        string? AskGuests = null)
    {
        private JsonElement? _quickAmountsKg;
        private JsonElement? _quickAmountsLitre;

        [JsonIgnore]
        public bool HasQuickAmountsKg { get; private set; }
        [JsonIgnore]
        public bool HasQuickAmountsLitre { get; private set; }

        public JsonElement? QuickAmountsKg
        {
            get => _quickAmountsKg;
            init { _quickAmountsKg = value; HasQuickAmountsKg = true; }
        }

        public JsonElement? QuickAmountsLitre
        {
            get => _quickAmountsLitre;
            init { _quickAmountsLitre = value; HasQuickAmountsLitre = true; }
        }
    }
    public record PresetRequest(string? Preset);

    // Validation and mapping for the store profile and outlet settings. Endpoints only load, call these, and save.
    public static class StoreRules
    {
        // GSTIN: 2-digit state code, 10-character PAN, entity number, 'Z', check character (e.g. 24AAACC1206D1ZM for Gujarat).
        private static readonly Regex GstinPattern = new(@"^[0-3][0-9][A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$");
        private static readonly Regex FssaiPattern = new(@"^[0-9]{14}$");
        private static readonly Regex PhonePattern = new(@"^\+?[0-9 ]{6,20}$");

        private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

        // BILL1b1: the bill header prints under the address: at most 2 lines of 48 characters (blank lines and outer spaces dropped).
        private const int HeaderLineCount = 2;
        private const int HeaderLineLength = 48;
        private const string HeaderMessage = "The bill header can have at most 2 lines of 48 characters.";

        private static string[] HeaderLines(string value) =>
            value.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n').Select(l => l.Trim()).Where(l => l.Length > 0).ToArray();

        private static string? CleanHeader(string value)
        {
            var lines = HeaderLines(value);
            return lines.Length == 0 ? null : string.Join("\n", lines);
        }

        public static Dictionary<string, string[]> Validate(StoreProfileRequest req)
        {
            var errors = new Dictionary<string, string[]>();
            var restaurant = Clean(req.RestaurantName);
            var outlet = Clean(req.OutletName);
            if (restaurant == null || restaurant.Length > 200) errors["restaurantname"] = new[] { "Enter the business name (up to 200 characters)." };
            if (outlet == null || outlet.Length > 200) errors["outletname"] = new[] { "Enter the outlet name (up to 200 characters)." };
            if (Clean(req.Address) is { Length: > 300 }) errors["address"] = new[] { "The address can be at most 300 characters." };
            var phone = Clean(req.Phone);
            if (phone != null && !PhonePattern.IsMatch(phone)) errors["phone"] = new[] { "Enter a valid phone number." };
            var gstin = Clean(req.Gstin)?.ToUpperInvariant();
            if (gstin != null && !GstinPattern.IsMatch(gstin)) errors["gstin"] = new[] { "Enter a valid 15-character GSTIN, e.g. 24AAACC1206D1ZM." };
            var fssai = Clean(req.Fssai);
            if (fssai != null && !FssaiPattern.IsMatch(fssai)) errors["fssai"] = new[] { "The FSSAI licence number has 14 digits." };
            if (Clean(req.ReceiptFooter) is { Length: > 300 }) errors["receiptfooter"] = new[] { "The bill footer can be at most 300 characters." };
            if (req.ReceiptHeader != null)
            {
                var headerLines = HeaderLines(req.ReceiptHeader);
                if (headerLines.Length > HeaderLineCount || headerLines.Any(l => l.Length > HeaderLineLength))
                    errors["receiptheader"] = new[] { HeaderMessage };
            }
            return errors;
        }

        public static void Apply(Tenant tenant, Outlet outlet, StoreProfileRequest req)
        {
            tenant.Name = Clean(req.RestaurantName)!;
            outlet.Name = Clean(req.OutletName)!;
            outlet.Address = Clean(req.Address);
            outlet.Phone = Clean(req.Phone);
            outlet.Gstin = Clean(req.Gstin)?.ToUpperInvariant();
            outlet.Fssai = Clean(req.Fssai);
            outlet.ReceiptFooter = Clean(req.ReceiptFooter);
            if (req.ReceiptHeader != null) outlet.ReceiptHeader = CleanHeader(req.ReceiptHeader);
        }

        public static StoreProfileDto ToProfile(Tenant tenant, Outlet outlet, bool hasLogo) =>
            new(tenant.Name, outlet.Name, outlet.Address, outlet.Phone, outlet.Gstin, outlet.Fssai, outlet.ReceiptFooter, hasLogo, outlet.ReceiptHeader);

        public static StoreSummaryDto ToSummary(Tenant tenant, Outlet outlet, bool hasLogo) => new(tenant.Name, outlet.Name, hasLogo);

        public static Dictionary<string, string[]> Validate(OutletSettingsDto dto)
        {
            var errors = new Dictionary<string, string[]>();
            if (!BusinessClock.IsKnownZone(dto.TimeZone)) errors["timezone"] = new[] { "Unknown time zone. Use for example Asia/Kolkata." };
            if (dto.BusinessDayStartHour is < 0 or > 23) errors["businessdaystarthour"] = new[] { "The business day starts at an hour from 0 to 23." };
            if (!dto.DineInEnabled && !dto.TakeawayEnabled) errors["ordertypes"] = new[] { "Turn on at least one order type." };
            else if ((dto.DefaultOrderType == OrderType.DineIn && !dto.DineInEnabled) || (dto.DefaultOrderType == OrderType.Takeaway && !dto.TakeawayEnabled)
                || (dto.DefaultOrderType == OrderType.Delivery && dto.DeliveryEnabled != true))
                errors["defaultordertype"] = new[] { "The default order type must be turned on." };
            if (dto.MaxItemQuantity is < 1 or > 999) errors["maxitemquantity"] = new[] { "The quantity limit must be from 1 to 999." };
            if (dto.PackingCharge is < 0m or > OutletSettings.MaxPackingCharge) errors["packingcharge"] = new[] { POSSystem.Billing.BillService.PackingRangeMessage };
            if (dto.DeliveryCharge is < 0m or > OutletSettings.MaxDeliveryCharge) errors["deliverycharge"] = new[] { POSSystem.Billing.BillService.DeliveryRangeMessage };
            if (dto.OpenItemMaxPrice is < 1m or > OpenItems.HighestMaxPrice) errors["openitemmaxprice"] = new[] { "The open item limit must be from 1 to 100000." };
            if (dto.FirstToken is < 1 or > 9999) errors["firsttoken"] = new[] { "The first token must be from 1 to 9999." };
            if (dto.AskGuests != null && !POSSystem.Orders.GuestRules.IsKnown(dto.AskGuests))
                errors["askguests"] = new[] { POSSystem.Orders.GuestRules.BadSetting };
            if (dto.MenuTextSize != null && dto.MenuTextSize is not ("small" or "normal" or "large"))
                errors["menutextsize"] = new[] { "Choose small, normal or large." };
            if (dto.TokenSound != null && dto.TokenSound is not ("off" or "chime" or "voice"))
                errors["tokensound"] = new[] { "Choose off, chime or voice." };
            if (dto.TokenVoiceLanguage != null && dto.TokenVoiceLanguage is not ("en" or "hi" or "gu"))
                errors["tokenvoicelanguage"] = new[] { "Choose en, hi or gu." };
            if (dto.ReadyTokenMinutes is < 1 or > 240)
                errors["readytokenminutes"] = new[] { "Show ready tokens for 1 to 240 minutes." };
            if (dto.LateAfterMinutes is < 1 or > 120)
                errors["lateafterminutes"] = new[] { "Late after 1 to 120 minutes." };
            if (dto.TouchSize != null && dto.TouchSize is not ("normal" or "large"))
                errors["touchsize"] = new[] { "Choose normal or large." };
            if (dto.HasQuickAmountsKg)
            {
                var (_, err) = ParseQuickAmounts(dto.QuickAmountsKg);
                if (err != null) errors["quickamountskg"] = new[] { err };
            }
            if (dto.HasQuickAmountsLitre)
            {
                var (_, err) = ParseQuickAmounts(dto.QuickAmountsLitre);
                if (err != null) errors["quickamountslitre"] = new[] { err };
            }
            return errors;
        }

        private static (int[]? Values, string? Error) ParseQuickAmounts(JsonElement? raw)
        {
            if (!raw.HasValue || raw.Value.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null)
                return (null, null);

            if (raw.Value.ValueKind == JsonValueKind.String)
            {
                if (string.IsNullOrWhiteSpace(raw.Value.GetString())) return (null, null);
                return (null, "Enter whole numbers between 1 and 100000 (for example: 250, 500, 1000).");
            }

            if (raw.Value.ValueKind != JsonValueKind.Array)
                return (null, "Enter whole numbers between 1 and 100000 (for example: 250, 500, 1000).");

            var list = new List<int>();
            foreach (var item in raw.Value.EnumerateArray())
            {
                if (item.ValueKind != JsonValueKind.Number || !item.TryGetInt64(out var n))
                    return (null, "Enter whole numbers between 1 and 100000 (no decimals or text).");
                if (n < 1 || n > 100000)
                    return (null, "Each amount must be a whole number from 1 to 100000.");
                list.Add((int)n);
            }

            if (list.Count > 8)
                return (null, "At most 8 quick amounts are allowed.");
            if (list.Distinct().Count() != list.Count)
                return (null, "Quick amounts must not contain duplicates.");

            return list.Count == 0 ? (null, null) : (list.OrderBy(x => x).ToArray(), null);
        }

        private static JsonElement? ToQuickElement(int[]? values) =>
            values is { Length: > 0 } ? JsonSerializer.SerializeToElement(values.OrderBy(x => x).ToArray()) : null;

        public static OutletSettingsDto ToSettings(Outlet outlet, string? outletType = null)
        {
            var s = outlet.GetSettings();
            return new OutletSettingsDto(outlet.TimeZone, outlet.BusinessDayStartHour, s.DineInEnabled, s.TakeawayEnabled, s.DefaultOrderType,
                s.TakeawayNeedsName, s.MaxItemQuantity, s.FirstToken, s.KitchenScreenEnabled, s.MenuTextSize, s.SimpleCounter, s.AllowSupportAccess,
                s.PayFirstFor(outletType),
                string.IsNullOrEmpty(s.TokenSound) ? "voice" : s.TokenSound,
                string.IsNullOrEmpty(s.TokenVoiceLanguage) ? "en" : s.TokenVoiceLanguage,
                s.ShowPosPhotos,
                s.ReadyTokenMinutes is >= 1 and <= 240 ? s.ReadyTokenMinutes : 15,
                s.TouchSize == "large" ? "large" : "normal",
                s.LateAfterMinutes is >= 1 and <= 120 ? s.LateAfterMinutes : 15,
                s.DeliveryEnabled, s.PackingCharge, s.DeliveryCharge, s.OpenItemMaxPrice,
                POSSystem.Orders.GuestRules.Mode(s))
            {
                QuickAmountsKg = ToQuickElement(s.QuickAmountsKg),
                QuickAmountsLitre = ToQuickElement(s.QuickAmountsLitre)
            };
        }

        public static void Apply(Outlet outlet, OutletSettingsDto dto)
        {
            var s = outlet.GetSettings();
            s.DineInEnabled = dto.DineInEnabled;
            s.TakeawayEnabled = dto.TakeawayEnabled;
            s.DefaultOrderType = dto.DefaultOrderType;
            s.TakeawayNeedsName = dto.TakeawayNeedsName;
            s.MaxItemQuantity = dto.MaxItemQuantity;
            s.FirstToken = dto.FirstToken;
            s.KitchenScreenEnabled = dto.KitchenScreenEnabled;
            // Left out by older screens: keep what is saved.
            if (dto.MenuTextSize != null) s.MenuTextSize = dto.MenuTextSize;
            if (dto.SimpleCounter is bool simpleCounter) s.SimpleCounter = simpleCounter;
            if (dto.AllowSupportAccess is bool allowSupport) s.AllowSupportAccess = allowSupport;
            if (dto.PayFirst is bool payFirst) s.PayFirst = payFirst;
            if (dto.TokenSound != null) s.TokenSound = dto.TokenSound;
            if (dto.TokenVoiceLanguage != null) s.TokenVoiceLanguage = dto.TokenVoiceLanguage;
            if (dto.ShowPosPhotos is bool showPosPhotos) s.ShowPosPhotos = showPosPhotos;
            if (dto.ReadyTokenMinutes is int readyMinutes) s.ReadyTokenMinutes = readyMinutes;
            if (dto.TouchSize != null) s.TouchSize = dto.TouchSize;
            if (dto.LateAfterMinutes is int lateMinutes) s.LateAfterMinutes = lateMinutes;
            if (dto.DeliveryEnabled is bool delivery) s.DeliveryEnabled = delivery;
            if (dto.PackingCharge is decimal packing) s.PackingCharge = POSSystem.Billing.BillCalculator.Paise(packing);
            if (dto.DeliveryCharge is decimal deliveryCharge) s.DeliveryCharge = POSSystem.Billing.BillCalculator.Paise(deliveryCharge);
            if (dto.OpenItemMaxPrice is decimal openMax) s.OpenItemMaxPrice = POSSystem.Billing.BillCalculator.Paise(openMax);
            if (dto.AskGuests != null) s.AskGuests = dto.AskGuests;
            if (dto.HasQuickAmountsKg)
                s.QuickAmountsKg = ParseQuickAmounts(dto.QuickAmountsKg).Values;
            if (dto.HasQuickAmountsLitre)
                s.QuickAmountsLitre = ParseQuickAmounts(dto.QuickAmountsLitre).Values;
            outlet.Settings = s.ToJson();
            outlet.TimeZone = dto.TimeZone.Trim();
            outlet.BusinessDayStartHour = dto.BusinessDayStartHour;
        }
    }
}
