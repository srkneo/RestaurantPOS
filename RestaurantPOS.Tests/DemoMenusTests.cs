using System.Linq;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // C11: each outlet type gets a sample menu that fits it.
    public class DemoMenusTests
    {
        private static readonly string[] Types = { "restaurant", "cafe", "takeaway-counter", "cloud-kitchen", "bakery", "dairy" };

        [Fact]
        public void Restaurant_KeepsTheGujaratiMenu()
        {
            var names = DemoMenus.For("restaurant").Select(i => i.Name).ToArray();
            Assert.Equal(new[] { "Gujarati Thali", "Kathiyawadi Thali", "Khaman Dhokla", "Samosa", "Pav Bhaji", "Masala Tea", "Chaas", "Sweet Lassi", "Gulab Jamun" }, names);
        }

        [Fact]
        public void EveryType_HasAtLeastFiveItems_WithPricesAndUniqueNames()
        {
            foreach (var type in Types)
            {
                var items = DemoMenus.For(type);
                Assert.True(items.Count >= 5, type);
                Assert.All(items, i => Assert.True(i.Price > 0 && i.Name.Length > 0 && i.Category.Length > 0, type));
                Assert.Equal(items.Count, items.Select(i => i.Name).Distinct().Count());
                Assert.All(items, i => Assert.Contains(i.SellUnit, new[] { "piece", "kg", "litre" }));
            }
        }

        [Fact]
        public void Bakery_AndDairy_SellSomeItemsByWeightOrVolume()
        {
            Assert.Contains(DemoMenus.For("bakery"), i => i.SellUnit == "kg");
            Assert.Contains(DemoMenus.For("dairy"), i => i.SellUnit == "litre");
            Assert.Contains(DemoMenus.For("dairy"), i => i.SellUnit == "kg");
            Assert.Contains(DemoMenus.For("dairy"), i => i.Name == "Paneer");
            Assert.Contains(DemoMenus.For("bakery"), i => i.Name == "Black Forest Cake");
            Assert.All(DemoMenus.For("restaurant"), i => Assert.Equal("piece", i.SellUnit));
        }

        [Fact]
        public void UnknownCustomOrMissingType_GetsTheRestaurantMenu()
        {
            var restaurant = DemoMenus.For("restaurant").Select(i => i.Name).ToArray();
            Assert.Equal(restaurant, DemoMenus.For(null).Select(i => i.Name).ToArray());
            Assert.Equal(restaurant, DemoMenus.For("custom").Select(i => i.Name).ToArray());
            Assert.Equal(restaurant, DemoMenus.For("no-such-type").Select(i => i.Name).ToArray());
        }
    }
}
