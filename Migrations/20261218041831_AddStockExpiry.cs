using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddStockExpiry : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Batch",
                table: "StockMoves",
                type: "character varying(30)",
                maxLength: 30,
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "ExpiresOn",
                table: "StockMoves",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "Remaining",
                table: "StockMoves",
                type: "numeric(12,3)",
                precision: 12,
                scale: 3,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_StockMoves_TenantId_OutletId_StockItemId_ExpiresOn",
                table: "StockMoves",
                columns: new[] { "TenantId", "OutletId", "StockItemId", "ExpiresOn" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_StockMoves_TenantId_OutletId_StockItemId_ExpiresOn",
                table: "StockMoves");

            migrationBuilder.DropColumn(
                name: "Batch",
                table: "StockMoves");

            migrationBuilder.DropColumn(
                name: "ExpiresOn",
                table: "StockMoves");

            migrationBuilder.DropColumn(
                name: "Remaining",
                table: "StockMoves");
        }
    }
}
