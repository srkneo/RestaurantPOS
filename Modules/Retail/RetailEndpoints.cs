using Microsoft.AspNetCore.Routing;

namespace POSSystem.Retail
{
    // RTL01: every endpoint of the grocery billing module, mapped from Program.cs in one call.
    public static class RetailEndpoints
    {
        public static IEndpointRouteBuilder MapRetailEndpoints(this IEndpointRouteBuilder app)
        {
            app.MapRetailProductEndpoints();
            app.MapRetailSaleEndpoints();
            app.MapRetailPaymentFixEndpoints();
            app.MapRetailStoreEndpoints();
            app.MapRetailPublicBillEndpoints();
            app.MapRetailKhataReminderEndpoints();
            app.MapRetailBillPhotoEndpoints();
            app.MapRetailCatalogEndpoints();
            app.MapRetailCatalogImportEndpoints();
            app.MapRetailStockEndpoints();
            app.MapRetailPurchaseEndpoints();
            app.MapRetailPurchaseOrderEndpoints();
            app.MapRetailStockTakeEndpoints();
            app.MapRetailWastageEndpoints();
            app.MapRetailBatchEndpoints();
            app.MapRetailReturnEndpoints();
            app.MapRetailCreditNoteEndpoints();
            app.MapRetailKhataEndpoints();
            app.MapRetailReportEndpoints();
            app.MapRetailOfferEndpoints();
            app.MapRetailShiftEndpoints();
            app.MapRetailSettingsEndpoints();
            app.MapRetailVoidEndpoints();
            app.MapRetailScaleEndpoints();
            app.MapRetailPriceRuleEndpoints();
            app.MapRetailStarterEndpoints();
            app.MapRetailPriceSheetEndpoints();
            app.MapRetailProductImportEndpoints();
            return app;
        }
    }
}
