using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddOrderGuests : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "Guests",
                table: "KitchenOrders",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "Guests",
                table: "Bills",
                type: "integer",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Guests",
                table: "KitchenOrders");

            migrationBuilder.DropColumn(
                name: "Guests",
                table: "Bills");
        }
    }
}
