using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace RestaurantPOS.Migrations
{
    /// <inheritdoc />
    public partial class M4eBillingSchema : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.EnsureSchema(
                name: "billing");

            migrationBuilder.RenameTable(
                name: "Tips",
                newName: "Tips",
                newSchema: "billing");

            migrationBuilder.RenameTable(
                name: "GuestFeedbacks",
                newName: "GuestFeedbacks",
                newSchema: "billing");

            migrationBuilder.RenameTable(
                name: "Expenses",
                newName: "Expenses",
                newSchema: "billing");

            migrationBuilder.RenameTable(
                name: "CustomerGroups",
                newName: "CustomerGroups",
                newSchema: "billing");

            migrationBuilder.RenameTable(
                name: "CreditNotes",
                newName: "CreditNotes",
                newSchema: "billing");

            migrationBuilder.RenameTable(
                name: "CreditNoteCounters",
                newName: "CreditNoteCounters",
                newSchema: "billing");

            migrationBuilder.RenameTable(
                name: "Coupons",
                newName: "Coupons",
                newSchema: "billing");

            migrationBuilder.RenameTable(
                name: "CashShifts",
                newName: "CashShifts",
                newSchema: "billing");

            migrationBuilder.RenameTable(
                name: "CashMovements",
                newName: "CashMovements",
                newSchema: "billing");

            migrationBuilder.RenameTable(
                name: "Bills",
                newName: "Bills",
                newSchema: "billing");

            migrationBuilder.RenameTable(
                name: "BillPayments",
                newName: "BillPayments",
                newSchema: "billing");

            migrationBuilder.RenameTable(
                name: "BillLines",
                newName: "BillLines",
                newSchema: "billing");

            migrationBuilder.RenameTable(
                name: "BillCounters",
                newName: "BillCounters",
                newSchema: "billing");

            migrationBuilder.RenameTable(
                name: "AdvancePayments",
                newName: "AdvancePayments",
                newSchema: "billing");

            migrationBuilder.RenameTable(
                name: "AdvanceOrders",
                newName: "AdvanceOrders",
                newSchema: "billing");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.RenameTable(
                name: "Tips",
                schema: "billing",
                newName: "Tips");

            migrationBuilder.RenameTable(
                name: "GuestFeedbacks",
                schema: "billing",
                newName: "GuestFeedbacks");

            migrationBuilder.RenameTable(
                name: "Expenses",
                schema: "billing",
                newName: "Expenses");

            migrationBuilder.RenameTable(
                name: "CustomerGroups",
                schema: "billing",
                newName: "CustomerGroups");

            migrationBuilder.RenameTable(
                name: "CreditNotes",
                schema: "billing",
                newName: "CreditNotes");

            migrationBuilder.RenameTable(
                name: "CreditNoteCounters",
                schema: "billing",
                newName: "CreditNoteCounters");

            migrationBuilder.RenameTable(
                name: "Coupons",
                schema: "billing",
                newName: "Coupons");

            migrationBuilder.RenameTable(
                name: "CashShifts",
                schema: "billing",
                newName: "CashShifts");

            migrationBuilder.RenameTable(
                name: "CashMovements",
                schema: "billing",
                newName: "CashMovements");

            migrationBuilder.RenameTable(
                name: "Bills",
                schema: "billing",
                newName: "Bills");

            migrationBuilder.RenameTable(
                name: "BillPayments",
                schema: "billing",
                newName: "BillPayments");

            migrationBuilder.RenameTable(
                name: "BillLines",
                schema: "billing",
                newName: "BillLines");

            migrationBuilder.RenameTable(
                name: "BillCounters",
                schema: "billing",
                newName: "BillCounters");

            migrationBuilder.RenameTable(
                name: "AdvancePayments",
                schema: "billing",
                newName: "AdvancePayments");

            migrationBuilder.RenameTable(
                name: "AdvanceOrders",
                schema: "billing",
                newName: "AdvanceOrders");
        }
    }
}
