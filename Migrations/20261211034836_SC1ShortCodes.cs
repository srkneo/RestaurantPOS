using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class SC1ShortCodes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "ShortCode",
                table: "MenuItems",
                type: "character varying(10)",
                maxLength: 10,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_MenuItems_TenantId_OutletId_ShortCode",
                table: "MenuItems",
                columns: new[] { "TenantId", "OutletId", "ShortCode" },
                unique: true,
                filter: "\"ShortCode\" IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_MenuItems_TenantId_OutletId_ShortCode",
                table: "MenuItems");

            migrationBuilder.DropColumn(
                name: "ShortCode",
                table: "MenuItems");
        }
    }
}
