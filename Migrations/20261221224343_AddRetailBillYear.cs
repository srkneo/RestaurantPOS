using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddRetailBillYear : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_RetailSales_TenantId_Number",
                schema: "retail",
                table: "RetailSales");

            migrationBuilder.AddColumn<string>(
                name: "BillNo",
                schema: "retail",
                table: "RetailSales",
                type: "character varying(24)",
                maxLength: 24,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "FinancialYear",
                schema: "retail",
                table: "RetailSales",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_RetailSales_TenantId_OutletId_FinancialYear_Number",
                schema: "retail",
                table: "RetailSales",
                columns: new[] { "TenantId", "OutletId", "FinancialYear", "Number" },
                unique: true,
                filter: "\"Number\" IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_RetailSales_TenantId_OutletId_FinancialYear_Number",
                schema: "retail",
                table: "RetailSales");

            migrationBuilder.DropColumn(
                name: "BillNo",
                schema: "retail",
                table: "RetailSales");

            migrationBuilder.DropColumn(
                name: "FinancialYear",
                schema: "retail",
                table: "RetailSales");

            migrationBuilder.CreateIndex(
                name: "IX_RetailSales_TenantId_Number",
                schema: "retail",
                table: "RetailSales",
                columns: new[] { "TenantId", "Number" },
                unique: true,
                filter: "\"Number\" IS NOT NULL");
        }
    }
}
