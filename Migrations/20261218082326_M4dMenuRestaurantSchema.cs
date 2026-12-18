using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class M4dMenuRestaurantSchema : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "menu");

            migrationBuilder.EnsureSchema(
                name: "restaurant");

            migrationBuilder.RenameTable(
                name: "RestaurantTables",
                newName: "RestaurantTables",
                newSchema: "restaurant");

            migrationBuilder.RenameTable(
                name: "Reservations",
                newName: "Reservations",
                newSchema: "restaurant");

            migrationBuilder.RenameTable(
                name: "OrderItems",
                newName: "OrderItems",
                newSchema: "restaurant");

            migrationBuilder.RenameTable(
                name: "OrderCounters",
                newName: "OrderCounters",
                newSchema: "restaurant");

            migrationBuilder.RenameTable(
                name: "MenuItems",
                newName: "MenuItems",
                newSchema: "menu");

            migrationBuilder.RenameTable(
                name: "MenuItemPhotos",
                newName: "MenuItemPhotos",
                newSchema: "menu");

            migrationBuilder.RenameTable(
                name: "MenuItemAddOnGroups",
                newName: "MenuItemAddOnGroups",
                newSchema: "menu");

            migrationBuilder.RenameTable(
                name: "MenuCategories",
                newName: "MenuCategories",
                newSchema: "menu");

            migrationBuilder.RenameTable(
                name: "MenuCards",
                newName: "MenuCards",
                newSchema: "menu");

            migrationBuilder.RenameTable(
                name: "MenuCardCategories",
                newName: "MenuCardCategories",
                newSchema: "menu");

            migrationBuilder.RenameTable(
                name: "KitchenStations",
                newName: "KitchenStations",
                newSchema: "menu");

            migrationBuilder.RenameTable(
                name: "KitchenOrders",
                newName: "KitchenOrders",
                newSchema: "restaurant");

            migrationBuilder.RenameTable(
                name: "ItemVariants",
                newName: "ItemVariants",
                newSchema: "menu");

            migrationBuilder.RenameTable(
                name: "ItemAddOns",
                newName: "ItemAddOns",
                newSchema: "menu");

            migrationBuilder.RenameTable(
                name: "ComboParts",
                newName: "ComboParts",
                newSchema: "menu");

            migrationBuilder.RenameTable(
                name: "AddOnGroups",
                newName: "AddOnGroups",
                newSchema: "menu");

            migrationBuilder.RenameTable(
                name: "AddOnChoiceSizePrices",
                newName: "AddOnChoiceSizePrices",
                newSchema: "menu");

            migrationBuilder.RenameTable(
                name: "AddOnChoices",
                newName: "AddOnChoices",
                newSchema: "menu");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameTable(
                name: "RestaurantTables",
                schema: "restaurant",
                newName: "RestaurantTables");

            migrationBuilder.RenameTable(
                name: "Reservations",
                schema: "restaurant",
                newName: "Reservations");

            migrationBuilder.RenameTable(
                name: "OrderItems",
                schema: "restaurant",
                newName: "OrderItems");

            migrationBuilder.RenameTable(
                name: "OrderCounters",
                schema: "restaurant",
                newName: "OrderCounters");

            migrationBuilder.RenameTable(
                name: "MenuItems",
                schema: "menu",
                newName: "MenuItems");

            migrationBuilder.RenameTable(
                name: "MenuItemPhotos",
                schema: "menu",
                newName: "MenuItemPhotos");

            migrationBuilder.RenameTable(
                name: "MenuItemAddOnGroups",
                schema: "menu",
                newName: "MenuItemAddOnGroups");

            migrationBuilder.RenameTable(
                name: "MenuCategories",
                schema: "menu",
                newName: "MenuCategories");

            migrationBuilder.RenameTable(
                name: "MenuCards",
                schema: "menu",
                newName: "MenuCards");

            migrationBuilder.RenameTable(
                name: "MenuCardCategories",
                schema: "menu",
                newName: "MenuCardCategories");

            migrationBuilder.RenameTable(
                name: "KitchenStations",
                schema: "menu",
                newName: "KitchenStations");

            migrationBuilder.RenameTable(
                name: "KitchenOrders",
                schema: "restaurant",
                newName: "KitchenOrders");

            migrationBuilder.RenameTable(
                name: "ItemVariants",
                schema: "menu",
                newName: "ItemVariants");

            migrationBuilder.RenameTable(
                name: "ItemAddOns",
                schema: "menu",
                newName: "ItemAddOns");

            migrationBuilder.RenameTable(
                name: "ComboParts",
                schema: "menu",
                newName: "ComboParts");

            migrationBuilder.RenameTable(
                name: "AddOnGroups",
                schema: "menu",
                newName: "AddOnGroups");

            migrationBuilder.RenameTable(
                name: "AddOnChoiceSizePrices",
                schema: "menu",
                newName: "AddOnChoiceSizePrices");

            migrationBuilder.RenameTable(
                name: "AddOnChoices",
                schema: "menu",
                newName: "AddOnChoices");
        }
    }
}
