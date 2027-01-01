using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class AddPhoneBills : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "PhoneBills",
                schema: "service",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    LicenceId = table.Column<int>(type: "integer", nullable: false),
                    Token = table.Column<string>(type: "character varying(33)", maxLength: 33, nullable: false),
                    Body = table.Column<string>(type: "text", nullable: false),
                    PaperWidth = table.Column<int>(type: "integer", nullable: false),
                    PrintLanguage = table.Column<string>(type: "character varying(5)", maxLength: 5, nullable: false),
                    Feedback = table.Column<bool>(type: "boolean", nullable: false),
                    Rating = table.Column<int>(type: "integer", nullable: true),
                    Comment = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                    RatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PhoneBills", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_PhoneBills_CreatedAt",
                schema: "service",
                table: "PhoneBills",
                column: "CreatedAt");

            migrationBuilder.CreateIndex(
                name: "IX_PhoneBills_LicenceId_RatedAt",
                schema: "service",
                table: "PhoneBills",
                columns: new[] { "LicenceId", "RatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_PhoneBills_Token",
                schema: "service",
                table: "PhoneBills",
                column: "Token",
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "PhoneBills",
                schema: "service");
        }
    }
}
