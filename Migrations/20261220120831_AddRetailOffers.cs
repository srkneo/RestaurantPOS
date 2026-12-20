using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddRetailOffers : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "OfferName",
                schema: "retail",
                table: "RetailSaleLines",
                type: "character varying(60)",
                maxLength: 60,
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "OfferSaving",
                schema: "retail",
                table: "RetailSaleLines",
                type: "numeric(12,2)",
                precision: 12,
                scale: 2,
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.CreateTable(
                name: "RetailOffers",
                schema: "retail",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    Name = table.Column<string>(type: "character varying(60)", maxLength: 60, nullable: false),
                    Kind = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    RetailProductId = table.Column<int>(type: "integer", nullable: false),
                    Buy = table.Column<int>(type: "integer", nullable: false),
                    Free = table.Column<int>(type: "integer", nullable: false),
                    Price = table.Column<decimal>(type: "numeric(12,2)", precision: 12, scale: 2, nullable: true),
                    IsActive = table.Column<bool>(type: "boolean", nullable: false),
                    TenantId = table.Column<int>(type: "integer", nullable: false),
                    OutletId = table.Column<int>(type: "integer", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    CreatedBy = table.Column<string>(type: "text", nullable: true),
                    UpdatedBy = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_RetailOffers", x => x.Id);
                    table.ForeignKey(
                        name: "FK_RetailOffers_RetailProducts_RetailProductId",
                        column: x => x.RetailProductId,
                        principalSchema: "retail",
                        principalTable: "RetailProducts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_RetailOffers_RetailProductId",
                schema: "retail",
                table: "RetailOffers",
                column: "RetailProductId");

            migrationBuilder.CreateIndex(
                name: "IX_RetailOffers_TenantId_RetailProductId_IsActive",
                schema: "retail",
                table: "RetailOffers",
                columns: new[] { "TenantId", "RetailProductId", "IsActive" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "RetailOffers",
                schema: "retail");

            migrationBuilder.DropColumn(
                name: "OfferName",
                schema: "retail",
                table: "RetailSaleLines");

            migrationBuilder.DropColumn(
                name: "OfferSaving",
                schema: "retail",
                table: "RetailSaleLines");
        }
    }
}
