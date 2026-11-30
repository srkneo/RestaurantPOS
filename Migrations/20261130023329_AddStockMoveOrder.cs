using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddStockMoveOrder : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "KitchenOrderId",
                table: "StockMoves",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_StockMoves_TenantId_KitchenOrderId",
                table: "StockMoves",
                columns: new[] { "TenantId", "KitchenOrderId" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_StockMoves_TenantId_KitchenOrderId",
                table: "StockMoves");

            migrationBuilder.DropColumn(
                name: "KitchenOrderId",
                table: "StockMoves");
        }
    }
}
