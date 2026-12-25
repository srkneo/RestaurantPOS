using System;
using System.IO;
using System.Linq;
using Microsoft.Extensions.Configuration;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // PRICE1 (Mahesh, 12 Dec 2026): shops and counters pay Rs 300 a month or Rs 3,000 a year (was 200 / 2,000);
    // the full restaurant tier stays Rs 500 / Rs 5,000. Paid-until dates are not changed; the new price applies
    // from the next payment.
    public class Price1NewPricesTests
    {
        private static readonly string[] OldPriceTexts = { "₹200 a month", "₹200/month", "₹2,000 a year", "₹2,000/year", "2000m : 200m" };

        private static string RepoRoot()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null && !File.Exists(Path.Combine(dir.FullName, "RestaurantPOS.csproj")))
                dir = dir.Parent;
            Assert.NotNull(dir);
            return dir!.FullName;
        }

        [Fact]
        public void Shop_tier_costs_300_a_month_and_3000_a_year()
        {
            var empty = new ConfigurationBuilder().Build();
            Assert.Equal(300m, SubscriptionPricing.Price(empty, "shop", "monthly"));
            Assert.Equal(3000m, SubscriptionPricing.Price(empty, "shop", "yearly"));
        }

        [Fact]
        public void Full_restaurant_tier_stays_500_and_5000()
        {
            var empty = new ConfigurationBuilder().Build();
            Assert.Equal(500m, SubscriptionPricing.Price(empty, "full", "monthly"));
            Assert.Equal(5000m, SubscriptionPricing.Price(empty, "full", "yearly"));
            var tiers = SubscriptionPricing.All(empty);
            Assert.Equal(300m, tiers.Single(t => t.Key == "shop").Monthly);
            Assert.Equal(3000m, tiers.Single(t => t.Key == "shop").Yearly);
            Assert.Equal(500m, tiers.Single(t => t.Key == "full").Monthly);
        }

        [Fact]
        public void A_server_setting_still_wins_over_the_new_default_and_a_negative_one_is_ignored()
        {
            var set = new ConfigurationBuilder().AddInMemoryCollection(new System.Collections.Generic.Dictionary<string, string?>
            {
                ["Pricing:Shop:Monthly"] = "350", ["Pricing:Shop:Yearly"] = "-5"
            }).Build();
            Assert.Equal(350m, SubscriptionPricing.Price(set, "shop", "monthly"));
            Assert.Equal(3000m, SubscriptionPricing.Price(set, "shop", "yearly"));
        }

        // PRICE2 (owner, 24 Dec 2026): the shop PC version: the yearly price of the tier plus Rs 1,500 for the setup, once.
        [Theory]
        [InlineData(null, 1500)]
        [InlineData("2000", 2000)]
        [InlineData("0", 0)]
        [InlineData("-5", 1500)]
        [InlineData("free", 1500)]
        public void Shop_pc_setup_costs_1500_unless_the_server_says_otherwise(string? setting, int expected)
        {
            var config = new ConfigurationBuilder().AddInMemoryCollection(new System.Collections.Generic.Dictionary<string, string?> { ["Pricing:ShopPc:Setup"] = setting }).Build();
            Assert.Equal(expected, SubscriptionPricing.ShopPcSetup(config));
        }

        [Fact]
        public void No_old_shop_price_text_is_left_in_code_screens_or_user_guide()
        {
            var root = RepoRoot();
            var dirs = new[] { Path.Combine(root, "Modules"), Path.Combine(root, "ClientApp", "ClientApp", "src"), Path.Combine(root, "docs", "user-guide") };
            var found = dirs.Where(Directory.Exists)
                .SelectMany(d => Directory.EnumerateFiles(d, "*", SearchOption.AllDirectories))
                .Where(f => new[] { ".cs", ".js", ".jsx", ".json", ".md" }.Contains(Path.GetExtension(f)))
                .Where(f => !f.Contains(".test.") && !f.Contains("node_modules") && !string.Equals(Path.GetFileName(f), "README.md", StringComparison.OrdinalIgnoreCase))
                .SelectMany(f => OldPriceTexts.Where(t => File.ReadAllText(f).Contains(t)).Select(t => Path.GetRelativePath(root, f) + ": " + t))
                .ToList();
            Assert.True(found.Count == 0, "Old shop price left: " + string.Join("; ", found));
        }
    }
}
