# Schema plan (M3)

Status: approved by Mahesh on 15 Dec 2026. Done: every group is in its schema (M4a to M4e); only the framework tables stay in public.

Today every table is in the `public` schema of the one PostgreSQL database. M4 moves the tables of each module into a schema of its own, so a module's data is easy to see, back up and later split out. Moving a table is `ALTER TABLE ... SET SCHEMA` (EF Core `RenameTable(..., newSchema:)` in a migration): no data is copied, it takes a moment even on a big shop database, and the owned id sequences move with their tables.

## Rules

- One schema per module, named in lower case. The table names stay as they are (`"Bills"` stays `"Bills"`, only its schema changes).
- `public` keeps what the framework owns: the ASP.NET Identity tables and `__EFMigrationsHistory`. Moving them gains nothing and every tool expects them there.
- The schema of each moved table is set in one list, `AppDbContext.TableSchemas` in `Shared/AppDbContext.Schemas.cs`, applied at the end of the model setup. When M2 moves the model setup into the modules, each module takes its own line of that list.
- Foreign keys across schemas are fine in PostgreSQL and stay as they are.
- `TenantId` and the tenant query filters do not change.
- Every M4 task has a down migration that moves its tables back to `public`.

## Tables by schema

| Schema | Module | Tables |
|---|---|---|
| public | framework | AspNetUsers, AspNetRoles, AspNetUserRoles, AspNetUserClaims, AspNetUserLogins, AspNetUserTokens, AspNetRoleClaims, __EFMigrationsHistory |
| core | Shared and Platform core | Tenants, Outlets, OutletLogos, AuditLogs, SecurityEvents, IntegrationMessages |
| platform | Platform (Mahesh's side) | ShopLicences, LicenceRecords, SupportSettings, TenantPayments |
| service | Platform (feedback about the software, payments of shop PCs, bills of offline phone apps for their guests, Google Play payments) | SoftwareFeedbacks, ShopLicencePayments, PhoneBills, PlaySetups, PlayPayments |
| menu | Menu | MenuCategories, MenuItems, ItemVariants, ItemAddOns, AddOnGroups, AddOnChoices, AddOnChoiceSizePrices, MenuItemAddOnGroups, MenuItemPhotos, ComboParts, KitchenStations, MenuCards, MenuCardCategories |
| restaurant | Orders and Reservations | KitchenOrders, OrderItems, OrderCounters, RestaurantTables, Reservations |
| billing | Billing | Bills, BillLines, BillPayments, BillCounters, CreditNotes, CreditNoteCounters, Expenses, PaymentChanges, CashShifts, CashMovements, Tips, GuestFeedbacks, Coupons, CustomerGroups, AdvanceOrders, AdvancePayments |
| stock | Inventory | StockItems, StockMoves, StockLinks, RecipeLines |
| loyalty | Loyalty | Customers, LoyaltyMoves |

The billing gap tasks added MenuCards and MenuCardCategories (MENU2a, several menus), Coupons and CustomerGroups (CPN1a1, offers) and AdvanceOrders and AdvancePayments (ADV1a, advance orders). Their code is in Modules/Menu and Modules/Billing, so they go with those modules.

A new table goes into this list in the same change, and when its schema has already been moved, also into `AppDbContext.TableSchemas` (`SchemaPlanTests` fails otherwise).

Grocery billing (RTL01 onwards) starts in its own schema, so it never needs a move:

| Schema | Module | Tables |
|---|---|---|
| retail | Retail (grocery billing) | RetailProducts, RetailBarcodes, RetailSales, RetailSaleLines, RetailDiscounts, RetailStockMoves, RetailPurchases, RetailPurchaseLines, RetailReturns, RetailReturnLines, RetailCustomers, RetailKhataEntries, RetailOffers, RetailShifts, RetailSettings, RetailVoids, RetailPriceRules, RetailPurchaseOrders, RetailPurchaseOrderLines, RetailStockTakes, RetailStockTakeCounts, RetailBatches, RetailCashMoves |
| catalog | Retail (shared product catalog, RTL05b; platform-wide, no tenant id) | CatalogItems, CatalogSuggestions |

The Help box (HELP1c onwards) starts in its own schema too:

| Schema | Module | Tables |
|---|---|---|
| tests | Platform (results of the manual tests; platform-wide) | ManualTestResults |
| help | Platform (Help box; platform-wide, only HelpChanges belongs to a shop) | HelpAnswers, HelpQuestions, HelpAiSetups, HelpAiUses, HelpChanges |

## Order of the moves (M4a to M4e)

Smallest and least used first, so a problem shows up on a small group:

1. **M4a loyalty:** Customers, LoyaltyMoves.
2. **M4b stock:** StockItems, StockMoves, StockLinks, RecipeLines.
3. **M4c platform and core:** the platform and core rows above.
4. **M4d menu and restaurant:** the menu and restaurant rows above.
5. **M4e billing:** the billing row above, last because bills matter most.

## Raw SQL that names tables

Code that names a moved table in quotes gets the schema in the same M4 task that moves the table (for example `"BillCounters"` becomes `billing."BillCounters"`):

- M4c: `Shared/SeedData.cs` (`core."Outlets"`), `RestaurantPOS.Tests/SubscriptionTierPostgresTests.cs` (`core."Tenants"`, `platform."SupportSettings"`, `platform."TenantPayments"`).
- M4d: `Shared/SeedData.cs` (`restaurant."KitchenOrders"`), `Modules/Orders/OrderService.cs` (`restaurant."OrderCounters"`), `RestaurantPOS.Tests/MenuFavoritePostgresTests.cs`, `RestaurantPOS.Tests/OrderFlowPostgresTests.cs`, `RestaurantPOS.Tests/ItemKindPostgresTests.cs`.
- M4e: `Modules/Billing/BillService.cs` (`billing."BillCounters"`), `Modules/Billing/CreditNoteService.cs` (`billing."CreditNoteCounters"`).

Scripts set the PostgreSQL `search_path` once instead, so they work on databases from before and after the move (an old backup still has every table in `public`):

- `deploy/restore-test.sh` (M4c): `core, public`.
- `deploy/bill-check.sh` and `loadtest/check.sql` (M4d): `menu, restaurant, billing, public`.

`RestaurantPOS.Tests/MigrationUpgradeTests.cs` writes rows at an old migration, when every table is still in `public`, so it keeps the plain names. Migrations are never edited.

The test `SchemaPlanTests.RawSql_GivesEveryMovedTableItsSchema` scans the C#, `.sql` and `.sh` files for `FROM`, `JOIN`, `INTO` or `UPDATE` followed by a moved table without its schema, so a query added later is not missed.

## Checks for each M4 task

- The migration only moves tables (EnsureSchema plus RenameTable with a new schema), made by `dotnet ef migrations add`, with a down migration that moves them back.
- `SchemaMovePostgresTests` on real PostgreSQL: with rows in every group (a guest, a stock item, an order and its bill), the row counts per table are the same after moving the group back to `public` and after moving it in again, each table is in exactly one schema, and the app still takes an order and makes a bill.
- `SchemaPlanTests`: every model table is in its planned schema once moved and in `public` before, the list in `Shared/AppDbContext.Schemas.cs` matches this plan, and no raw SQL names a moved table without its schema.
- The whole test suite passes, including the Postgres tests, and the backup and restore check in GitHub (`deploy-check.yml`) still passes.

## Not in this plan

- No table is renamed, split or merged.
- No second database: all schemas stay in the one database, so a bill, its order and its stock move are still saved in one transaction.
