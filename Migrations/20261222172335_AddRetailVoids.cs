using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddRetailVoids : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "VoidPinRequired",
                schema: "retail",
                table: "RetailSettings",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "PaidBy",
                schema: "retail",
                table: "RetailSales",
                type: "character varying(450)",
                maxLength: 450,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "PaidByName",
                schema: "retail",
                table: "RetailSales",
                type: "character varying(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.CreateTable(
                name: "RetailVoids",
                schema: "retail",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    Kind = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    RetailProductId = table.Column<int>(type: "integer", nullable: true),
                    RetailSaleId = table.Column<int>(type: "integer", nullable: true),
                    Name = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    Quantity = table.Column<decimal>(type: "numeric(12,3)", precision: 12, scale: 3, nullable: false),
                    Amount = table.Column<decimal>(type: "numeric(12,2)", precision: 12, scale: 2, nullable: false),
                    Lines = table.Column<int>(type: "integer", nullable: false),
                    Reason = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    UserId = table.Column<string>(type: "character varying(450)", maxLength: 450, nullable: false),
                    UserName = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    ApprovedBy = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    RetailShiftId = table.Column<int>(type: "integer", nullable: true),
                    TenantId = table.Column<int>(type: "integer", nullable: false),
                    OutletId = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    CreatedBy = table.Column<string>(type: "text", nullable: true),
                    UpdatedBy = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RetailVoids", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_RetailSales_TenantId_OutletId_PaidBy",
                schema: "retail",
                table: "RetailSales",
                columns: new[] { "TenantId", "OutletId", "PaidBy" });

            migrationBuilder.CreateIndex(
                name: "IX_RetailVoids_TenantId_OutletId_CreatedAt",
                schema: "retail",
                table: "RetailVoids",
                columns: new[] { "TenantId", "OutletId", "CreatedAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "RetailVoids",
                schema: "retail");

            migrationBuilder.DropIndex(
                name: "IX_RetailSales_TenantId_OutletId_PaidBy",
                schema: "retail",
                table: "RetailSales");

            migrationBuilder.DropColumn(
                name: "VoidPinRequired",
                schema: "retail",
                table: "RetailSettings");

            migrationBuilder.DropColumn(
                name: "PaidBy",
                schema: "retail",
                table: "RetailSales");

            migrationBuilder.DropColumn(
                name: "PaidByName",
                schema: "retail",
                table: "RetailSales");
        }
    }
}
