using System;
using System.Collections.Generic;
using System.Linq;
using POSSystem.Models;

namespace POSSystem.Platform
{
    public sealed record OutletType(string Key, string Name, string Description, IReadOnlyList<string> Capabilities);

    public static class OutletTypes
    {
        public const string Restaurant = "restaurant";
        public const string Cafe = "cafe";
        public const string TakeawayCounter = "takeaway-counter";
        public const string CloudKitchen = "cloud-kitchen";
        public const string Bakery = "bakery";
        public const string Dairy = "dairy";
        public const string SweetShop = "sweet-shop";
        public const string IceCreamParlour = "ice-cream-parlour";
        public const string JuiceBar = "juice-bar";
        public const string TeaStall = "tea-stall";
        public const string PanShop = "pan-shop";
        public const string FoodTruck = "food-truck";
        public const string FruitVegShop = "fruit-veg-shop";
        // RTL06 (Mahesh, 15 Dec 2026): kirana, grocery store or supermarket; bills in the Retail module.
        public const string Grocery = "grocery";

        // C9: a business whose features differ from its type's list. Not in All, so it cannot be chosen.
        public const string Custom = "custom";

        public static IReadOnlyList<OutletType> All { get; } = new List<OutletType>
        {
            new OutletType(Restaurant, "Restaurant", "Dine-in restaurant with tables, kitchen screen and takeaway.", new[] { Capabilities.Tables, Capabilities.KitchenScreen, Capabilities.Tokens, Capabilities.Reservations, Capabilities.QrOrdering, Capabilities.Feedback, Capabilities.Loyalty, Capabilities.Stock, Capabilities.Recipes, Capabilities.Combos, Capabilities.Shifts, Capabilities.CreditNotes, Capabilities.Tips, Capabilities.Expenses }),
            new OutletType(Cafe, "Cafe", "Cafe with a few tables; most orders are takeaway.", new[] { Capabilities.Tables, Capabilities.KitchenScreen, Capabilities.Tokens, Capabilities.QrOrdering, Capabilities.Feedback, Capabilities.Loyalty, Capabilities.Stock, Capabilities.Recipes, Capabilities.Combos, Capabilities.Shifts, Capabilities.CreditNotes, Capabilities.Tips, Capabilities.Expenses }),
            new OutletType(TakeawayCounter, "Takeaway counter", "Counter that only sells takeaway with token numbers.", new[] { Capabilities.KitchenScreen, Capabilities.Tokens, Capabilities.Feedback, Capabilities.Loyalty, Capabilities.Stock, Capabilities.Recipes, Capabilities.Combos, Capabilities.Shifts, Capabilities.CreditNotes, Capabilities.Expenses }),
            new OutletType(CloudKitchen, "Cloud kitchen", "Kitchen that only cooks delivery and takeaway orders.", new[] { Capabilities.KitchenScreen, Capabilities.Tokens, Capabilities.Stock, Capabilities.Recipes, Capabilities.Combos, Capabilities.Shifts, Capabilities.CreditNotes, Capabilities.Expenses }),
            new OutletType(Bakery, "Bakery", "Bakery or sweet shop with quick counter bills.", new[] { Capabilities.Feedback, Capabilities.Loyalty, Capabilities.Stock, Capabilities.Recipes, Capabilities.Combos, Capabilities.SellByWeight, Capabilities.SimpleCounter, Capabilities.Shifts, Capabilities.CreditNotes, Capabilities.Expenses }),
            new OutletType(Dairy, "Dairy", "Dairy shop selling milk, curd and paneer by kg or litre.", new[] { Capabilities.Loyalty, Capabilities.Stock, Capabilities.SellByWeight, Capabilities.SimpleCounter, Capabilities.Shifts, Capabilities.CreditNotes, Capabilities.Expenses }),
            new OutletType(SweetShop, "Sweet and farsan shop", "Mithai and farsan sold by kg with quick counter bills.", new[] { Capabilities.Feedback, Capabilities.Loyalty, Capabilities.Stock, Capabilities.Combos, Capabilities.SellByWeight, Capabilities.SimpleCounter, Capabilities.Shifts, Capabilities.CreditNotes, Capabilities.Expenses }),
            new OutletType(IceCreamParlour, "Ice-cream parlour", "Cups, cones and sundaes at the counter; sizes and toppings as extras.", new[] { Capabilities.Feedback, Capabilities.Loyalty, Capabilities.Stock, Capabilities.Combos, Capabilities.SimpleCounter, Capabilities.Shifts, Capabilities.CreditNotes, Capabilities.Expenses }),
            new OutletType(JuiceBar, "Juice bar", "Fresh juices and shakes made to order with token numbers.", new[] { Capabilities.KitchenScreen, Capabilities.Tokens, Capabilities.Feedback, Capabilities.Loyalty, Capabilities.Stock, Capabilities.Recipes, Capabilities.Combos, Capabilities.Shifts, Capabilities.CreditNotes, Capabilities.Expenses }),
            new OutletType(TeaStall, "Tea and coffee stall", "Tea, coffee and snacks with the fastest counter billing.", new[] { Capabilities.Stock, Capabilities.SimpleCounter, Capabilities.Shifts, Capabilities.Expenses }),
            new OutletType(PanShop, "Pan shop", "Pan and mukhwas with quick counter bills.", new[] { Capabilities.Stock, Capabilities.SimpleCounter, Capabilities.Shifts, Capabilities.Expenses }),
            new OutletType(FoodTruck, "Food truck", "Takeaway-only food truck with token numbers; use the Shop PC edition where the internet is weak.", new[] { Capabilities.KitchenScreen, Capabilities.Tokens, Capabilities.Stock, Capabilities.Recipes, Capabilities.Combos, Capabilities.Shifts, Capabilities.CreditNotes, Capabilities.Expenses }),
            new OutletType(FruitVegShop, "Fruit and vegetable shop", "Fruit and vegetables sold by kg with quick counter bills.", new[] { Capabilities.Stock, Capabilities.SellByWeight, Capabilities.SimpleCounter, Capabilities.Shifts, Capabilities.CreditNotes, Capabilities.Expenses }),
            new OutletType(Grocery, "Grocery store or supermarket", "Kirana, grocery store or supermarket with scan-first billing, MRP, GST by HSN, stock and supplier bills.", new[] { Capabilities.SimpleCounter, Capabilities.Shifts, Capabilities.Expenses, Capabilities.Retail }),
        };

