using System;
using System.Linq;

namespace POSSystem.Models
{
    // DLV1a (Mahesh, 13 Dec 2026): a delivery order carries the customer's name, a 10-digit mobile and an address, and no table.
    public static class DeliveryRules
    {
        public const int AddressMin = 5;
        public const int AddressMax = 300;
        public const string TurnedOff = "Delivery orders are turned off for this outlet.";
        public const string NoTable = "A delivery order has no table. Choose Dine-in for a table.";
        public const string NeedsName = "Enter the customer's name for a delivery order.";
        public const string NeedsMobile = "Enter the customer's 10-digit mobile number for a delivery order.";
        public const string NeedsAddress = "Enter the delivery address (5 to 300 characters).";

        // A mobile in India: 10 digits starting 6 to 9, after dropping spaces, dashes, +91, 91 or a leading 0.
        public static string? Mobile(string? phone)
        {
            if (string.IsNullOrWhiteSpace(phone)) return null;
            var digits = new string(phone.Where(c => c is >= '0' and <= '9').ToArray());
            if (digits.Length == 12 && digits.StartsWith("91", StringComparison.Ordinal)) digits = digits[2..];
            else if (digits.Length == 11 && digits[0] == '0') digits = digits[1..];
            return digits.Length == 10 && digits[0] is >= '6' and <= '9' ? digits : null;
        }

        // The address on one line with single spaces; null when it is too short or too long.
        public static string? Address(string? address)
        {
            if (string.IsNullOrWhiteSpace(address)) return null;
            var text = string.Join(' ', address.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
            return text.Length is >= AddressMin and <= AddressMax ? text : null;
        }
    }
}
