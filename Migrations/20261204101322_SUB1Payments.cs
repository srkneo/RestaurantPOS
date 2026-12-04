using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class SUB1Payments : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "AutoSuspend",
                table: "Tenants",
                type: "boolean",
                nullable: false,
                defaultValue: true);

            migrationBuilder.AddColumn<int>(
                name: "GraceDays",
                table: "Tenants",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "PriceTier",
                table: "Tenants",
                type: "character varying(10)",
                maxLength: 10,
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "ClaimedAt",
                table: "TenantPayments",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "DecidedAt",
                table: "TenantPayments",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<DateOnly>(
                name: "PreviousPaidUntil",
                table: "TenantPayments",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Status",
                table: "TenantPayments",
                type: "character varying(10)",
                maxLength: 10,
                nullable: false,
                defaultValue: "confirmed");

            migrationBuilder.AddColumn<int>(
                name: "DefaultGraceDays",
                table: "SupportSettings",
                type: "integer",
                nullable: false,
                defaultValue: 10);

            migrationBuilder.AddColumn<string>(
                name: "UpiId",
                table: "SupportSettings",
                type: "character varying(60)",
                maxLength: 60,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "UpiName",
                table: "SupportSettings",
                type: "character varying(60)",
                maxLength: 60,
                nullable: true);

            migrationBuilder.UpdateData(
                table: "Tenants",
                keyColumn: "Id",
                keyValue: 1,
                columns: new[] { "AutoSuspend", "GraceDays", "PriceTier" },
                values: new object[] { true, null, null });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "AutoSuspend",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "GraceDays",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "PriceTier",
                table: "Tenants");

            migrationBuilder.DropColumn(
                name: "ClaimedAt",
                table: "TenantPayments");

            migrationBuilder.DropColumn(
                name: "DecidedAt",
                table: "TenantPayments");

            migrationBuilder.DropColumn(
                name: "PreviousPaidUntil",
                table: "TenantPayments");

            migrationBuilder.DropColumn(
                name: "Status",
                table: "TenantPayments");

            migrationBuilder.DropColumn(
                name: "DefaultGraceDays",
                table: "SupportSettings");

            migrationBuilder.DropColumn(
                name: "UpiId",
                table: "SupportSettings");

            migrationBuilder.DropColumn(
                name: "UpiName",
                table: "SupportSettings");
        }
    }
}
