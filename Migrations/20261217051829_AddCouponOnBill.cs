using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddCouponOnBill : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "CouponCode",
                table: "Bills",
                type: "character varying(20)",
                maxLength: 20,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "CouponId",
                table: "Bills",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "CouponUseCounted",
                table: "Bills",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "CustomerGroupName",
                table: "Bills",
                type: "character varying(40)",
                maxLength: 40,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "CustomerGroupPercent",
                table: "Bills",
                type: "numeric(12,2)",
                precision: 12,
                scale: 2,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "CouponCode",
                table: "Bills");

            migrationBuilder.DropColumn(
                name: "CouponId",
                table: "Bills");

            migrationBuilder.DropColumn(
                name: "CouponUseCounted",
                table: "Bills");

            migrationBuilder.DropColumn(
                name: "CustomerGroupName",
                table: "Bills");

            migrationBuilder.DropColumn(
                name: "CustomerGroupPercent",
                table: "Bills");
        }
    }
}
