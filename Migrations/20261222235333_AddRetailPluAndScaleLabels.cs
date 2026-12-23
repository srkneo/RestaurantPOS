using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddRetailPluAndScaleLabels : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "ScaleLabels",
                schema: "retail",
                table: "RetailSettings",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "ScalePrefix",
                schema: "retail",
                table: "RetailSettings",
                type: "character varying(2)",
                maxLength: 2,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ScaleValue",
                schema: "retail",
                table: "RetailSettings",
                type: "character varying(10)",
                maxLength: 10,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "Plu",
                schema: "retail",
                table: "RetailProducts",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_RetailProducts_TenantId_Plu",
                schema: "retail",
                table: "RetailProducts",
                columns: new[] { "TenantId", "Plu" },
                unique: true,
                filter: "\"Plu\" IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_RetailProducts_TenantId_Plu",
                schema: "retail",
                table: "RetailProducts");

            migrationBuilder.DropColumn(
                name: "ScaleLabels",
                schema: "retail",
                table: "RetailSettings");

            migrationBuilder.DropColumn(
                name: "ScalePrefix",
                schema: "retail",
                table: "RetailSettings");

            migrationBuilder.DropColumn(
                name: "ScaleValue",
                schema: "retail",
                table: "RetailSettings");

            migrationBuilder.DropColumn(
                name: "Plu",
                schema: "retail",
                table: "RetailProducts");
        }
    }
}
