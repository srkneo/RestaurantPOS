# Billing (`Modules/Billing`)

- **What it does**: POS billing (`POST /api/orders/{id}/bill`), payments (cash, UPI, loyalty points), credit notes and voids, cashier shifts and day close (Z report), sales/GST/Tally exports, sales analysis (`/api/reports/analysis`), expenses, tips, manager approvals and guest feedback/public bill links.
- **Main flow**: `BillEndpoints.cs` validates roles/inputs and delegates to `BillService.cs` inside a DB transaction; `BillCalculator.cs` computes tax/round-off/totals; `DayCloseService.cs` builds shifts and Z report; `SalesAnalysis.cs` aggregates up to 731 days via DB `GroupBy`; `ApprovalEndpoints.cs` / `CreditNoteService.cs` handle credit notes and refunds.
- **Rules**:
  - Money is `decimal`, rounded with `BillCalculator.Paise(x)`. Never trust client totals.
  - Paid bills cannot be edited; void or issue a credit note instead.
  - GST1b1: `GstReports.cs` - `GET /api/reports/gst?from&to` (tax by rate, B2B bills with a customer GSTIN, B2C by rate, credit notes of GST bills in the period they are issued, net, outside-GST and composition totals, invoice and credit note series), `GET /api/reports/gstr1.json?month=YYYY-MM` (GST offline tool layout: b2b, b2cs net of B2C credit notes, cdnr, hsn with SAC 996331, nil with outside-GST sales, doc_issue; needs the outlet GSTIN) and `GET /api/reports/gstr1.csv?month=YYYY-MM` for the accountant. Manager/admin only, read-only. Nothing deletes bills or credit notes (GST: keep 72 months). Aggregator orders come with ONL4.
  - GST1b2: Reports page GST section `admin/GstReportSection.jsx` (loads `GET /api/reports/gst` for the from/to of the sales report shown, summary, by rate, B2C by rate, B2B, credit notes, bill series; GSTR-1 month picker with links to `gstr1.json` (only with an outlet GSTIN) and `gstr1.csv`); the shared table is `admin/ReportTable.jsx`.
  - GST1c: screens only. `print/BillReceipt.jsx` prints `print.signatureNote` on Regular and Composition bills; `components/billShare.js` adds the bill kind, outlet GSTIN and FSSAI, date (`billDateTime`), taxable value and CGST/SGST per rate (Regular), round-off and the tax note to the WhatsApp text; `print/DayReport.jsx` shows `creditCgst`/`creditSgst` and Net GST when credit notes carried GST. No legal-name field: the restaurant name prints as the trade name.
  - BILL1a1: `Bill.CashierName` (display name of who made the bill, `CreateBill(..., cashierName)` from the `display_name` claim) and `Bill.WaiterName` (dine-in `KitchenOrder.TakenBy`, none for QR orders), both cut to 100 characters and null when empty; `BillLine.Options` keeps the dish extras/add-on choices of the order item (ItemName still holds dish + options). Bill API: `cashierName`, `waiterName`, `lines[].options`. The receipt layout comes in BILL1a2.
  - BILL1a2: screens only. `print/BillReceipt.jsx` prints `cashierName`/`waiterName` rows, the dish name without its options (`lineParts` in `print/printText.js` cuts the ` + options` suffix of `itemName`) with each option on its own `receipt-option` row, `Total qty` (`totalQty`, sum of line quantities), one `Paid by <method>` row per payment (`paidLabel`: Waived keeps its words, an old Card row prints only Paid) and `You saved` when `discount` > 0. Direct printers and the WhatsApp bill page render the same component (raster), so no ESC/POS text change. Loyalty points on the bill come in BILL1a3 (needs the points earned kept on the bill).
  - BILL1a3: `Bill.PointsEarned` and `Bill.PointsBalance` (nullable ints, migration BILL1a3BillLoyaltyPoints) are set by `LoyaltyRules.EarnAsync` when a loyalty guest's bill becomes paid: the points this bill earned (0 when paid only with points) and the guest's points right after it. Null when there is no loyalty guest, loyalty is off or the business has no loyalty capability. Bill API: `pointsEarned`, `pointsBalance`; `print/BillReceipt.jsx` prints `print.points` (Points earned: N, balance: M) under You saved when `pointsBalance` is set. A void or credit note does not change them (the reprint matches the original; the VOID mark shows).
  - BILL1b1: `Outlet.ReceiptHeader` (store profile `receiptHeader`, at most 2 lines of 48 characters, blank lines dropped; left out = keep, blank = clear) is copied to `Bill.Header` (API `store.header`, migration BILL1b1ReceiptHeader). Billing settings `logoOnBill` / `billQrOnBill` (OutletSettings, off by default, left out = keep); `/api/print-settings` gives `logoOnBill` only when a logo is uploaded. `GET /api/bills/{id}/bill-qr.svg?origin=` (cashier, manager, owner) is a QR of the signed `/bill/<token>` link, 404 when off or not this outlet. Public bill: `logoUrl` and `/api/public/bill/{token}/logo` when the logo prints on bills. Screens come in BILL1b2.
  - BILL1b2: screens only. Store page `Bill header (under the address)` box (textarea `store-receiptHeader`, 2 rows; `receiptHeader` is sent only when the server gave it, the server's 2 x 48 message shows under the box; empty clears). Billing settings switches `Print the logo on bills` / `Print a QR for the bill on WhatsApp` (`logoOnBill` / `billQrOnBill`, shown and sent only when the server gave them). `print/BillReceipt.jsx` props `logoUrl` (img `receipt-logo` above the business name, grayscale, at most 48 mm wide) and `billQrUrl` (QR with `print.billQr` above the thanks line), and `store.header` under the address (`receipt-header-text`, white-space pre-line). PrintBillPage and directPrint pass `/api/store/logo` when print-settings `logoOnBill`, and `/api/bills/{id}/bill-qr.svg?origin=<this site>` when `billQrOnBill` and the bill is not void; the public bill page passes `logoUrl` from `/api/public/bill/{token}` (no bill QR there). Paper size and bill language per device and the 58 mm compact layout come in BILL1b3. (BILL1b2a: same branch again, only to open the PR; the first PR title was longer than GitHub's 256 characters. BILL1b2b: the BILL1b2a push failed, pushed again.)
  - GST1a3a: billing setting `SpecifiedPremises` (Regular tax mode only, cleared when the mode changes) puts `BillService.SpecifiedPremisesNote` on GST bills; dishes with `MenuItem.OutsideGst` (alcohol, state VAT) are billed on their own bill: tax mode None, no GSTIN, `OutsideGstNote`; at a GST outlet they cannot share a bill with GST dishes (`MixedGstMessage`, checked in `CreateBill` and `RefreshUnpaid`); No GST outlets bill them together. The bill note comes from `BillService.TaxNoteOf`.
  - GST1a3b/GST1a3c: Billing settings shows the Specified premises switch only with Regular GST (`admin/BillingSettingsPage.jsx`); the Menu page starts new dishes at 18% there, has the Outside GST tick and an Outside GST tag in the list (`admin/MenuPage.jsx`); the bill window shows `MixedGstMessage` as `bill.mixedGst` in the cashier's language (`components/BillDialog.jsx`, `MIXED_GST_MESSAGE` must match the server text). Menu sync (`SyncItem.OutsideGst` in `MenuSyncServer.cs`, copied in `MenuSyncApplier`) carries the flag to the shop PC; `SpecifiedPremises` travels in the synced outlet settings.
  - GST1a2: the bill window's Customer GST details form (`components/BuyerGstForm.jsx`) calls the GST1a1 endpoint; it opens by itself when `needsBuyerDetails` is true and is hidden on paid bills. The printed bill (`print/BillReceipt.jsx`) and the WhatsApp bill (`components/billShare.js`) show Billed to with name, address, customer GSTIN and SAC.
  - GST1a1: customer GST details (`PUT /api/bills/{id}/buyer`: BuyerGstin, CustomerName, BuyerAddress) only on unpaid bills; SAC 996331 is shown when a customer GSTIN is set; a GST bill with taxable value of Rs 50,000 or more takes no payment until the customer's name and address are on it (`BillService.NeedsBuyerDetails`).
  - Business date uses `BillService.Today()` / `BusinessClock`; filter queries by `_db.CurrentOutletId`.
  - Check `Capabilities.Loyalty` / `Capabilities.Tips` / `Capabilities.Feedback` where applicable.
