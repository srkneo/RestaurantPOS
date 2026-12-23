using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddRetailPurchaseOrders : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "RetailPurchaseOrderId",
                schema: "retail",
                table: "RetailPurchases",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "RetailPurchaseOrders",
                schema: "retail",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    Number = table.Column<int>(type: "integer", nullable: false),
                    Supplier = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    SupplierKey = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    SupplierPhone = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: true),
                    ExpectedOn = table.Column<DateOnly>(type: "date", nullable: true),
                    Note = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    Status = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    Total = table.Column<decimal>(type: "numeric(14,2)", precision: 14, scale: 2, nullable: false),
                    SentAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    ClosedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    TenantId = table.Column<int>(type: "integer", nullable: false),
                    OutletId = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    CreatedBy = table.Column<string>(type: "text", nullable: true),
                    UpdatedBy = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RetailPurchaseOrders", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "RetailPurchaseOrderLines",
                schema: "retail",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    RetailPurchaseOrderId = table.Column<int>(type: "integer", nullable: false),
                    RetailProductId = table.Column<int>(type: "integer", nullable: false),
                    Quantity = table.Column<decimal>(type: "numeric(12,3)", precision: 12, scale: 3, nullable: false),
                    CostPrice = table.Column<decimal>(type: "numeric(12,2)", precision: 12, scale: 2, nullable: true),
                    Received = table.Column<decimal>(type: "numeric(12,3)", precision: 12, scale: 3, nullable: false),
                    TenantId = table.Column<int>(type: "integer", nullable: false),
                    OutletId = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    CreatedBy = table.Column<string>(type: "text", nullable: true),
                    UpdatedBy = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RetailPurchaseOrderLines", x => x.Id);
                    table.ForeignKey(
                        name: "FK_RetailPurchaseOrderLines_RetailProducts_RetailProductId",
                        column: x => x.RetailProductId,
                        principalSchema: "retail",
                        principalTable: "RetailProducts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_RetailPurchaseOrderLines_RetailPurchaseOrders_RetailPurchas~",
                        column: x => x.RetailPurchaseOrderId,
                        principalSchema: "retail",
                        principalTable: "RetailPurchaseOrders",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_RetailPurchases_RetailPurchaseOrderId",
                schema: "retail",
                table: "RetailPurchases",
                column: "RetailPurchaseOrderId");

            migrationBuilder.CreateIndex(
                name: "IX_RetailPurchaseOrderLines_RetailProductId",
                schema: "retail",
                table: "RetailPurchaseOrderLines",
                column: "RetailProductId");

            migrationBuilder.CreateIndex(
                name: "IX_RetailPurchaseOrderLines_RetailPurchaseOrderId",
                schema: "retail",
                table: "RetailPurchaseOrderLines",
                column: "RetailPurchaseOrderId");

            migrationBuilder.CreateIndex(
                name: "IX_RetailPurchaseOrders_TenantId_OutletId_Number",
                schema: "retail",
                table: "RetailPurchaseOrders",
                columns: new[] { "TenantId", "OutletId", "Number" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_RetailPurchaseOrders_TenantId_OutletId_Status",
                schema: "retail",
                table: "RetailPurchaseOrders",
                columns: new[] { "TenantId", "OutletId", "Status" });

            migrationBuilder.AddForeignKey(
                name: "FK_RetailPurchases_RetailPurchaseOrders_RetailPurchaseOrderId",
                schema: "retail",
                table: "RetailPurchases",
                column: "RetailPurchaseOrderId",
                principalSchema: "retail",
                principalTable: "RetailPurchaseOrders",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_RetailPurchases_RetailPurchaseOrders_RetailPurchaseOrderId",
                schema: "retail",
                table: "RetailPurchases");

            migrationBuilder.DropTable(
                name: "RetailPurchaseOrderLines",
                schema: "retail");

            migrationBuilder.DropTable(
                name: "RetailPurchaseOrders",
                schema: "retail");

            migrationBuilder.DropIndex(
                name: "IX_RetailPurchases_RetailPurchaseOrderId",
                schema: "retail",
                table: "RetailPurchases");

            migrationBuilder.DropColumn(
                name: "RetailPurchaseOrderId",
                schema: "retail",
                table: "RetailPurchases");
        }
    }
}
