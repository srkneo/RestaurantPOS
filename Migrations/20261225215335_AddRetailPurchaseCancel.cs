using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddRetailPurchaseCancel : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_RetailPurchases_TenantId_SupplierKey_BillNo",
                schema: "retail",
                table: "RetailPurchases");

            migrationBuilder.AddColumn<string>(
                name: "CancelReason",
                schema: "retail",
                table: "RetailPurchases",
                type: "character varying(80)",
                maxLength: 80,
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "CancelledAt",
                schema: "retail",
                table: "RetailPurchases",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "CancelledBy",
                schema: "retail",
                table: "RetailPurchases",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_RetailPurchases_TenantId_SupplierKey_BillNo",
                schema: "retail",
                table: "RetailPurchases",
                columns: new[] { "TenantId", "SupplierKey", "BillNo" },
                unique: true,
                filter: "\"CancelledAt\" IS NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_RetailPurchases_TenantId_SupplierKey_BillNo",
                schema: "retail",
                table: "RetailPurchases");

            migrationBuilder.DropColumn(
                name: "CancelReason",
                schema: "retail",
                table: "RetailPurchases");

            migrationBuilder.DropColumn(
                name: "CancelledAt",
                schema: "retail",
                table: "RetailPurchases");

            migrationBuilder.DropColumn(
                name: "CancelledBy",
                schema: "retail",
                table: "RetailPurchases");

            migrationBuilder.CreateIndex(
                name: "IX_RetailPurchases_TenantId_SupplierKey_BillNo",
                schema: "retail",
                table: "RetailPurchases",
                columns: new[] { "TenantId", "SupplierKey", "BillNo" },
                unique: true);
        }
    }
}
