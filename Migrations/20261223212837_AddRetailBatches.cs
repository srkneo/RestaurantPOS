using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddRetailBatches : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "BatchNo",
                schema: "retail",
                table: "RetailPurchaseLines",
                type: "character varying(40)",
                maxLength: 40,
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "ExpiryDate",
                schema: "retail",
                table: "RetailPurchaseLines",
                type: "date",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "RetailBatches",
                schema: "retail",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    RetailProductId = table.Column<int>(type: "integer", nullable: false),
                    BatchNo = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: true),
                    ExpiryDate = table.Column<DateOnly>(type: "date", nullable: false),
                    Quantity = table.Column<decimal>(type: "numeric(12,3)", precision: 12, scale: 3, nullable: false),
                    WrittenOff = table.Column<decimal>(type: "numeric(12,3)", precision: 12, scale: 3, nullable: false),
                    RetailPurchaseId = table.Column<int>(type: "integer", nullable: true),
                    TenantId = table.Column<int>(type: "integer", nullable: false),
                    OutletId = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    CreatedBy = table.Column<string>(type: "text", nullable: true),
                    UpdatedBy = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RetailBatches", x => x.Id);
                    table.ForeignKey(
                        name: "FK_RetailBatches_RetailProducts_RetailProductId",
                        column: x => x.RetailProductId,
                        principalSchema: "retail",
                        principalTable: "RetailProducts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_RetailBatches_RetailPurchases_RetailPurchaseId",
                        column: x => x.RetailPurchaseId,
                        principalSchema: "retail",
                        principalTable: "RetailPurchases",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_RetailBatches_RetailProductId",
                schema: "retail",
                table: "RetailBatches",
                column: "RetailProductId");

            migrationBuilder.CreateIndex(
                name: "IX_RetailBatches_RetailPurchaseId",
                schema: "retail",
                table: "RetailBatches",
                column: "RetailPurchaseId");

            migrationBuilder.CreateIndex(
                name: "IX_RetailBatches_TenantId_OutletId_RetailProductId_ExpiryDate",
                schema: "retail",
                table: "RetailBatches",
                columns: new[] { "TenantId", "OutletId", "RetailProductId", "ExpiryDate" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "RetailBatches",
                schema: "retail");

            migrationBuilder.DropColumn(
                name: "BatchNo",
                schema: "retail",
                table: "RetailPurchaseLines");

            migrationBuilder.DropColumn(
                name: "ExpiryDate",
                schema: "retail",
                table: "RetailPurchaseLines");
        }
    }
}
