using System;
using System.Collections.Generic;

namespace POSSystem.Models
{
    // G4a: the values of MenuItems.Kind. The database refuses any other value (check constraint CK_MenuItems_Kind).
    public static class ItemKinds
    {
        public const string Menu = "menu";
        public const string Product = "product";
        public const string Service = "service";

        public static readonly IReadOnlyList<string> All = new[] { Menu, Product, Service };

        public static bool IsKnown(string? kind) => kind != null && Array.IndexOf(new[] { Menu, Product, Service }, kind) >= 0;
    }
}
