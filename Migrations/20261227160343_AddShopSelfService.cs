using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddShopSelfService : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Email",
                schema: "platform",
                table: "ShopLicences",
                type: "character varying(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Machine",
                schema: "platform",
                table: "ShopLicences",
                type: "character varying(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "OwnerName",
                schema: "platform",
                table: "ShopLicences",
                type: "character varying(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Phone",
                schema: "platform",
                table: "ShopLicences",
                type: "character varying(20)",
                maxLength: 20,
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "SelfStarted",
                schema: "platform",
                table: "ShopLicences",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "Type",
                schema: "platform",
                table: "ShopLicences",
                type: "character varying(30)",
                maxLength: 30,
                nullable: true);

            migrationBuilder.CreateTable(
                name: "ShopLicencePayments",
                schema: "service",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    LicenceId = table.Column<int>(type: "integer", nullable: false),
                    Amount = table.Column<decimal>(type: "numeric(12,2)", precision: 12, scale: 2, nullable: false),
                    Status = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    ClaimedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    DecidedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    PaidTo = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    PreviousPaidUntil = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    PreviousPlan = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ShopLicencePayments", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_ShopLicencePayments_LicenceId",
                schema: "service",
                table: "ShopLicencePayments",
                column: "LicenceId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ShopLicencePayments",
                schema: "service");

            migrationBuilder.DropColumn(
                name: "Email",
                schema: "platform",
                table: "ShopLicences");

            migrationBuilder.DropColumn(
                name: "Machine",
                schema: "platform",
                table: "ShopLicences");

            migrationBuilder.DropColumn(
                name: "OwnerName",
                schema: "platform",
                table: "ShopLicences");

            migrationBuilder.DropColumn(
                name: "Phone",
                schema: "platform",
                table: "ShopLicences");

            migrationBuilder.DropColumn(
                name: "SelfStarted",
                schema: "platform",
                table: "ShopLicences");

            migrationBuilder.DropColumn(
                name: "Type",
                schema: "platform",
                table: "ShopLicences");
        }
    }
}
