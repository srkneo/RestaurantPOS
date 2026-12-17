# Schema plan (M3)

Status: written for review. M4a to M4e move nothing until Mahesh has read this plan and said go.

Today every table is in the `public` schema of the one PostgreSQL database. M4 moves the tables of each module into a schema of its own, so a module's data is easy to see, back up and later split out. Moving a table is `ALTER TABLE ... SET SCHEMA` (EF Core `RenameTable(..., newSchema:)` in a migration): no data is copied, it takes a moment even on a big shop database, and the owned id sequences move with their tables.

## Rules

- One schema per module, named in lower case. The table names stay as they are (`"Bills"` stays `"Bills"`, only its schema changes).
- `public` keeps what the framework owns: the ASP.NET Identity tables and `__EFMigrationsHistory`. Moving them gains nothing and every tool expects them there.
- Each entity's schema is set in its module's own model setup (after M2, `ToTable("Bills", "billing")`), never in a shared file.
- Foreign keys across schemas are fine in PostgreSQL and stay as they are.
- `TenantId` and the tenant query filters do not change.
- Every M4 task has a down migration that moves its tables back to `public`.

## Tables by schema

| Schema | Module | Tables |
|---|---|---|
| public | framework | AspNetUsers, AspNetRoles, AspNetUserRoles, AspNetUserClaims, AspNetUserLogins, AspNetUserTokens, AspNetRoleClaims, __EFMigrationsHistory |
| core | Shared and Platform core | Tenants, Outlets, OutletLogos, AuditLogs, SecurityEvents, IntegrationMessages |
| platform | Platform (Mahesh's side) | ShopLicences, LicenceRecords, SupportSettings, TenantPayments |
| menu | Menu | MenuCategories, MenuItems, ItemVariants, ItemAddOns, AddOnGroups, AddOnChoices, AddOnChoiceSizePrices, MenuItemAddOnGroups, MenuItemPhotos, ComboParts, KitchenStations, MenuCards, MenuCardCategories |
| restaurant | Orders and Reservations | KitchenOrders, OrderItems, OrderCounters, RestaurantTables, Reservations |
| billing | Billing | Bills, BillLines, BillPayments, BillCounters, CreditNotes, CreditNoteCounters, Expenses, CashShifts, CashMovements, Tips, GuestFeedbacks, Coupons, CustomerGroups, AdvanceOrders, AdvancePayments |
| stock | Inventory | StockItems, StockMoves, StockLinks, RecipeLines |
| loyalty | Loyalty | Customers, LoyaltyMoves |

A new table must be added to this list in the same change (the test `SchemaPlanTests` fails otherwise).

## Order of the moves (M4a to M4e)

Smallest and least used first, so a problem shows up on a small group:

1. **M4a loyalty:** Customers, LoyaltyMoves.
2. **M4b stock:** StockItems, StockMoves, StockLinks, RecipeLines.
3. **M4c platform and core:** the platform and core rows above.
4. **M4d menu and restaurant:** the menu and restaurant rows above.
5. **M4e billing:** the billing row above, last because bills matter most and have the most raw SQL.

## Raw SQL that names tables

These name tables in quotes and must get the schema in the same M4 task that moves the table (for example `"Bills"` becomes `billing."Bills"`):

- `Shared/AppDbContext.cs`, `Shared/AppDbContext.Billing.cs`, `Shared/AppDbContext.Shifts.cs`, `Shared/SeedData.cs`
- `Modules/Billing/GuestFeedback.cs`, `Modules/Billing/SalesReports.cs`
- `loadtest/check.sql`, `deploy/bill-check.sh`
- `deploy/restore-test.sh` reads `"AspNetUsers"`, which stays in `public`, so it does not change.

Before each M4 task the runner searches the whole repo for every table name of that group in quotes, so a new query is not missed.

## Checks for each M4 task

- The migration only moves tables (EnsureSchema plus RenameTable with a new schema), with a down migration that moves them back.
- Upgrade test on a copy of a real shop database: row counts per table are the same before and after, and the app starts and bills.
- The whole test suite passes, including the Postgres tests.
- The shop PC backup and restore scripts still work (restore-test).

## Not in this plan

- No table is renamed, split or merged.
- No second database: all schemas stay in the one database, so a bill, its order and its stock move are still saved in one transaction.