        public static IReadOnlyList<string> Keys { get; } = All.Select(t => t.Key).ToList();

        public static OutletType? Find(string? key) => key == null ? null : All.FirstOrDefault(t => string.Equals(t.Key, key, StringComparison.Ordinal));

        public static bool IsKnown(string? key) => Find(key) != null;

        public static OutletSettings ApplyPreset(string? key, OutletSettings settings)
        {
            if (settings == null) throw new ArgumentException("Settings are missing.");
            if (!IsKnown(key)) throw new ArgumentException($"Unknown outlet type: {key}");
            var s = OutletSettings.Parse(settings.ToJson());
            switch (key)
            {
                case Restaurant:
                    Set(s, dineIn: true, defaultType: OrderType.DineIn, takeawayNeedsName: true, simpleCounter: false, payFirst: false);
                    break;
                case Cafe:
                    Set(s, dineIn: true, defaultType: OrderType.Takeaway, takeawayNeedsName: true, simpleCounter: false, payFirst: false);
                    break;
                case TakeawayCounter:
                    Set(s, dineIn: false, defaultType: OrderType.Takeaway, takeawayNeedsName: false, simpleCounter: false, payFirst: true);
                    break;
                case CloudKitchen:
                    Set(s, dineIn: false, defaultType: OrderType.Takeaway, takeawayNeedsName: true, simpleCounter: false, payFirst: true);
                    s.DeliveryEnabled = true;
                    break;
                case Bakery:
                    Set(s, dineIn: true, defaultType: OrderType.Takeaway, takeawayNeedsName: false, simpleCounter: true, payFirst: null);
                    break;
                case SweetShop:
                case IceCreamParlour:
                case TeaStall:
                case PanShop:
                case FruitVegShop:
                case Grocery:
                    Set(s, dineIn: false, defaultType: OrderType.Takeaway, takeawayNeedsName: false, simpleCounter: true, payFirst: null);
                    break;
                case JuiceBar:
                case FoodTruck:
                    Set(s, dineIn: false, defaultType: OrderType.Takeaway, takeawayNeedsName: false, simpleCounter: false, payFirst: true);
                    break;
                case Dairy:
                    Set(s, dineIn: false, defaultType: OrderType.Takeaway, takeawayNeedsName: false, simpleCounter: true, payFirst: null);
                    break;
            }
            return s;
        }

        private static void Set(OutletSettings s, bool dineIn, OrderType defaultType, bool takeawayNeedsName, bool simpleCounter, bool? payFirst = null)
        {
            s.DineInEnabled = dineIn;
            s.TakeawayEnabled = true;
            s.DefaultOrderType = defaultType;
            s.TakeawayNeedsName = takeawayNeedsName;
            // Counter types (bakery, dairy, sweet shop, etc.) have no kitchen screen or tokens by default (FIX10).
            s.KitchenScreenEnabled = !simpleCounter;
            s.SimpleCounter = simpleCounter;
            s.PayFirst = payFirst;
        }
    }
}
