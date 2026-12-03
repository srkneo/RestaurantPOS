using System;
using System.Collections.Generic;
using POSSystem.Platform;

namespace POSSystem.Platform
{
    public sealed record DemoItem(string Category, string Name, decimal Price, bool Veg, string SellUnit = "piece");

    public static class DemoMenus
    {
        private static readonly DemoItem[] _restaurantMenu = new DemoItem[]
        {
            new DemoItem("Thali", "Gujarati Thali", 220, true),
            new DemoItem("Thali", "Kathiyawadi Thali", 260, true),
            new DemoItem("Snacks", "Khaman Dhokla", 60, true),
            new DemoItem("Snacks", "Samosa", 25, true),
            new DemoItem("Snacks", "Pav Bhaji", 120, true),
            new DemoItem("Drinks", "Masala Tea", 20, true),
            new DemoItem("Drinks", "Chaas", 30, true),
            new DemoItem("Drinks", "Sweet Lassi", 50, true),
            new DemoItem("Sweets", "Gulab Jamun", 40, true)
        };

        private static readonly DemoItem[] _cafeMenu = new DemoItem[]
        {
            new DemoItem("Coffee", "Cappuccino", 120, true),
            new DemoItem("Coffee", "Cold Coffee", 140, true),
            new DemoItem("Tea", "Masala Tea", 40, true),
            new DemoItem("Snacks", "Veg Sandwich", 110, true),
            new DemoItem("Snacks", "Cheese Garlic Bread", 130, true),
            new DemoItem("Desserts", "Chocolate Brownie", 90, true)
        };

        private static readonly DemoItem[] _takeawayCounterMenu = new DemoItem[]
        {
            new DemoItem("Snacks", "Vada Pav", 25, true),
            new DemoItem("Snacks", "Samosa", 20, true),
            new DemoItem("Snacks", "Dabeli", 30, true),
            new DemoItem("Meals", "Pav Bhaji", 110, true),
            new DemoItem("Drinks", "Masala Tea", 20, true),
            new DemoItem("Drinks", "Cold Drink", 40, true)
        };

        private static readonly DemoItem[] _cloudKitchenMenu = new DemoItem[]
        {
            new DemoItem("Curries", "Paneer Butter Masala", 240, true),
            new DemoItem("Curries", "Dal Makhani", 200, true),
            new DemoItem("Rice", "Jeera Rice", 140, true),
            new DemoItem("Rice", "Veg Biryani", 220, true),
            new DemoItem("Breads", "Butter Roti", 30, true),
            new DemoItem("Breads", "Garlic Naan", 60, true)
        };

        private static readonly DemoItem[] _bakeryMenu = new DemoItem[]
        {
            new DemoItem("Cakes", "Black Forest Cake", 560, true, "kg"),
            new DemoItem("Cakes", "Chocolate Pastry", 80, true),
            new DemoItem("Breads", "Brown Bread", 45, true),
            new DemoItem("Breads", "Pav 6 pcs", 30, true),
            new DemoItem("Cookies", "Butter Cookies", 420, true, "kg"),
            new DemoItem("Snacks", "Veg Puff", 25, true),
            new DemoItem("Sweets", "Kaju Katli", 960, true, "kg")
        };

        private static readonly DemoItem[] _dairyMenu = new DemoItem[]
        {
            new DemoItem("Milk", "Full Cream Milk", 68, true, "litre"),
            new DemoItem("Milk", "Toned Milk", 56, true, "litre"),
            new DemoItem("Curd and Paneer", "Curd", 80, true, "kg"),
            new DemoItem("Curd and Paneer", "Paneer", 420, true, "kg"),
            new DemoItem("Drinks", "Chaas", 40, true, "litre"),
            new DemoItem("Ghee and Butter", "Ghee", 650, true, "kg")
        };

        private static readonly DemoItem[] _sweetShopMenu = new DemoItem[]
        {
            new DemoItem("Mithai", "Kaju Katli", 960, true, "kg"),
            new DemoItem("Mithai", "Mohanthal", 640, true, "kg"),
            new DemoItem("Mithai", "Motichoor Ladoo", 480, true, "kg"),
            new DemoItem("Farsan", "Khaman", 240, true, "kg"),
            new DemoItem("Farsan", "Fafda", 400, true, "kg"),
            new DemoItem("Farsan", "Sev", 320, true, "kg"),
            new DemoItem("Snacks", "Samosa", 20, true)
        };

