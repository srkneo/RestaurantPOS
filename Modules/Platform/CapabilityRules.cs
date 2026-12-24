using System;
using System.Collections.Generic;
using System.Linq;

namespace POSSystem.Platform
{
    // FEAT1 (24 Dec 2026): some features cannot go together. A shop bills in one way: orders with a kitchen, a quick counter or grocery billing.
    // Every other feature belongs to one side or fits every shop. A new capability that is in no list here fits every shop.
    public static class CapabilityRules
    {
        public const string Orders = "orders";     // only with orders and a kitchen
        public const string Counter = "counter";   // the quick counter itself
        public const string Food = "food";         // for shops that sell from a menu
        public const string Grocery = "grocery";   // grocery billing and what needs it
        public const string Any = "any";

        private static readonly Dictionary<string, string> Groups = new(StringComparer.Ordinal)
        {
            [Capabilities.Tables] = Orders, [Capabilities.KitchenScreen] = Orders, [Capabilities.Tokens] = Orders,
            [Capabilities.Reservations] = Orders, [Capabilities.QrOrdering] = Orders,
            [Capabilities.SimpleCounter] = Counter,
            [Capabilities.Feedback] = Food, [Capabilities.Loyalty] = Food, [Capabilities.Stock] = Food, [Capabilities.Recipes] = Food,
            [Capabilities.Combos] = Food, [Capabilities.SellByWeight] = Food, [Capabilities.CreditNotes] = Food, [Capabilities.Tips] = Food,
            [Capabilities.Offers] = Food, [Capabilities.Due] = Food, [Capabilities.AdvanceOrders] = Food,
            [Capabilities.Retail] = Grocery,
        };

        // What needs grocery billing is a grocery feature too, without a line above.
        public static string GroupOf(string key) =>
            Groups.TryGetValue(key, out var group) ? group : Capabilities.WithDependencies(new[] { key }).Contains(Capabilities.Retail) ? Grocery : Any;

        public static bool IsGrocery(OutletType type) => type.Capabilities.Contains(Capabilities.Retail);

        // A known type takes only what fits it; null = fine. A custom business keeps its own list: older businesses may have both sides.
        public static string? Problem(string? typeKey, IEnumerable<string> keys)
        {
            if (OutletTypes.Find(typeKey) is not { } type) return null;
            var list = keys.Where(Capabilities.IsKnown).ToList();
            string Name(string key) => Capabilities.Find(key)!.Name;
            var wrong = list.FirstOrDefault(k => IsGrocery(type) ? GroupOf(k) is Orders or Food : GroupOf(k) == Grocery);
            if (wrong != null) return $"{Name(wrong)} does not go with {type.Name}.";
            var orders = list.FirstOrDefault(k => GroupOf(k) == Orders);
            return orders != null && list.Contains(Capabilities.SimpleCounter) ? $"{Name(orders)} does not go with {Name(Capabilities.SimpleCounter)}. Choose one way of billing." : null;
        }
    }
}
