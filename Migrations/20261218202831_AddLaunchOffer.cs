using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddLaunchOffer : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateOnly>(
                name: "LaunchOfferUntil",
                schema: "core",
                table: "Tenants",
                type: "date",
                nullable: true);

            migrationBuilder.UpdateData(
                schema: "core",
                table: "Tenants",
                keyColumn: "Id",
                keyValue: 1,
                column: "LaunchOfferUntil",
                value: null);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "LaunchOfferUntil",
                schema: "core",
                table: "Tenants");
        }
    }
}
