using System;
using System.Linq;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using POSSystem.Data;
using POSSystem.Models;
using Xunit;

namespace RestaurantPOS.Tests
{
    // G4a: the Kind column in the model (no database server needed).
    public class ItemKindTests
    {
        private static Microsoft.EntityFrameworkCore.Metadata.IEntityType MenuItemType()
        {
            var options = new DbContextOptionsBuilder<AppDbContext>().UseNpgsql("Host=localhost;Database=g4a_model_only").Options;
            using var db = new AppDbContext(options);
            return db.Model.FindEntityType(typeof(MenuItem))!;
        }

        // Check constraints are kept only in the design-time model (the runtime model leaves them out).
        private static Microsoft.EntityFrameworkCore.Metadata.IEntityType DesignTimeMenuItemType()
        {
            var options = new DbContextOptionsBuilder<AppDbContext>().UseNpgsql("Host=localhost;Database=g4a_model_only").Options;
            using var db = new AppDbContext(options);
            return db.GetService<Microsoft.EntityFrameworkCore.Metadata.IDesignTimeModel>().Model.FindEntityType(typeof(MenuItem))!;
        }

        [Fact]
        public void NewItem_IsAMenuDish()
        {
            Assert.Equal("menu", new MenuItem().Kind);
            Assert.Equal(ItemKinds.Menu, new MenuItem().Kind);
        }

        [Fact]
        public void Kinds_AreMenuProductAndService()
        {
            Assert.Equal(new[] { "menu", "product", "service" }, ItemKinds.All.ToArray());
            Assert.All(ItemKinds.All, k => Assert.True(k.Length <= 10));
        }

        [Theory]
        [InlineData("menu", true)]
        [InlineData("product", true)]
        [InlineData("service", true)]
        [InlineData("Menu", false)]
        [InlineData("retail", false)]
        [InlineData("", false)]
        [InlineData(null, false)]
        public void IsKnown_AcceptsOnlyTheThreeKinds(string? kind, bool known)
        {
            Assert.Equal(known, ItemKinds.IsKnown(kind));
        }

        [Fact]
        public void Column_IsVarchar10_RequiredWithDefaultMenu()
        {
            var kind = MenuItemType().FindProperty(nameof(MenuItem.Kind))!;
            Assert.Equal(10, kind.GetMaxLength());
            Assert.False(kind.IsNullable);
            Assert.Equal("menu", kind.GetDefaultValue());
        }

        [Fact]
        public void Column_HasTheCheckConstraint()
        {
            var check = DesignTimeMenuItemType().GetCheckConstraints().SingleOrDefault(c => c.Name == "CK_MenuItems_Kind");
            Assert.NotNull(check);
            Assert.Contains("'menu'", check!.Sql);
            Assert.Contains("'product'", check.Sql);
            Assert.Contains("'service'", check.Sql);
        }
    }
}
