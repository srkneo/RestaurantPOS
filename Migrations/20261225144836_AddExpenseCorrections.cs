using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddExpenseCorrections : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "CorrectsId",
                schema: "billing",
                table: "Expenses",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Expenses_CorrectsId",
                schema: "billing",
                table: "Expenses",
                column: "CorrectsId",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Expenses_CorrectsId",
                schema: "billing",
                table: "Expenses");

            migrationBuilder.DropColumn(
                name: "CorrectsId",
                schema: "billing",
                table: "Expenses");
        }
    }
}
