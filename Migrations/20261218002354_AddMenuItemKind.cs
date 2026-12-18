using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddMenuItemKind : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Kind",
                table: "MenuItems",
                type: "character varying(10)",
                maxLength: 10,
                nullable: false,
                defaultValue: "menu");

            migrationBuilder.AddCheckConstraint(
                name: "CK_MenuItems_Kind",
                table: "MenuItems",
                sql: "\"Kind\" IN ('menu', 'product', 'service')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "CK_MenuItems_Kind",
                table: "MenuItems");

            migrationBuilder.DropColumn(
                name: "Kind",
                table: "MenuItems");
        }
    }
}
