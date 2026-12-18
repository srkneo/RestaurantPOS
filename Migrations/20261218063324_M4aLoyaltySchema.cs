using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class M4aLoyaltySchema : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "loyalty");

            migrationBuilder.RenameTable(
                name: "LoyaltyMoves",
                newName: "LoyaltyMoves",
                newSchema: "loyalty");

            migrationBuilder.RenameTable(
                name: "Customers",
                newName: "Customers",
                newSchema: "loyalty");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameTable(
                name: "LoyaltyMoves",
                schema: "loyalty",
                newName: "LoyaltyMoves");

            migrationBuilder.RenameTable(
                name: "Customers",
                schema: "loyalty",
                newName: "Customers");
        }
    }
}
