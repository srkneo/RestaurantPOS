# Module map

Where each feature lives across `Modules/`, `Shared/` and `ClientApp/`, kept in sync with `docs/module-map.json` by `ModuleMapTests` for bug locating (`scripts/fix-bug.ps1`). Update this map and `docs/module-map.json` in the same PR when adding a module or moving files.

## Billing

- **Purpose**: Bills, payments (cash/UPI/points), credit notes, voids, shifts, day close (Z report), sales/GST/Tally exports, expenses, tips, manager approvals and guest feedback.
- **Namespaces**: `POSSystem.Billing`, `POSSystem.Models` (`Modules/Billing/NOTES.md`).
- **API paths**: `/api/bills`, `/api/credit-notes`, `/api/shifts`, `/api/reports`, `/api/expenses`, `/api/tips`, `/api/approvals`, `/api/feedback`, `/api/public/bill`, `/api/review-qr.svg`, `/api/print-settings`, `/api/admin/billing-settings`, `/api/admin/approval-rules`, `/api/admin/discount-limit`, `/api/admin/feedback`, `/api/admin/feedback.csv`, `/api/admin/feedback-setting`, `/api/admin/review-link`.
- **Main files**: `Modules/Billing/BillService.cs`, `DayCloseService.cs`, `GuestFeedback.cs`, `BillEndpoints.cs`, `SalesReports.cs`, `Tips.cs`, `Complimentary.cs` (COMP1a free dishes), `BuyOneGetOne.cs` (BOGO1a offer), `BillShares.cs` (SPLIT2a split the amount due: `GET /api/bills/{id}/shares`), `CategoryDiscount.cs` (CATD1a discount on one category), `Offers.cs` (CPN1a1 coupon codes and customer groups: `/api/offers`, needs `Capabilities.Offers`), `OfferDiscounts.cs` (CPN1a2 coupon or group discount on a bill, use counted on pay and given back on void), `Dues.cs` (DUE1a pay later: `/api/dues` and `POST /api/bills/{id}/due`, needs `Capabilities.Due`), `GuestReport.cs` (GUEST1a `/api/reports/guests`: guests and spend per guest), `CustomerHistory.cs` (CUST1a a loyalty guest's visits, average bill, top dishes, last 30 days' orders and reorder at today's prices), `AdvanceOrder.cs` and `AdvanceOrders.cs` (ADV1a advance orders: `/api/advance-orders`, the release job `AdvanceReleaseWorker`, the advance added to the bill as an `Advance` payment; needs `Capabilities.AdvanceOrders`).
- **Screens**: `BillDialog.jsx` (coupon and group discount `BillOffers.jsx` CPN1b2, category discount `categoryDiscount.js` CATD1b, with `SplitSharesPanel.jsx` SPLIT2b), `CreditNoteForm.jsx`, `DayClosePage.jsx` (`/day-close`), `DayReportPage.jsx` (`/reports/day`), `ReportsPage.jsx` (`/admin/reports`), `ExpensesPage.jsx` (`/expenses`), `BillingSettingsPage.jsx` (`/admin/billing`), `OffersPage.jsx` (`/admin/offers`, CPN1b1 coupons and customer groups), `FeedbackListPage.jsx` (`/admin/feedback`), `FeedbackPage.jsx` (`/feedback/:token`), `PublicBillPage.jsx` (`/bill/:token`), `print/BillReceipt.jsx` (`/print/bill/:id`), `print/DayReport.jsx` (`/print/day`), `DueSection.jsx` and `DuePanel.jsx` (DUE1b Due button in the bill window), `DuesPage.jsx` (`/dues`, DUE1b collect dues), `DueSettingsCard.jsx` (DUE1b owner settings in Billing settings), `SettleDialog.jsx` (SETTLE1 quick settle from Table view and the Orders page for delivery), `GuestsField.jsx` (GUEST1b Guests box on the POS for a new dine-in order), `admin/GuestReportSection.jsx` (GUEST1b Guests section of the Reports page), `AdvanceOrderButton.jsx` and `AdvanceTodayChip.jsx` (ADV1b advance order on the POS), `AdvanceOrdersTab.jsx` (ADV1b Advance orders tab, `/orders?view=advance`), `AdvanceSettingsCard.jsx` (ADV1b owner settings in Billing settings).
- **Tests**: `BillApiTests.cs`, `BillPaymentTests.cs`, `DayCloseTests.cs`, `ApprovalAndCreditNoteTests.cs`, `ExpenseTests.cs`, `TipTests.cs`, `SalesReportTests.cs`, `GuestFeedbackTests.cs`, `PublicBillTests.cs`; Vitest `BillDialog.test.jsx`, `DayClosePage.test.jsx`, `DayReportPage.test.jsx`, `ReportsPage.test.jsx`; Playwright `bills-19.spec.ts`, `zr1-day-report-menu.spec.ts`.
- **Keywords**: bill, invoice, payment, pay, upi, gst, cgst, sgst, tax, credit note, refund, void, day close, z report, day report, report, total, round off, discount, receipt, shift, cash, expense, tip, tally, approval, feedback, whatsapp.
- **Watch out**:
  - Money is `decimal` rounded with `BillCalculator.Paise(x)`; paid bills are immutable (void or credit note only).
  - Business day comes from `BillService.Today()` / `BusinessClock`; day/shift/expense tests must call `TestBusinessDay.SafeStartHour(...)`.
  - Loyalty points earn/redeem and reverse via `LoyaltyRules` (`Modules/Loyalty/`) respecting `PlanCapabilities.Has`.

## Inventory

- **Purpose**: Stock items, manual adjustments, opening stock, recipes (portions deducted on sale), direct item-to-stock links and stock valuation reports.
- **Namespaces**: `POSSystem.Inventory` (`Modules/Inventory/NOTES.md`).
- **API paths**: `/api/stock`, `/api/menu/{id}/recipe`, `/api/menu/{id}/stock-link`.
- **Main files**: `Modules/Inventory/Stock.cs`, `Recipes.cs`, `StockLinkEndpoints.cs`, `StockLink.cs`.
- **Screens**: `StockPage.jsx` (`/stock`), `StockReportPage.jsx` (`/stock/report`), `RecipeDialog.jsx`, `StockLinkDialog.jsx`, `StockCreateDialog.jsx`.
- **Tests**: `StockTests.cs`, `StockCapabilityTests.cs`, `RecipeTests.cs`, `StockLinkTests.cs`, `StockReturnTests.cs`, `StockReportTests.cs`, `StockByWeightPostgresTests.cs`; Vitest `StockPage.test.jsx`, `RecipeDialog.test.jsx`, `StockLinkDialog.test.jsx`; Playwright `stock-24.spec.ts`, `st5c-stock-link.spec.ts`.
- **Keywords**: stock, recipe, recipes, inventory, ingredient, purchase, supplier, low stock, warn level, stock link, opening stock.
- **Watch out**:
  - Stock deductions on order completion happen inside `Shared/AppDbContext.Recipes.cs`; credit notes return stock in `Shared/AppDbContext.StockReturns.cs`.
  - All `/api/stock` routes require `Capabilities.Stock`; recipes require `Capabilities.Recipes`; an item cannot have both a recipe and a stock link (400).

## Loyalty

- **Purpose**: Loyalty guests, visit counts, points earning/redemption and forget-guest privacy erasure.
- **Namespaces**: `POSSystem.Loyalty` (`Modules/Loyalty/NOTES.md`).
- **API paths**: `/api/customers` (CUST1a: `GET /api/customers/{id}/history` and `/reorder?orderId=` are served from `Modules/Billing/CustomerHistory.cs`).
- **Main files**: `Modules/Loyalty/Loyalty.cs` (CUST1a guest details: email, birthday and anniversary day and month, no messages, favourite).
- **Screens**: `CustomersPage.jsx` (`/customers`, CUST1b email, birthday, anniversary, no messages, favourite), `LoyaltyPanel.jsx`, `CustomerCard.jsx` and `reorderCart.js` (CUST1b guest name, star, group, History and Reorder on the POS).
- **Tests**: `LoyaltyTests.cs`, `LoyaltyCapabilityTests.cs`, `LoyaltyOnBillsCapabilityTests.cs`, `LoyaltyRedeemTests.cs`, `LoyaltyNegativeTests.cs`; Vitest `CustomersPage.test.jsx`, `LoyaltyPanel.test.jsx`; Playwright `loyalty-26.spec.ts`, `loyalty-capability.spec.ts`.
- **Keywords**: loyalty, points, reward, rewards, redeem, customer, guest, guests.
- **Watch out**:
  - Whole `/api/customers` group requires `Capabilities.Loyalty`; `BillService` calls `LoyaltyRules` for earn/redeem/reverse inside the bill transaction.
  - Only managers and owners may forget a guest or edit loyalty settings.

## Menu

- **Purpose**: Categories, dishes, sell units (piece/kg/litre), favourites, combos, sizes/add-ons, kitchen stations, AI/file menu scan and CSV import.
- **Namespaces**: `POSSystem.Menu`, `POSSystem.Models`, `POSSystem.Repositories`, `POSSystem.Services`, `POSSystem.Interfaces` (`Modules/Menu/NOTES.md`).
- **API paths**: `/api/menuitems` (`?menuId=` MENU2a), `/api/menus`, `/api/admin/menu`, `/api/admin/menus`, `/api/stations`.
- **Main files**: `Modules/Menu/MenuScan.cs`, `MenuOptionsEndpoints.cs`, `MenuEndpoints.cs`, `MenuImportEndpoints.cs`, `Combos.cs`, `StationEndpoints.cs`, `MenuCards.cs` (MENU2a several menus).
- **Screens**: `MenuPage.jsx` (`/admin/menu`, with `MenusSection.jsx` MENU2b), `MenuScanPage.jsx` (`/admin/menu/scan`), for the offline Android app `OfflineMenuScan.cs` reads the photos, `MenuOptionsDialog.jsx`, `ComboDialog.jsx`, `ItemOptionsDialog.jsx`.
- **Tests**: `OrderAndMenuTests.cs`, `MenuOptionsTests.cs`, `ComboTests.cs`, `MenuFavoriteTests.cs`, `MenuImportTests.cs`, `StationTests.cs`; Vitest `MenuPage.test.jsx`, `ComboDialog.test.jsx`, `MenuOptionsDialog.test.jsx`; Playwright `menu-19.spec.ts`, `fav1-favourites.spec.ts`.
- **Keywords**: menu, dish, dishes, item, items, category, categories, favourite, favorite, combo, combos, size, extra, add-on, price, station, menu scan, sell by weight, portion.
- **Watch out**:
  - In-memory test DB has 0 menu items by default (only 10 tables are seeded): tests create categories and items explicitly.
  - Favourites cap at 24 per outlet; `IsFavorite` updates invalidate shop menu sync stamps.

## Orders

- **Purpose**: POS ordering, kitchen/token workflows, counter auto-complete, tables board, merge/split, table QR self-ordering and SignalR live updates.
- **Namespaces**: `POSSystem.Orders`, `POSSystem.Services`, `POSSystem.Models`, `POSSystem.Repositories`, `POSSystem.Dtos`, `POSSystem.Interfaces`, `POSSystem.Hubs` (`Modules/Orders/NOTES.md`).
- **API paths**: `/api/orders`, `/api/tables`, `/api/qr`, `/api/admin/tables`.
- **Main files**: `Modules/Orders/OrderService.cs` (MOVE1a `MoveItems`), `OpenItems.cs` (OPEN1a open items), `MergeSplit.cs`, `QrOrdering.cs`, `OrderEndpoints.cs` (`/api/orders/{id}/move-items`), `TableEndpoints.cs`, `TableBoard.cs`, `KitchenOrder.cs`, `Guests.cs` (GUEST1a number of guests rules and the AskGuests setting).
- **Screens**: `POSMenu.jsx` (`/pos`), `OrderHistory.jsx` (`/orders`), `KitchenDisplay.jsx` (`/kitchen`), `TokenDisplay.jsx` (`/tokens`), `WeightDialog.jsx`, `GuestOrderPage.jsx` (`/t/:token`), `TablesPage.jsx` (`/admin/tables`), `QrSheetPage.jsx` (`/admin/tables/qr`), `MoveItemsDialog.jsx` (MOVE1b move items).
- **Tests**: `OrderServiceTests.cs`, `OrderApiIntegrationTests.cs`, `MergeSplitTests.cs`, `MoveItemsTests.cs`, `TableTests.cs`, `TableCapabilityTests.cs`, `QrOrderingTests.cs`, `CounterOrderCompletionTests.cs`; Vitest `POSMenu.test.jsx`, `OrderHistory.test.jsx`, `KitchenDisplay.test.jsx`; Playwright `order-flow.spec.ts`, `orders.spec.ts`, `restaurant-smoke.spec.ts`.
- **Keywords**: order, orders, kot, kitchen, token, tokens, table, tables, takeaway, dine-in, qr, merge, split, running tab, food delivered, handed over, pos, weight, how much.
- **Watch out**:
  - For counter shops (neither `kitchen-screen` nor `tokens` capability), full bill payment completes the order (`Completed`) immediately and deducts stock.
  - Startup seeds tables 1–10; tests counting tables must clear seeded tables first in `Build()`.

## Platform

- **Purpose**: Multi-tenant onboarding, outlet types, capabilities registry/filter, plans, subscription claims/reminders, offline shop PC licences/leases, cloud menu sync, backups, settings, support login/day codes and audit queries.
- **Namespaces**: `POSSystem.Platform`, `POSSystem.Models` (`Modules/Platform/NOTES.md`).
- **API paths**: `/api/platform`, `/api/licence`, `/api/subscription`, `/api/signup`, `/api/me/capabilities`, `/api/about`, `/api/admin/audit`, `/api/admin/settings`, `/api/admin/store`, `/api/admin/menu/sync`, `/api/store`, `/api/auth/support-day-login`, `/api/auth/owner-reset`.
- **Main files**: `Modules/Platform/PlatformEndpoints.cs`, `MenuSyncShop.cs`, `Subscriptions.cs`, `LicenceService.cs`, `SubscriptionPayments.cs`, `LaunchOffer.cs` (LCH1a: first 10 self-signups at Rs 300 a month for a year), `Platform.cs`.
- **Screens**: `PlatformPage.jsx` (`/platform`), `PlatformSupportPage.jsx` (`/platform/support`), `ShopLicencesPage.jsx` (`/platform/licences`), `SettingsPage.jsx` (`/admin/settings`), `SetupPage.jsx` (`/admin/setup`), `StorePage.jsx` (`/admin/store`), `SubscriptionPage.jsx` (`/admin/subscription`), `LicencePage.jsx` (`/admin/licence`), `ActivityLogPage.jsx` (`/admin/activity`), `SignupPage.jsx` (`/signup`), `PricingPage.jsx` (`/pricing`), `FrontPage.jsx` (`/`).
- **Tests**: `PlatformTests.cs`, `PlatformFeaturesTests.cs`, `PlatformOutletTypeTests.cs`, `OutletTypesTests.cs`, `CapabilitiesTests.cs`, `CapabilityFilterTests.cs`, `CapabilityMatrixTests.cs`, `LicenceTests.cs`, `SubscriptionTests.cs`, `SubscriptionPaymentTests.cs`, `SettingsTests.cs`; Vitest `PlatformPage.test.jsx`, `SettingsPage.test.jsx`, `SubscriptionPage.test.jsx`; Playwright `platform-features.spec.ts`, `sub1-pay.spec.ts`.
- **Keywords**: platform, business, businesses, outlet, outlet type, licence, subscription, plan, support, support login, day code, demo, signup, trial, capability, feature, settings, shop pc, backup, activity log, audit, pricing, front page, menu sync.
- **Watch out**:
  - `CapabilityFilter.RequireCapability` checks tenant list, plan list AND shop PC lease; keep metadata + filter inside ONE convention.
  - Tests injecting a fake `IOtpSender` to log in as platform without OTP must return `Ready => false`.

## Reservations

- **Purpose**: Upcoming advance table/party bookings and booking status management behind `Capabilities.Reservations`.
- **Namespaces**: `POSSystem.Reservations` (`Modules/Reservations/NOTES.md`).
- **API paths**: `/api/reservations`.
- **Main files**: `Modules/Reservations/Reservations.cs`.
- **Screens**: `ReservationsPage.jsx` (`/reservations`).
- **Tests**: `ReservationTests.cs`, `ReservationCapabilityTests.cs`; Vitest `ReservationsPage.test.jsx`; Playwright `reserve-25.spec.ts`, `reservations-capability.spec.ts`.
- **Keywords**: reservation, reservations, booking, bookings, advance, pickup, party order.
- **Watch out**:
  - Entire `/api/reservations` group requires `Capabilities.Reservations`; POS table board ignores 403 on `/upcoming` when switched off.
  - All datetimes are stored/compared as UTC.

## Retail

- **Purpose**: Grocery and supermarket billing (D-Mart style), behind the `retail` capability: product master with several barcodes, MRP, HSN and GST (RTL01); scan-first billing comes next.
- **Product import** (IMP1): `/api/retail/products/import` adds new products from an Excel workbook or CSV: `Modules/Retail/RetailProductImport.cs`, `Modules/Retail/RetailSheetReader.cs`, screen `RetailImportPanel.jsx`, tests `RetailProductImportTests.cs`, e2e `imp1-product-import.spec.ts`. Headings are found by name; one bad row adds nothing; a product with a known name, short code or barcode is skipped, never changed; stock becomes a `count` move.
- **Namespaces**: `POSSystem.Retail` (`Modules/Retail/NOTES.md`).
- **API paths**: `/api/retail/products`, `/api/retail/sales`, `/api/retail/discounts`, `/api/retail/store`, `/api/catalog` (shared product catalog, RTL05b: `RetailCatalog.cs`, `RetailCatalogItem.cs`; bulk import `/api/catalog/import`, P6-06c: `RetailCatalogImport.cs`, script `scripts/catalog/off-india.mjs`), `/api/retail/stock` (stock ledger, RTL07a: `RetailStock.cs`, `RetailStockMove.cs`), `/api/retail/purchases` (purchase entry, RTL07b: `RetailPurchases.cs`, `RetailPurchase.cs`), `/api/retail/purchase-orders` (purchase orders and goods received against them, P7-01a: `RetailPurchaseOrders.cs`, `RetailPurchaseOrder.cs`), `/api/retail/stock-takes` (stock takes with handheld scanners, P7-02a: `RetailStockTakes.cs`, `RetailStockTake.cs`), `/api/retail/wastage` (goods written off by reason with their value at cost, CSV, P7-03a: `RetailWastage.cs`), `/api/retail/batches` (batches and expiry dates, oldest expiry sold first, expiry list and write-off, P7-04a: `RetailBatches.cs`, `RetailBatch.cs`), `/api/retail/returns` (returns from paid bills, RTL08a: `RetailReturns.cs`, `RetailReturn.cs`; credit notes with their own number, GST by line and a CSV, P7-05a: `RetailCreditNotes.cs`), `/api/retail/khata` (khata customers, payments and balances, RTL08b: `RetailKhataBook.cs`, `RetailKhata.cs`), `/api/retail/reports` (sales, GST CSV and stock value, RTL09a: `RetailReports.cs`), `/api/retail/offers` (offers on single products, RTL11a: `RetailOffers.cs`, `RetailOffer.cs`), `/api/retail/shifts` (cashier shifts with X and Z reports, P6-01a: `RetailShifts.cs`, `RetailShift.cs`), `/api/retail/settings` (counter settings per outlet, P6-01a: `RetailSettings.cs`), `/api/retail/voids` (items taken off and bills cleared, with the manager PIN, P6-02a: `RetailVoids.cs`, `RetailApprovals.cs`), `/api/retail/reports/cashiers` (bills, discounts, returns and removals by cashier, P6-02a), `/api/retail/store/upi-qr.svg` (UPI QR for the customer screen, P6-03a: `RetailStore.cs`), `/api/retail/products/scale` (weighing scale labels by PLU, P6-04a: `RetailScale.cs`), `/api/retail/price-rules` (owner price rules by product, category or brand, P6-05a: `RetailPriceRules.cs`, `RetailPriceRule.cs`), `/api/retail/starter` (starter products by group, P6-06a: `RetailStarter.cs`, `RetailStarterCatalog.cs`), `/api/retail/products/price-sheet` (price sheet CSV for Excel, P6-06a: `RetailPriceSheet.cs`), `/api/platform/tenants/{id}/grocery-demo` (grocery demo data, P6-06a).
- **Main files**: `Modules/Retail/RetailProduct.cs`, `Modules/Retail/RetailRules.cs`, `Modules/Retail/RetailProducts.cs`, `Modules/Retail/RetailEndpoints.cs`, `Modules/Retail/RetailSales.cs` (bills, hold, discounts), `Modules/Retail/RetailPricing.cs` (GST and HSN maths).
- **Screens**: `/retail/products` (`ClientApp/ClientApp/src/retail/RetailProductsPage.jsx`, Menu & stock > Grocery products, owner and manager; fills from the shared product list on scan, RTL05c); `/retail/billing` (`RetailBillingPage.jsx`, Grocery billing, cashier up; receipt `RetailReceipt.jsx`, maths `retailBill.js`); `/retail/discounts` (`RetailDiscountsPage.jsx`, Menu & stock > Grocery discounts, owner and manager); `/retail/stock` (`RetailStockPage.jsx`, Menu & stock > Grocery stock, owner and manager); `/retail/purchases` (`RetailPurchasesPage.jsx`, Menu & stock > Supplier bills, owner and manager); `/retail/purchase-orders` (`RetailPurchaseOrdersPage.jsx`, Menu & stock > Purchase orders, owner and manager, P7-01b); `/retail/returns` (`RetailReturnsPage.jsx`, Menu & stock > Returns, owner and manager; credit note view and print `RetailCreditNote.jsx`, helpers `retailCreditNotes.js`, credit notes CSV, P7-05b); `/retail/khata` (`RetailKhataPage.jsx`, Grocery billing > Khata, cashier up; add, edit and open only for owner and manager); `/retail/stock-take` (`RetailStockTakePage.jsx`, Grocery billing > Stock take, cashier up; start, post and cancel only for owner and manager, P7-02b); `/retail/wastage` (`RetailWastagePage.jsx`, Menu & stock > Wastage, owner and manager, P7-03b); `/retail/expiry` (`RetailExpiryPage.jsx`, Menu & stock > Expiry, owner and manager, batch and expiry on supplier bills and goods received, P7-04b).
- **Tests**: `RetailProductTests.cs`, `RetailPostgresTests.cs`, `RetailSaleTests.cs`, `RetailSalePostgresTests.cs`, `RetailStoreTests.cs`, `RetailGuardTests.cs`, `RetailCatalogTests.cs`, `RetailCatalogPostgresTests.cs`, `RetailStockTests.cs`, `RetailStockPostgresTests.cs`, `RetailPurchaseTests.cs`, `RetailPurchasePostgresTests.cs`, `RetailReturnTests.cs`, `RetailReturnPostgresTests.cs`, `RetailKhataTests.cs`, `RetailKhataPostgresTests.cs`, `RetailReportTests.cs`, `RetailOfferTests.cs`, `RetailOfferPostgresTests.cs`.
- **Keywords**: grocery, kirana, supermarket, d-mart, retail, barcode, scan, ean, mrp, hsn, product, short code.
- **Watch out**:
  - Retail may not use any other module's types or tables (`RetailGuardTests`); keep its own tables in the `retail` schema.

## Staff

- **Purpose**: Creating, listing, updating and disabling staff accounts (`admin`, `manager`, `cashier`, `waiter`, `kitchen`) per business/outlet.
- **Namespaces**: `POSSystem.Staff` (`Modules/Staff/NOTES.md`).
- **API paths**: `/api/staff`, `/api/kitchen-pair` (kitchen screen pairing codes, KDS1a).
- **Main files**: `Modules/Staff/StaffEndpoints.cs`, `Modules/Staff/KitchenPairing.cs`.
- **Screens**: `StaffPage.jsx` (`/admin/staff`), `StaffPinDialog.jsx`.
- **Tests**: `StaffTests.cs`, `KitchenPairingTests.cs`; Vitest `StaffPage.test.jsx`, `StaffPinDialog.test.jsx`; Playwright `staff.spec.ts`.
- **Keywords**: staff, waiter, waiters, cashier, manager, kitchen role, pin, team.
- **Watch out**:
  - Owners (`admin`) only; staff queries filter by `CurrentTenantId` and never leak other businesses' users.
  - Manager approval PIN updates (`PUT /api/staff/{id}/pin`) live in `Modules/Billing/ApprovalEndpoints.cs`.

## Shared

- **Purpose**: Core `AppDbContext` partials and tenant isolation, Identity cookie auth, 2FA/OTP, passwords, rate limiting, request IDs, Telegram error alerts, security events, diagnostics, Sentry/OpenTelemetry and seed data.
- **Namespaces**: `POSSystem.Data`, `POSSystem.Logging`, `POSSystem.Alerts`, `POSSystem.Models` (`Shared/NOTES.md`).
- **API paths**: `/api/auth`, `/api/client-errors`, `/api/platform/diagnostics`, `/api/platform/security-events`.
- **Main files**: `Shared/AuthSetup.cs`, `ErrorAlerts.cs`, `AppDbContext.cs`, `SecurityEvents.cs`, `AppTwoFactor.cs`, `AppDbContext.Recipes.cs`.
- **Screens**: `Login.jsx` (`/login`), `SecurityPage.jsx` (`/account/security`), `ResetPasswordPage.jsx` (`/reset-password`), `PlatformDiagnosticsPage.jsx` (`/platform/diagnostics`).
- **Tests**: `ArchitectureTests.cs`, `AuthAndTenantTests.cs`, `ErrorAlertsTests.cs`, `RequestIdTests.cs`, `SecurityEventTests.cs`, `TwoFactorTests.cs`, `PasswordChangeTests.cs`, `DiagnosticsTests.cs`, `ClientErrorTests.cs`; Playwright `auth-27.spec.ts`.
- **Keywords**: login, sign in, logout, password, two-factor, 2fa, authenticator, 2-step, security event, error alert, telegram, request id, diagnostics, dbcontext, tenant filter, migration, sentry, telemetry.
- **Watch out**:
  - `SaveChanges` stamps `TenantId` and `OutletId` from `CurrentTenantId` / `CurrentOutletId`; tests adding another tenant's rows must set `db.CurrentTenantId = otherId` BEFORE `Add(...)`.
  - `AuditLogs.Details` and `Platform.Capabilities` are `jsonb` on PostgreSQL (`JsonSerializer.Serialize(...)` required).

## ClientApp

- **Module registry (M5)**: `src/modules/registry.js` lists each switchable module (reservations, loyalty, expenses, kitchen-screen, tokens, stock, tables, qr-ordering, feedback) with its pages, roles and menu entry. `AppRouter.jsx` maps those pages from the registry with `React.lazy`, so each page is its own bundle and is downloaded only when opened with its capability on. `ROUTE_CAPABILITIES` in `CapabilityContext.jsx` comes from the registry. Role lists are in `src/modules/roles.js`. A new switchable page goes into the registry, not straight into `AppRouter.jsx`.

- **Purpose**: React/Vite SPA shell: routing, auth and capability guards, trilingual i18n (`en`, `gu`, `hi`), shared dialog/form/table UI primitives and offline order queue.
- **Namespaces**: none (`ClientApp/ClientApp/src/NOTES.md`).
- **API paths**: none (consumes module APIs).
- **Main files**: `ClientApp/ClientApp/src/AppRouter.jsx`, `CapabilityContext.jsx`, `AuthContext.jsx`, `i18n/I18nContext.jsx`, `ui/forms.jsx`, `offline/orderQueue.js`.
- **Screens**: `/` (`HomeRedirect` -> `FrontPage`), `/pos`, `/orders`, `/day-close`, `/admin/*`, `/platform/*`, `/print/*`, `/t/:token`, `/feedback/:token`, `/bill/:token`.
- **Tests**: `CapabilityContext.test.jsx`, `CapabilityMatrix.test.jsx`, `NavGroupCapability.test.jsx`, `DialogClose.test.jsx`, `orderQueue.test.js`, `adminMenu.test.js`.
- **Keywords**: screen, router, route, navigation, navbar, menu bar, header, footer, dialog, modal, close button, offline, pwa, i18n, gujarati, hindi, translation, css, theme, phone layout, card layout.
- **Watch out**:
  - `i18n/businessWords.test.js` forbids `"restaurant"` in customer/owner-visible strings outside allowed keys (`outletTypes.*`, etc.).
  - First `findBy*` waiting on fetched page data in Vitest should pass `{ timeout: 5000 }`.
