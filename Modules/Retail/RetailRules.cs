using System;
using System.Collections.Generic;
using System.Linq;

namespace POSSystem.Retail
{
    // RTL01: the checks for a grocery product. Messages are shown to the owner as they are.
    public static class RetailRules
    {
        public const string Piece = "piece";
        public static readonly string[] Units = { Piece, "kg", "litre", "pack" };
        // GST rates in use in India (percent).
        public static readonly decimal[] GstRates = { 0m, 0.25m, 1.5m, 3m, 5m, 12m, 18m, 28m, 40m };
        public const int MaxBarcodes = 10;

        public static bool IsLoose(string unit) => unit == "kg" || unit == "litre";

        public static string NormalizeCode(string? code) => (code ?? string.Empty).Trim().ToUpperInvariant();

        // EAN-13: 13 digits, the last one a check digit.
        public static bool ValidEan13(string code)
        {
            if (code.Length != 13 || !code.All(char.IsAsciiDigit)) return false;
            var sum = 0;
            for (var i = 0; i < 12; i++) sum += (code[i] - '0') * (i % 2 == 0 ? 1 : 3);
            return (10 - sum % 10) % 10 == code[12] - '0';
        }

        public static string? CheckCode(string code)
        {
            if (code.Length < 3 || code.Length > 32 || !code.All(c => char.IsAsciiLetterOrDigit(c) || c == '-'))
                return $"Barcode {code} must be 3 to 32 letters, digits or dashes.";
            if (code.Length == 13 && code.All(char.IsAsciiDigit) && !ValidEan13(code))
                return $"Barcode {code} is not a valid EAN-13 code. Check the last digit.";
            return null;
        }

        public static string? Check(string name, string? localName, string? shortCode, string? hsn, decimal gstRate,
            decimal mrp, decimal sellingPrice, decimal? costPrice, string unit, IReadOnlyList<string> codes)
        {
            if (string.IsNullOrWhiteSpace(name)) return "Enter the product name.";
            if (name.Length > 200) return "The product name can be at most 200 characters.";
            if (localName != null && localName.Length > 200) return "The local name can be at most 200 characters.";
            if (shortCode != null && (shortCode.Length > 20 || !shortCode.All(c => char.IsAsciiLetterOrDigit(c) || c == '-')))
                return "The short code can be at most 20 letters, digits or dashes.";
            if (hsn != null && (!(hsn.Length is 4 or 6 or 8) || !hsn.All(char.IsAsciiDigit)))
                return "The HSN code must be 4, 6 or 8 digits.";
            if (!GstRates.Contains(gstRate)) return "Choose a GST rate: 0, 0.25, 1.5, 3, 5, 12, 18, 28 or 40%.";
            if (mrp <= 0) return "Enter the MRP (more than 0).";
            // GAP03a: its own message above the limit (it said "more than 0" before).
            if (mrp > 1_000_000m) return "The MRP can be at most ₹10,00,000.";
            if (sellingPrice <= 0) return "Enter the selling price (more than 0).";
            if (sellingPrice > mrp) return "The selling price cannot be more than the MRP.";
            if (costPrice is < 0) return "The cost price cannot be below 0.";
            if (!Units.Contains(unit)) return "Choose a unit: piece, kg, litre or pack.";
            if (codes.Count > MaxBarcodes) return $"A product can have at most {MaxBarcodes} barcodes.";
            foreach (var code in codes)
            {
                var problem = CheckCode(code);
                if (problem != null) return problem;
            }
            if (codes.Distinct(StringComparer.Ordinal).Count() != codes.Count) return "The same barcode is in the list twice.";
            return null;
        }
    }
}
