using System;
using POSSystem.Models;

namespace POSSystem.Orders
{
    // GUEST1a (billing gaps, spec 25): how many guests sit at a dine-in order (1 to 99). The owner chooses in Settings
    // whether the POS asks: off (default), optional or required. QR orders from the guest's phone and simple counters
    // (no table step) are never refused for it.
    public static class GuestRules
    {
        public const int Most = 99;
        public const string Off = "off";
        public const string Optional = "optional";
        public const string Required = "required";
        public const string OnlyDineIn = "The number of guests is only for dine-in orders.";
        public const string OutOfRange = "The number of guests must be from 1 to 99.";
        public const string Needed = "Enter the number of guests for a dine-in order.";
        public const string BadSetting = "Asking for guests must be off, optional or required.";

        public static bool IsKnown(string? mode) => mode is Off or Optional or Required;

        public static string Mode(OutletSettings settings) => IsKnown(settings?.AskGuests) ? settings!.AskGuests : Off;

        // Returns what to save on the order, or throws ArgumentException (400) with a message for the screen.
        public static int? Check(OrderType type, int? guests, OutletSettings settings, bool fromQr)
        {
            if (type != OrderType.DineIn)
            {
                if (guests != null) throw new ArgumentException(OnlyDineIn);
                return null;
            }
            if (guests is int count && (count < 1 || count > Most)) throw new ArgumentException(OutOfRange);
            if (guests == null && !fromQr && settings?.SimpleCounter != true && Mode(settings) == Required) throw new ArgumentException(Needed);
            return guests;
        }
    }
}
