using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddKhataCorrections : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "CorrectsId",
                schema: "retail",
                table: "RetailKhataEntries",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_RetailKhataEntries_CorrectsId",
                schema: "retail",
                table: "RetailKhataEntries",
                column: "CorrectsId",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_RetailKhataEntries_CorrectsId",
                schema: "retail",
                table: "RetailKhataEntries");

            migrationBuilder.DropColumn(
                name: "CorrectsId",
                schema: "retail",
                table: "RetailKhataEntries");
        }
    }
}
