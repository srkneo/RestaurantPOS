using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddRetailKhata : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<decimal>(
                name: "Khata",
                schema: "retail",
                table: "RetailSales",
                type: "numeric(12,2)",
                precision: 12,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<int>(
                name: "RetailCustomerId",
                schema: "retail",
                table: "RetailSales",
                type: "integer",
                nullable: true);

            migrationBuilder.AlterColumn<string>(
                name: "Refund",
                schema: "retail",
                table: "RetailReturns",
                type: "character varying(5)",
                maxLength: 5,
                nullable: false,
                oldClrType: typeof(string),
                oldType: "character varying(4)",
                oldMaxLength: 4);

            migrationBuilder.CreateTable(
                name: "RetailCustomers",
                schema: "retail",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    Name = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: false),
                    Phone = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: true),
                    CreditLimit = table.Column<decimal>(type: "numeric(12,2)", precision: 12, scale: 2, nullable: false),
                    IsActive = table.Column<bool>(type: "boolean", nullable: false),
                    Note = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    TenantId = table.Column<int>(type: "integer", nullable: false),
                    OutletId = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    CreatedBy = table.Column<string>(type: "text", nullable: true),
                    UpdatedBy = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RetailCustomers", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "RetailKhataEntries",
                schema: "retail",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    RetailCustomerId = table.Column<int>(type: "integer", nullable: false),
                    Kind = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    Amount = table.Column<decimal>(type: "numeric(12,2)", precision: 12, scale: 2, nullable: false),
                    Mode = table.Column<string>(type: "character varying(4)", maxLength: 4, nullable: true),
                    RetailSaleId = table.Column<int>(type: "integer", nullable: true),
                    Note = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    TenantId = table.Column<int>(type: "integer", nullable: false),
                    OutletId = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    CreatedBy = table.Column<string>(type: "text", nullable: true),
                    UpdatedBy = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RetailKhataEntries", x => x.Id);
                    table.ForeignKey(
                        name: "FK_RetailKhataEntries_RetailCustomers_RetailCustomerId",
                        column: x => x.RetailCustomerId,
                        principalSchema: "retail",
                        principalTable: "RetailCustomers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                    table.ForeignKey(
                        name: "FK_RetailKhataEntries_RetailSales_RetailSaleId",
                        column: x => x.RetailSaleId,
                        principalSchema: "retail",
                        principalTable: "RetailSales",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_RetailSales_RetailCustomerId",
                schema: "retail",
                table: "RetailSales",
                column: "RetailCustomerId");

            migrationBuilder.CreateIndex(
                name: "IX_RetailCustomers_TenantId_Name",
                schema: "retail",
                table: "RetailCustomers",
                columns: new[] { "TenantId", "Name" });

            migrationBuilder.CreateIndex(
                name: "IX_RetailCustomers_TenantId_Phone",
                schema: "retail",
                table: "RetailCustomers",
                columns: new[] { "TenantId", "Phone" },
                unique: true,
                filter: "\"Phone\" IS NOT NULL");

            migrationBuilder.CreateIndex(
                name: "IX_RetailKhataEntries_RetailCustomerId",
                schema: "retail",
                table: "RetailKhataEntries",
                column: "RetailCustomerId");

            migrationBuilder.CreateIndex(
                name: "IX_RetailKhataEntries_RetailSaleId",
                schema: "retail",
                table: "RetailKhataEntries",
                column: "RetailSaleId");

            migrationBuilder.AddForeignKey(
                name: "FK_RetailSales_RetailCustomers_RetailCustomerId",
                schema: "retail",
                table: "RetailSales",
                column: "RetailCustomerId",
                principalSchema: "retail",
                principalTable: "RetailCustomers",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_RetailSales_RetailCustomers_RetailCustomerId",
                schema: "retail",
                table: "RetailSales");

            migrationBuilder.DropTable(
                name: "RetailKhataEntries",
                schema: "retail");

            migrationBuilder.DropTable(
                name: "RetailCustomers",
                schema: "retail");

            migrationBuilder.DropIndex(
                name: "IX_RetailSales_RetailCustomerId",
                schema: "retail",
                table: "RetailSales");

            migrationBuilder.DropColumn(
                name: "Khata",
                schema: "retail",
                table: "RetailSales");

            migrationBuilder.DropColumn(
                name: "RetailCustomerId",
                schema: "retail",
                table: "RetailSales");

            migrationBuilder.AlterColumn<string>(
                name: "Refund",
                schema: "retail",
                table: "RetailReturns",
                type: "character varying(4)",
                maxLength: 4,
                nullable: false,
                oldClrType: typeof(string),
                oldType: "character varying(5)",
                oldMaxLength: 5);
        }
    }
}
