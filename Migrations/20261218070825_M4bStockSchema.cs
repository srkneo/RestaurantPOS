using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class M4bStockSchema : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "stock");

            migrationBuilder.RenameTable(
                name: "StockMoves",
                newName: "StockMoves",
                newSchema: "stock");

            migrationBuilder.RenameTable(
                name: "StockLinks",
                newName: "StockLinks",
                newSchema: "stock");

            migrationBuilder.RenameTable(
                name: "StockItems",
                newName: "StockItems",
                newSchema: "stock");

            migrationBuilder.RenameTable(
                name: "RecipeLines",
                newName: "RecipeLines",
                newSchema: "stock");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameTable(
                name: "StockMoves",
                schema: "stock",
                newName: "StockMoves");

            migrationBuilder.RenameTable(
                name: "StockLinks",
                schema: "stock",
                newName: "StockLinks");

            migrationBuilder.RenameTable(
                name: "StockItems",
                schema: "stock",
                newName: "StockItems");

            migrationBuilder.RenameTable(
                name: "RecipeLines",
                schema: "stock",
                newName: "RecipeLines");
        }
    }
}
