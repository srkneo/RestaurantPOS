using System.Collections.Generic;
using System.Linq;
using Microsoft.EntityFrameworkCore;

namespace POSSystem.Data
{
    // M4 (docs/schema-plan.md): each module's tables live in a PostgreSQL schema of their own.
    // Only the schema changes; table names stay. A table not listed here stays in public.
    public partial class AppDbContext
    {
        public static readonly IReadOnlyList<(string Schema, string[] Tables)> TableSchemas = new List<(string Schema, string[] Tables)>
        {
            // TESTS1: results of the manual tests, in their own schema (no move needed). Platform-wide.
            ("tests", new[] { "ManualTestResults" }),
            // HELP1c: the Help box starts in its own schema (no move needed). Platform-wide.
            ("help", new[] { "HelpAnswers", "HelpQuestions", "HelpAiSetups", "HelpAiUses", "HelpChanges" }),
            ("loyalty", new[] { "Customers", "LoyaltyMoves" }),
            ("stock", new[] { "StockItems", "StockMoves", "StockLinks", "RecipeLines" }),
            ("platform", new[] { "ShopLicences", "LicenceRecords", "SupportSettings", "TenantPayments" }),
            // FEED1, SELF1: feedback about the software, and what shop PCs paid.
            ("service", new[] { "SoftwareFeedbacks", "ShopLicencePayments", "PhoneBills", "PlaySetups", "PlayPayments" }),
            ("core", new[] { "Tenants", "Outlets", "OutletLogos", "AuditLogs", "SecurityEvents", "IntegrationMessages" }),
            ("menu", new[] { "MenuCategories", "MenuItems", "ItemVariants", "ItemAddOns", "AddOnGroups", "AddOnChoices", "AddOnChoiceSizePrices", "MenuItemAddOnGroups", "MenuItemPhotos", "ComboParts", "KitchenStations", "MenuCards", "MenuCardCategories" }),
            ("restaurant", new[] { "KitchenOrders", "OrderItems", "OrderCounters", "RestaurantTables", "Reservations" }),
            ("billing", new[] { "Bills", "BillLines", "BillPayments", "BillCounters", "CreditNotes", "CreditNoteCounters", "Expenses", "PaymentChanges", "CashShifts", "CashMovements", "Tips", "GuestFeedbacks", "Coupons", "CustomerGroups", "AdvanceOrders", "AdvancePayments" }),
            // RTL01: grocery billing starts in its own schema (no move needed).
            ("retail", new[] { "RetailProducts", "RetailBarcodes", "RetailSales", "RetailSaleLines", "RetailDiscounts", "RetailStockMoves", "RetailPurchases", "RetailPurchaseLines", "RetailReturns", "RetailReturnLines", "RetailCustomers", "RetailKhataEntries", "RetailOffers", "RetailShifts", "RetailSettings", "RetailVoids", "RetailPriceRules", "RetailPurchaseOrders", "RetailPurchaseOrderLines", "RetailStockTakes", "RetailStockTakeCounts", "RetailBatches", "RetailCashMoves" }),
            // RTL05b: the shared product catalog, platform-wide (no tenant id).
            ("catalog", new[] { "CatalogItems", "CatalogSuggestions" }),
        };

        // Runs after every Configure... method, so no later ToTable call can reset a schema.
        private static void ConfigureSchemas(ModelBuilder modelBuilder)
        {
            var schemaOf = TableSchemas.SelectMany(s => s.Tables.Select(t => (Table: t, s.Schema))).ToDictionary(x => x.Table, x => x.Schema);
            foreach (var entity in modelBuilder.Model.GetEntityTypes())
            {
                var table = entity.GetTableName();
                if (table != null && schemaOf.TryGetValue(table, out var schema))
                    entity.SetSchema(schema);
            }
        }
    }
}
