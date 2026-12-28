using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddTenantOwnPrices : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<decimal>(
                name: "PriceMonthly",
                schema: "core",
                table: "Tenants",
                type: "numeric(12,2)",
                precision: 12,
                scale: 2,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "PriceQuarterly",
                schema: "core",
                table: "Tenants",
                type: "numeric(12,2)",
                precision: 12,
                scale: 2,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "PriceYearly",
                schema: "core",
                table: "Tenants",
                type: "numeric(12,2)",
                precision: 12,
                scale: 2,
                nullable: true);

            migrationBuilder.UpdateData(
                schema: "core",
                table: "Tenants",
                keyColumn: "Id",
                keyValue: 1,
                columns: new[] { "PriceMonthly", "PriceQuarterly", "PriceYearly" },
                values: new object[] { null, null, null });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "PriceMonthly",
                schema: "core",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "PriceQuarterly",
                schema: "core",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "PriceYearly",
                schema: "core",
                table: "Tenants");
        }
    }
}
