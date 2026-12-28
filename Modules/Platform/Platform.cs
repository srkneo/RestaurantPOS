using System;
using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace POSSystem.Models
{
    // A restaurant business (one customer of the POS). Data of different tenants never mixes.
    public class Tenant
    {
        public int Id { get; set; }
        public string Name { get; set; } = string.Empty;
        public bool IsActive { get; set; } = true;
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

        // Cloud subscription (v2.0): trial, monthly, quarterly or yearly, paid up to and including PaidUntil (India date).
        // No PaidUntil = no subscription needed (shop PCs with a licence, restaurants added before subscriptions).
        [MaxLength(10)] public string? Plan { get; set; }
        public DateOnly? PaidUntil { get; set; }
        [MaxLength(20)] public string? OwnerPhone { get; set; }

        // SUB1: grace days after PaidUntil before new orders stop (null = platform default), never stop by itself
        // when AutoSuspend is false, and the price tier ("full" or "shop"; null = from the outlet type).
        public int? GraceDays { get; set; }
        public bool AutoSuspend { get; set; } = true;
        [MaxLength(10)] public string? PriceTier { get; set; }

        // OWNPRICE1 (owner, 26 Dec 2026): prices agreed with this one business, lower or higher than the normal ones. Null = the
        // normal price of the tier; 3 months are offered only with a price here. They go before the tier and the launch offer.
        [Precision(12, 2)] public decimal? PriceMonthly { get; set; }
        [Precision(12, 2)] public decimal? PriceQuarterly { get; set; }
        [Precision(12, 2)] public decimal? PriceYearly { get; set; }

        // LCH1a (Mahesh, 15 Dec 2026): the last day of the launch offer price for this business (the first 10 self-signups get it
        // for one year after their free trial). Null = no launch offer.
        public DateOnly? LaunchOfferUntil { get; set; }

        // C3: capability keys this restaurant may use, as a JSON list (see TenantCapabilities). Null = every capability (restaurants added before C3).
        [MaxLength(1000)] public string? Capabilities { get; set; }

        // C9: the outlet type chosen by the platform (OutletTypes key) or "custom" when single features were changed. Null = added before C9.
        [MaxLength(30)] public string? OutletType { get; set; }
    }

    // One location of a restaurant. Orders, menu and tables belong to an outlet.
    public class Outlet
    {
        public int Id { get; set; }
        public int TenantId { get; set; }
        public string Name { get; set; } = string.Empty;
        public string TimeZone { get; set; } = BusinessClock.DefaultTimeZone;
        public int BusinessDayStartHour { get; set; } = BusinessClock.DefaultDayStartHour;
        public string Settings { get; set; } = "{}";
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

        // Store profile, printed on bills (v1.6).
        [MaxLength(300)] public string? Address { get; set; }
        [MaxLength(20)] public string? Phone { get; set; }
        [MaxLength(15)] public string? Gstin { get; set; }
        [MaxLength(14)] public string? Fssai { get; set; }
        [MaxLength(300)] public string? ReceiptFooter { get; set; }
        // BILL1b1: owner text printed under the address (tagline, timings, Instagram): at most 2 lines of 48 characters.
        [MaxLength(100)] public string? ReceiptHeader { get; set; }

        public OutletSettings GetSettings() => OutletSettings.Parse(Settings);
    }

    // Logo of an outlet, kept in the database so it survives server moves and backups.
    public class OutletLogo
    {
        public int OutletId { get; set; }
        public int TenantId { get; set; }
        [MaxLength(50)] public string ContentType { get; set; } = string.Empty;
        public byte[] Bytes { get; set; } = Array.Empty<byte>();
        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    }

    // Who changed what and when. Written automatically by AppDbContext for menu, tables, store, staff and cancellations.
    public class AuditLog : TenantEntity
    {
        public long Id { get; set; }
        [MaxLength(20)] public string Action { get; set; } = string.Empty;
        [MaxLength(50)] public string EntityType { get; set; } = string.Empty;
        [MaxLength(50)] public string? EntityId { get; set; }
        public string? Details { get; set; }
    }

    // Per-outlet options stored as JSON. New options get a default here, so old rows keep working.
    public class OutletSettings
    {
        private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

        public int MaxItemQuantity { get; set; } = 99;

        // MENU2a: the menu QR guests see (empty = every category). Set from the Menus section, not the settings page.
        public int? DefaultMenuId { get; set; }

        // Size of dish names on the POS: small (long names fit), normal or large (easy to read from a distance).
        public string MenuTextSize { get; set; } = "normal";

        // Up to this many rupees still due after a payment can be waived as small change (0 = never).
        public decimal SmallChangeLimit { get; set; } = 5m;

        // Loyalty points (v2.2), off until the owner turns it on: a guest earns 1 point for every this many rupees of a paid bill,
        // and a point is worth this many rupees when spent.
        public bool LoyaltyEnabled { get; set; }
        // DUE1a: pay later (due) for regular guests; off until the owner turns it on. The most one guest can owe before a manager PIN is needed.
        public bool DueEnabled { get; set; }
        public decimal MaxDuePerGuest { get; set; } = 5000m;
        // ADV1a: advance orders (booked for a later time); off until the owner turns them on. They reach the kitchen
        // this many minutes before they are due (15 to 1440).
        public bool AdvanceOrdersEnabled { get; set; }
        public int AdvanceLeadMinutes { get; set; } = 60;
        public decimal LoyaltyRupeesPerPoint { get; set; } = 100m;
        public decimal LoyaltyPointValue { get; set; } = 1m;

        // First token of each business day.
        public int FirstToken { get; set; } = 1;

        // Takeaway orders must carry the customer's name.
        public bool TakeawayNeedsName { get; set; } = true;

        // GUEST1a: does the POS ask how many guests sit at a dine-in order: off (default), optional or required.
        public string AskGuests { get; set; } = "off";

        public bool DineInEnabled { get; set; } = true;
        public bool TakeawayEnabled { get; set; } = true;
        // DLV1a: the owner turns delivery orders on in Settings; off for every outlet type until then.
        public bool DeliveryEnabled { get; set; }
        // CHG1a: rupees per order, 0 = off. Packing on takeaway and delivery; delivery charge on delivery only. Never on dine-in.
        public const decimal MaxPackingCharge = 500m;
        public const decimal MaxDeliveryCharge = 1000m;
        public decimal PackingCharge { get; set; }
        public decimal DeliveryCharge { get; set; }
        // OPEN1a: highest price of one open item, in rupees (1 to 100000).
        public decimal OpenItemMaxPrice { get; set; } = 2000m;
        public OrderType DefaultOrderType { get; set; } = OrderType.DineIn;
        public bool KitchenScreenEnabled { get; set; } = true;
        // Simple counter (bakery, sweet shop): dine-in needs no table, takeaway needs no name, and the bill opens as soon as the order is placed.
        public bool SimpleCounter { get; set; }
        // Token counter pay first: open the bill right after Place order; null follows the outlet type.
        public bool? PayFirst { get; set; }

        public bool PayFirstFor(string? outletType) => PayFirst ?? outletType switch
        {
            "takeaway-counter" or "juice-bar" or "food-truck" or "cloud-kitchen" => true,
            _ => false
        };

        // The platform owner may open this restaurant as Support to help (payments, refunds and passwords stay blocked).
        public bool AllowSupportAccess { get; set; } = true;

        // QR table ordering: guests order from the table's QR code (off until the owner turns it on).
        public bool QrOrderingEnabled { get; set; }

        // Most discount (percent of the bill) a cashier gives without a manager PIN; null = no limit.
        public decimal? CashierMaxDiscountPercent { get; set; }

        // Billing (v1.6). No GST until the owner sets the registration in billing settings.
        public TaxMode TaxMode { get; set; } = TaxMode.None;
        public bool PricesIncludeTax { get; set; }
        // GST1a3a: specified premises (hotel with a room tariff above Rs 7,500 a day): GST bills carry the 18% note. Regular mode only.
        public bool SpecifiedPremises { get; set; }
        public string BillPrefix { get; set; } = "INV";

        // UPI ID (like name@okaxis) and payee name for the QR code on bills.
        public string? UpiId { get; set; }
        public string? UpiName { get; set; }

        // Google review page; when set, bills print a "Rate us on Google" QR code.
        public string? GoogleReviewUrl { get; set; }

        // Bills print a QR code where the guest rates the visit (1-5 stars and a comment).
        public bool FeedbackOnBill { get; set; }

        // A cashier needs a manager PIN to print a bill a second time (owner can turn it off).
        public bool ReprintNeedsPin { get; set; } = true;

        // Receipt printer: 58 or 80 mm paper; bills and KOTs in English (en), Gujarati (gu) or Hindi (hi).
        public int PaperWidth { get; set; } = 80;
        public string PrintLanguage { get; set; } = "en";
        // BILL1b1: the outlet logo prints at the top of bills; a QR of the WhatsApp bill link prints on bills (both off by default).
        public bool LogoOnBill { get; set; }
        public bool BillQrOnBill { get; set; }
        // PRN7b: direct prints (Bluetooth, USB/serial, this app's printer, shop PC) carry the logo and pictures only when this
        // is on (off by default: plain English text, QR codes drawn by the printer). The browser print window is not affected.
        public bool PicturesOnBill { get; set; }
        // Token screen announcement: off, chime or voice; voice language en, hi or gu.
        public string TokenSound { get; set; } = "voice";
        public string TokenVoiceLanguage { get; set; } = "en";
        // KDSR2: minutes a ready token stays on the token and kitchen screens (owner setting, 1-240).
        public int ReadyTokenMinutes { get; set; } = 15;
        // KDS4: a kitchen ticket turns orange after these minutes and red after twice that (owner setting, 1-120).
        public int LateAfterMinutes { get; set; } = 15;
        // TOUCH1: "large" gives bigger tiles, tickets and buttons on the POS and kitchen screens (owner setting).
        public string TouchSize { get; set; } = "normal";
        // Owner quick buttons in the POS weight/volume dialog (grams for kg, ml for litre); empty/null uses 250, 500, 1000.
        public int[]? QuickAmountsKg { get; set; }
        public int[]? QuickAmountsLitre { get; set; }
        public bool ShowPosPhotos { get; set; } = true;
        // PRN4 shop PC edition: printer the server prints to for every phone: none, network (address) or usb (device).
        public string ShopPrinterTarget { get; set; } = "none";
        public string? ShopPrinterAddress { get; set; }
        public string? ShopPrinterDevice { get; set; }

        public static readonly string[] Presets = { "dine-in", "cafe", "takeaway-counter", "bakery", "dairy" };

        // Ready-made setups for common outlet types; quantity limit and first token are kept.
        public OutletSettings WithPreset(string preset)
        {
            var s = Parse(ToJson());
            switch (preset)
            {
                case "dine-in":
                    s.DineInEnabled = true; s.TakeawayEnabled = true; s.DefaultOrderType = OrderType.DineIn; s.TakeawayNeedsName = true; s.KitchenScreenEnabled = true; s.SimpleCounter = false; s.PayFirst = false;
                    break;
                case "cafe":
                    s.DineInEnabled = true; s.TakeawayEnabled = true; s.DefaultOrderType = OrderType.Takeaway; s.TakeawayNeedsName = true; s.KitchenScreenEnabled = true; s.SimpleCounter = false; s.PayFirst = false;
                    break;
                case "takeaway-counter":
                    s.DineInEnabled = false; s.TakeawayEnabled = true; s.DefaultOrderType = OrderType.Takeaway; s.TakeawayNeedsName = false; s.KitchenScreenEnabled = true; s.SimpleCounter = false; s.PayFirst = true;
                    break;
                case "bakery":
                    s.DineInEnabled = true; s.TakeawayEnabled = true; s.DefaultOrderType = OrderType.Takeaway; s.TakeawayNeedsName = false; s.KitchenScreenEnabled = false; s.SimpleCounter = true; s.PayFirst = null;
                    break;
                case "dairy":
                    s.DineInEnabled = false; s.TakeawayEnabled = true; s.DefaultOrderType = OrderType.Takeaway; s.TakeawayNeedsName = false; s.KitchenScreenEnabled = false; s.SimpleCounter = true; s.PayFirst = null;
                    break;
                default:
                    throw new ArgumentException($"Unknown preset '{preset}'. Use one of: {string.Join(", ", Presets)}.");
            }
            return s;
        }

        public static OutletSettings Parse(string? json)
        {
            try
            {
                return JsonSerializer.Deserialize<OutletSettings>(string.IsNullOrWhiteSpace(json) ? "{}" : json, Json) ?? new OutletSettings();
            }
            catch (JsonException)
            {
                return new OutletSettings();
            }
        }

        public string ToJson() => JsonSerializer.Serialize(this, Json);
    }

    // The business day starts at a set local hour (default 4 am), so late-night orders count for the same day.
    public static class BusinessClock
    {
        public const string DefaultTimeZone = "Asia/Kolkata";
        public const int DefaultDayStartHour = 4;

        public static bool IsKnownZone(string? id)
        {
            if (string.IsNullOrWhiteSpace(id)) return false;
            try
            {
                TimeZoneInfo.FindSystemTimeZoneById(id);
                return true;
            }
            catch (Exception ex) when (ex is TimeZoneNotFoundException || ex is InvalidTimeZoneException)
            {
                return id == DefaultTimeZone;
            }
        }

        public static TimeZoneInfo FindZone(string? id)
        {
            var zoneId = string.IsNullOrWhiteSpace(id) ? DefaultTimeZone : id;
            try
            {
                return TimeZoneInfo.FindSystemTimeZoneById(zoneId);
            }
            catch (Exception ex) when (ex is TimeZoneNotFoundException || ex is InvalidTimeZoneException)
            {
                // Containers without time zone data: India has no daylight saving, so a fixed +05:30 is exact.
                return TimeZoneInfo.CreateCustomTimeZone("IST", TimeSpan.FromMinutes(330), "India Standard Time", "India Standard Time");
            }
        }

        public static DateOnly BusinessDate(DateTime utcNow, string? timeZoneId, int dayStartHour)
        {
            var local = TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(utcNow, DateTimeKind.Utc), FindZone(timeZoneId));
            return DateOnly.FromDateTime(local.AddHours(-Math.Clamp(dayStartHour, 0, 23)));
        }
    }
}