- **Test skeleton**:
```csharp
public class MyBillingTests : IClassFixture<WebApplicationFactory<Program>> {
    private readonly WebApplicationFactory<Program> _factory;
    public MyBillingTests(WebApplicationFactory<Program> f) => _factory = f;
    private Setup Build() {
        var dbName = Guid.NewGuid().ToString();
        var f = _factory.WithWebHostBuilder(b => b.ConfigureServices(s => {
            s.RemoveAll(typeof(DbContextOptions<AppDbContext>));
            s.RemoveAll(typeof(IDbContextOptionsConfiguration<AppDbContext>));
            s.AddDbContext<AppDbContext>(o => o.UseInMemoryDatabase(dbName));
            s.AddAuthentication("Test").AddScheme<AuthenticationSchemeOptions, TestAuthHandler>("Test", _ => { });
            s.PostConfigure<AuthenticationOptions>(o => { o.DefaultScheme = o.DefaultAuthenticateScheme = o.DefaultChallengeScheme = "Test"; });
        }));
        using var scope = f.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var outlet = db.Outlets.Single(o => o.Id == 1);
        outlet.BusinessDayStartHour = TestBusinessDay.SafeStartHour(outlet.TimeZone, DateTime.UtcNow);
        db.SaveChanges();
        return new Setup(f);
    }
    private static HttpClient As(WebApplicationFactory<Program> f, string role, string tenant = "1") {
        var c = f.CreateClient(); c.DefaultRequestHeaders.Add("X-Test-Role", role); c.DefaultRequestHeaders.Add("X-Test-Tenant", tenant); return c;
    }
}
```
- **Common mistakes**:
  - Forgetting `TestBusinessDay.SafeStartHour` makes "today" tests fail at 04:00 IST.
  - `StockReturnTests` / `LoyaltyOnBillsCapabilityTests` expect loyalty/stock reversals inside the credit note save.
  - Adding data for another tenant without setting `db.CurrentTenantId = otherTenantId` saves it under tenant 1.
  - ADV1a: `BillService.CreateBill` ends with `AdvanceService.UseOnBill`, and `AddPayment(..., fromAdvance: true)` is the only way an `Advance` payment is made. An advance order makes its kitchen order only when released (the `ClientOrderId` stops a second one); tests call `AdvanceService.ReleaseDue(scopes, now)` with a chosen time instead of waiting for the worker.
