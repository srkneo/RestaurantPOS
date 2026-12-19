using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddRetailPurchases : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "RetailPurchases",
                schema: "retail",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    Supplier = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    SupplierKey = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    BillNo = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: false),
                    BillDate = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    Note = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    Total = table.Column<decimal>(type: "numeric(14,2)", precision: 14, scale: 2, nullable: false),
                    TenantId = table.Column<int>(type: "integer", nullable: false),
                    OutletId = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    CreatedBy = table.Column<string>(type: "text", nullable: true),
                    UpdatedBy = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RetailPurchases", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "RetailPurchaseLines",
                schema: "retail",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    RetailPurchaseId = table.Column<int>(type: "integer", nullable: false),
                    RetailProductId = table.Column<int>(type: "integer", nullable: false),
                    Quantity = table.Column<decimal>(type: "numeric(12,3)", precision: 12, scale: 3, nullable: false),
                    CostPrice = table.Column<decimal>(type: "numeric(12,2)", precision: 12, scale: 2, nullable: false),
                    Mrp = table.Column<decimal>(type: "numeric(12,2)", precision: 12, scale: 2, nullable: true),
                    LineTotal = table.Column<decimal>(type: "numeric(14,2)", precision: 14, scale: 2, nullable: false),
                    TenantId = table.Column<int>(type: "integer", nullable: false),
                    OutletId = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    CreatedBy = table.Column<string>(type: "text", nullable: true),
                    UpdatedBy = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RetailPurchaseLines", x => x.Id);
                    table.ForeignKey(
                        name: "FK_RetailPurchaseLines_RetailProducts_RetailProductId",
                        column: x => x.RetailProductId,
                        principalSchema: "retail",
                        principalTable: "RetailProducts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_RetailPurchaseLines_RetailPurchases_RetailPurchaseId",
                        column: x => x.RetailPurchaseId,
                        principalSchema: "retail",
                        principalTable: "RetailPurchases",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_RetailStockMoves_RetailPurchaseId",
                schema: "retail",
                table: "RetailStockMoves",
                column: "RetailPurchaseId");

            migrationBuilder.CreateIndex(
                name: "IX_RetailPurchaseLines_RetailProductId",
                schema: "retail",
                table: "RetailPurchaseLines",
                column: "RetailProductId");

            migrationBuilder.CreateIndex(
                name: "IX_RetailPurchaseLines_RetailPurchaseId",
                schema: "retail",
                table: "RetailPurchaseLines",
                column: "RetailPurchaseId");

            migrationBuilder.CreateIndex(
                name: "IX_RetailPurchases_TenantId_OutletId_BillDate",
                schema: "retail",
                table: "RetailPurchases",
                columns: new[] { "TenantId", "OutletId", "BillDate" });

            migrationBuilder.CreateIndex(
                name: "IX_RetailPurchases_TenantId_SupplierKey_BillNo",
                schema: "retail",
                table: "RetailPurchases",
                columns: new[] { "TenantId", "SupplierKey", "BillNo" },
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_RetailStockMoves_RetailPurchases_RetailPurchaseId",
                schema: "retail",
                table: "RetailStockMoves",
                column: "RetailPurchaseId",
                principalSchema: "retail",
                principalTable: "RetailPurchases",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_RetailStockMoves_RetailPurchases_RetailPurchaseId",
                schema: "retail",
                table: "RetailStockMoves");

            migrationBuilder.DropTable(
                name: "RetailPurchaseLines",
                schema: "retail");

            migrationBuilder.DropTable(
                name: "RetailPurchases",
                schema: "retail");

            migrationBuilder.DropIndex(
                name: "IX_RetailStockMoves_RetailPurchaseId",
                schema: "retail",
                table: "RetailStockMoves");
        }
    }
}
