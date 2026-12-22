using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddRetailShifts : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "RetailShiftId",
                schema: "retail",
                table: "RetailSales",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "RetailShiftId",
                schema: "retail",
                table: "RetailReturns",
                type: "integer",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "RetailShiftId",
                schema: "retail",
                table: "RetailKhataEntries",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "RetailSettings",
                schema: "retail",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    ShiftsRequired = table.Column<bool>(type: "boolean", nullable: false),
                    TenantId = table.Column<int>(type: "integer", nullable: false),
                    OutletId = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    CreatedBy = table.Column<string>(type: "text", nullable: true),
                    UpdatedBy = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RetailSettings", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "RetailShifts",
                schema: "retail",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    UserId = table.Column<string>(type: "character varying(450)", maxLength: 450, nullable: false),
                    UserName = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    OpenedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    OpeningCash = table.Column<decimal>(type: "numeric(12,2)", precision: 12, scale: 2, nullable: false),
                    ClosedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    ClosedBy = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                    ExpectedCash = table.Column<decimal>(type: "numeric(12,2)", precision: 12, scale: 2, nullable: true),
                    CountedCash = table.Column<decimal>(type: "numeric(12,2)", precision: 12, scale: 2, nullable: true),
                    Difference = table.Column<decimal>(type: "numeric(12,2)", precision: 12, scale: 2, nullable: true),
                    Counts = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    CloseNote = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                    TenantId = table.Column<int>(type: "integer", nullable: false),
                    OutletId = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    CreatedBy = table.Column<string>(type: "text", nullable: true),
                    UpdatedBy = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RetailShifts", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_RetailSales_RetailShiftId",
                schema: "retail",
                table: "RetailSales",
                column: "RetailShiftId");

            migrationBuilder.CreateIndex(
                name: "IX_RetailReturns_RetailShiftId",
                schema: "retail",
                table: "RetailReturns",
                column: "RetailShiftId");

            migrationBuilder.CreateIndex(
                name: "IX_RetailKhataEntries_RetailShiftId",
                schema: "retail",
                table: "RetailKhataEntries",
                column: "RetailShiftId");

            migrationBuilder.CreateIndex(
                name: "IX_RetailSettings_TenantId_OutletId",
                schema: "retail",
                table: "RetailSettings",
                columns: new[] { "TenantId", "OutletId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_RetailShifts_TenantId_OutletId_OpenedAt",
                schema: "retail",
                table: "RetailShifts",
                columns: new[] { "TenantId", "OutletId", "OpenedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_RetailShifts_TenantId_OutletId_UserId",
                schema: "retail",
                table: "RetailShifts",
                columns: new[] { "TenantId", "OutletId", "UserId" },
                unique: true,
                filter: "\"ClosedAt\" IS NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "RetailSettings",
                schema: "retail");

            migrationBuilder.DropTable(
                name: "RetailShifts",
                schema: "retail");

            migrationBuilder.DropIndex(
                name: "IX_RetailSales_RetailShiftId",
                schema: "retail",
                table: "RetailSales");

            migrationBuilder.DropIndex(
                name: "IX_RetailReturns_RetailShiftId",
                schema: "retail",
                table: "RetailReturns");

            migrationBuilder.DropIndex(
                name: "IX_RetailKhataEntries_RetailShiftId",
                schema: "retail",
                table: "RetailKhataEntries");

            migrationBuilder.DropColumn(
                name: "RetailShiftId",
                schema: "retail",
                table: "RetailSales");

            migrationBuilder.DropColumn(
                name: "RetailShiftId",
                schema: "retail",
                table: "RetailReturns");

            migrationBuilder.DropColumn(
                name: "RetailShiftId",
                schema: "retail",
                table: "RetailKhataEntries");
        }
    }
}
