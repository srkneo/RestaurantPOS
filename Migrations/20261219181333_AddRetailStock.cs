using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddRetailStock : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<decimal>(
                name: "ReorderLevel",
                schema: "retail",
                table: "RetailProducts",
                type: "numeric(12,3)",
                precision: 12,
                scale: 3,
                nullable: true);

            migrationBuilder.CreateTable(
                name: "RetailStockMoves",
                schema: "retail",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    RetailProductId = table.Column<int>(type: "integer", nullable: false),
                    Kind = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    Quantity = table.Column<decimal>(type: "numeric(12,3)", precision: 12, scale: 3, nullable: false),
                    RetailSaleId = table.Column<int>(type: "integer", nullable: true),
                    RetailPurchaseId = table.Column<int>(type: "integer", nullable: true),
                    Note = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: true),
                    TenantId = table.Column<int>(type: "integer", nullable: false),
                    OutletId = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    CreatedBy = table.Column<string>(type: "text", nullable: true),
                    UpdatedBy = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RetailStockMoves", x => x.Id);
                    table.ForeignKey(
                        name: "FK_RetailStockMoves_RetailProducts_RetailProductId",
                        column: x => x.RetailProductId,
                        principalSchema: "retail",
                        principalTable: "RetailProducts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_RetailStockMoves_RetailSales_RetailSaleId",
                        column: x => x.RetailSaleId,
                        principalSchema: "retail",
                        principalTable: "RetailSales",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_RetailStockMoves_RetailProductId",
                schema: "retail",
                table: "RetailStockMoves",
                column: "RetailProductId");

            migrationBuilder.CreateIndex(
                name: "IX_RetailStockMoves_RetailSaleId",
                schema: "retail",
                table: "RetailStockMoves",
                column: "RetailSaleId");

            migrationBuilder.CreateIndex(
                name: "IX_RetailStockMoves_TenantId_OutletId_RetailProductId",
                schema: "retail",
                table: "RetailStockMoves",
                columns: new[] { "TenantId", "OutletId", "RetailProductId" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "RetailStockMoves",
                schema: "retail");

            migrationBuilder.DropColumn(
                name: "ReorderLevel",
                schema: "retail",
                table: "RetailProducts");
        }
    }
}
