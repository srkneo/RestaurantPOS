using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddComplimentary : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "Complimentary",
                table: "OrderItems",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "ComplimentaryReason",
                table: "KitchenOrders",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "ComplimentaryReason",
                table: "Bills",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "ComplimentaryValue",
                table: "Bills",
                type: "numeric(12,2)",
                precision: 12,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<bool>(
                name: "Complimentary",
                table: "BillLines",
                type: "boolean",
                nullable: false,
                defaultValue: false);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Complimentary",
                table: "OrderItems");

            migrationBuilder.DropColumn(
                name: "ComplimentaryReason",
                table: "KitchenOrders");

            migrationBuilder.DropColumn(
                name: "ComplimentaryReason",
                table: "Bills");

            migrationBuilder.DropColumn(
                name: "ComplimentaryValue",
                table: "Bills");

            migrationBuilder.DropColumn(
                name: "Complimentary",
                table: "BillLines");
        }
    }
}
