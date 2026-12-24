using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddRetailCreditNotes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "CreditNoteNo",
                schema: "retail",
                table: "RetailReturns",
                type: "character varying(24)",
                maxLength: 24,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "CreditNumber",
                schema: "retail",
                table: "RetailReturns",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "FinancialYear",
                schema: "retail",
                table: "RetailReturns",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_RetailReturns_TenantId_OutletId_FinancialYear_CreditNumber",
                schema: "retail",
                table: "RetailReturns",
                columns: new[] { "TenantId", "OutletId", "FinancialYear", "CreditNumber" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_RetailReturns_TenantId_OutletId_FinancialYear_CreditNumber",
                schema: "retail",
                table: "RetailReturns");

            migrationBuilder.DropColumn(
                name: "CreditNoteNo",
                schema: "retail",
                table: "RetailReturns");

            migrationBuilder.DropColumn(
                name: "CreditNumber",
                schema: "retail",
                table: "RetailReturns");

            migrationBuilder.DropColumn(
                name: "FinancialYear",
                schema: "retail",
                table: "RetailReturns");
        }
    }
}
