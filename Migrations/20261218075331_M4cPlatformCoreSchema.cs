using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class M4cPlatformCoreSchema : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "core");

            migrationBuilder.EnsureSchema(
                name: "platform");

            migrationBuilder.RenameTable(
                name: "Tenants",
                newName: "Tenants",
                newSchema: "core");

            migrationBuilder.RenameTable(
                name: "TenantPayments",
                newName: "TenantPayments",
                newSchema: "platform");

            migrationBuilder.RenameTable(
                name: "SupportSettings",
                newName: "SupportSettings",
                newSchema: "platform");

            migrationBuilder.RenameTable(
                name: "ShopLicences",
                newName: "ShopLicences",
                newSchema: "platform");

            migrationBuilder.RenameTable(
                name: "SecurityEvents",
                newName: "SecurityEvents",
                newSchema: "core");

            migrationBuilder.RenameTable(
                name: "Outlets",
                newName: "Outlets",
                newSchema: "core");

            migrationBuilder.RenameTable(
                name: "OutletLogos",
                newName: "OutletLogos",
                newSchema: "core");

            migrationBuilder.RenameTable(
                name: "LicenceRecords",
                newName: "LicenceRecords",
                newSchema: "platform");

            migrationBuilder.RenameTable(
                name: "IntegrationMessages",
                newName: "IntegrationMessages",
                newSchema: "core");

            migrationBuilder.RenameTable(
                name: "AuditLogs",
                newName: "AuditLogs",
                newSchema: "core");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameTable(
                name: "Tenants",
                schema: "core",
                newName: "Tenants");

            migrationBuilder.RenameTable(
                name: "TenantPayments",
                schema: "platform",
                newName: "TenantPayments");

            migrationBuilder.RenameTable(
                name: "SupportSettings",
                schema: "platform",
                newName: "SupportSettings");

            migrationBuilder.RenameTable(
                name: "ShopLicences",
                schema: "platform",
                newName: "ShopLicences");

            migrationBuilder.RenameTable(
                name: "SecurityEvents",
                schema: "core",
                newName: "SecurityEvents");

            migrationBuilder.RenameTable(
                name: "Outlets",
                schema: "core",
                newName: "Outlets");

            migrationBuilder.RenameTable(
                name: "OutletLogos",
                schema: "core",
                newName: "OutletLogos");

            migrationBuilder.RenameTable(
                name: "LicenceRecords",
                schema: "platform",
                newName: "LicenceRecords");

            migrationBuilder.RenameTable(
                name: "IntegrationMessages",
                schema: "core",
                newName: "IntegrationMessages");

            migrationBuilder.RenameTable(
                name: "AuditLogs",
                schema: "core",
                newName: "AuditLogs");
        }
    }
}
