using System.Linq;
using POSSystem.Platform;
using Xunit;

namespace RestaurantPOS.Tests
{
    // FEAT1 (24 Dec 2026): what cannot go together is refused for a known outlet type.
    public class CapabilityRulesTests
    {
        [Fact]
        public void EveryOutletType_FitsItsOwnFeatures()
        {
            foreach (var type in OutletTypes.All) Assert.Null(CapabilityRules.Problem(type.Key, type.Capabilities));
        }

        [Theory]
        [InlineData("grocery", "retail,simple-counter,tables", "Tables does not go with Grocery store or supermarket.")]
        [InlineData("grocery", "retail,loyalty", "Loyalty does not go with Grocery store or supermarket.")]
        [InlineData("restaurant", "tables,retail", "Grocery billing does not go with Restaurant.")]
        [InlineData("bakery", "simple-counter,kitchen-screen", "Kitchen screen does not go with Simple counter. Choose one way of billing.")]
        public void WhatDoesNotFit_IsNamed(string type, string keys, string problem) => Assert.Equal(problem, CapabilityRules.Problem(type, keys.Split(',')));

        [Theory]
        [InlineData("grocery", "retail,simple-counter,shifts,expenses")]
        [InlineData("grocery", "retail")]
        [InlineData("dairy", "stock,tables")]
        [InlineData("restaurant", "")]
        [InlineData("custom", "tables,retail,simple-counter")]
        [InlineData(null, "tables,retail")]
        [InlineData("restaurant", "not-a-feature")]
        public void WhatFits_OrIsNotAKnownType_Passes(string? type, string keys) => Assert.Null(CapabilityRules.Problem(type, keys.Split(',')));

        [Fact]
        public void Groups_AreRight_AndAnUnlistedFeatureFitsEveryShop()
        {
            Assert.Equal(CapabilityRules.Orders, CapabilityRules.GroupOf(Capabilities.QrOrdering));
            Assert.Equal(CapabilityRules.Counter, CapabilityRules.GroupOf(Capabilities.SimpleCounter));
            Assert.Equal(CapabilityRules.Food, CapabilityRules.GroupOf(Capabilities.Recipes));
            Assert.Equal(CapabilityRules.Grocery, CapabilityRules.GroupOf(Capabilities.Retail));
            Assert.Equal(CapabilityRules.Any, CapabilityRules.GroupOf(Capabilities.Shifts));
            // Whatever needs grocery billing is a grocery feature.
            foreach (var c in Capabilities.All.Where(c => c.DependsOn.Contains(Capabilities.Retail))) Assert.Equal(CapabilityRules.Grocery, CapabilityRules.GroupOf(c.Key));
        }
    }
}
