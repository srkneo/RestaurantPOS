using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddCategoryDiscount : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "DiscountCategoryId",
                table: "Bills",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "DiscountCategoryName",
                table: "Bills",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "DiscountCategoryPercent",
                table: "Bills",
                type: "numeric(12,2)",
                precision: 12,
                scale: 2,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "DiscountReason",
                table: "Bills",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "DiscountCategoryId",
                table: "Bills");

            migrationBuilder.DropColumn(
                name: "DiscountCategoryName",
                table: "Bills");

            migrationBuilder.DropColumn(
                name: "DiscountCategoryPercent",
                table: "Bills");

            migrationBuilder.DropColumn(
                name: "DiscountReason",
                table: "Bills");
        }
    }
}