        private static readonly DemoItem[] _iceCreamParlourMenu = new DemoItem[]
        {
            new DemoItem("Cups", "Vanilla Cup", 40, true),
            new DemoItem("Cups", "Kesar Pista Cup", 60, true),
            new DemoItem("Cones", "Chocolate Cone", 50, true),
            new DemoItem("Cones", "Butterscotch Cone", 50, true),
            new DemoItem("Sundaes", "Hot Chocolate Fudge", 150, true),
            new DemoItem("Family Packs", "Rajbhog Family Pack", 220, true)
        };

        private static readonly DemoItem[] _juiceBarMenu = new DemoItem[]
        {
            new DemoItem("Juices", "Orange Juice", 80, true),
            new DemoItem("Juices", "Watermelon Juice", 60, true),
            new DemoItem("Juices", "Mosambi Juice", 70, true),
            new DemoItem("Shakes", "Mango Shake", 100, true),
            new DemoItem("Shakes", "Banana Shake", 80, true),
            new DemoItem("Coolers", "Lemon Soda", 40, true)
        };

        private static readonly DemoItem[] _teaStallMenu = new DemoItem[]
        {
            new DemoItem("Tea", "Cutting Chai", 10, true),
            new DemoItem("Tea", "Masala Chai", 15, true),
            new DemoItem("Coffee", "Filter Coffee", 25, true),
            new DemoItem("Coffee", "Cold Coffee", 60, true),
            new DemoItem("Snacks", "Bun Maska", 30, true),
            new DemoItem("Snacks", "Khari Biscuit", 20, true)
        };

        private static readonly DemoItem[] _panShopMenu = new DemoItem[]
        {
            new DemoItem("Pan", "Meetha Pan", 30, true),
            new DemoItem("Pan", "Chocolate Pan", 50, true),
            new DemoItem("Pan", "Fire Pan", 70, true),
            new DemoItem("Mukhwas", "Mukhwas Pack", 40, true),
            new DemoItem("Drinks", "Cold Drink", 40, true),
            new DemoItem("Drinks", "Soda", 20, true)
        };

        private static readonly DemoItem[] _foodTruckMenu = new DemoItem[]
        {
            new DemoItem("Burgers", "Veg Burger", 80, true),
            new DemoItem("Burgers", "Paneer Tikka Burger", 120, true),
            new DemoItem("Wraps", "Veg Frankie", 70, true),
            new DemoItem("Wraps", "Chicken Frankie", 110, false),
            new DemoItem("Sides", "Masala Fries", 90, true),
            new DemoItem("Drinks", "Lemon Iced Tea", 50, true)
        };

        private static readonly DemoItem[] _fruitVegShopMenu = new DemoItem[]
        {
            new DemoItem("Vegetables", "Potato", 30, true, "kg"),
            new DemoItem("Vegetables", "Onion", 40, true, "kg"),
            new DemoItem("Vegetables", "Tomato", 35, true, "kg"),
            new DemoItem("Fruits", "Apple", 180, true, "kg"),
            new DemoItem("Fruits", "Banana Dozen", 60, true),
            new DemoItem("Fruits", "Coconut", 40, true)
        };

        private static readonly DemoItem[] _meatFishShopMenu = new DemoItem[]
        {
            new DemoItem("Chicken", "Chicken Curry Cut", 240, false, "kg"),
            new DemoItem("Chicken", "Chicken Boneless", 380, false, "kg"),
            new DemoItem("Mutton", "Mutton Curry Cut", 800, false, "kg"),
            new DemoItem("Fish", "Pomfret", 900, false, "kg"),
            new DemoItem("Fish", "Surmai", 750, false, "kg"),
            new DemoItem("Eggs", "Eggs Tray of 30", 210, false)
        };

        public static IReadOnlyList<DemoItem> For(string? outletType)
        {
            return outletType switch
            {
                OutletTypes.Cafe => _cafeMenu,
                OutletTypes.TakeawayCounter => _takeawayCounterMenu,
                OutletTypes.CloudKitchen => _cloudKitchenMenu,
                OutletTypes.Bakery => _bakeryMenu,
                OutletTypes.Dairy => _dairyMenu,
                OutletTypes.SweetShop => _sweetShopMenu,
                OutletTypes.IceCreamParlour => _iceCreamParlourMenu,
                OutletTypes.JuiceBar => _juiceBarMenu,
                OutletTypes.TeaStall => _teaStallMenu,
                OutletTypes.PanShop => _panShopMenu,
                OutletTypes.FoodTruck => _foodTruckMenu,
                OutletTypes.FruitVegShop => _fruitVegShopMenu,
                OutletTypes.MeatFishShop => _meatFishShopMenu,
                _ => _restaurantMenu
            };
        }
    }
}
