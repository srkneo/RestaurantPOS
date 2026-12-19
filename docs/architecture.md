# Architecture blueprint: AllInOne POS

Agreed 26 Nov 2026. The product grows from Restaurant POS into **AllInOne POS**: one system for restaurants, bakeries, dairies, grocery (kirana), supermarkets (D-Mart style), pharmacies and more, each set up per client from the platform admin.

## Principles

- **Modular monolith.** One app that runs the same in the cloud and on the offline shop PC. No microservices for billing.
- **Capabilities are the plugins**, not business types. Each capability is a module with its own backend, tables, screens and tests, built once and shared:
  tables and KDS, tokens, weight (sell by kg/litre), barcode, batch and expiry, khata (credit), purchase, promotions, prescription, multi-store.
- **An outlet type is a template**: a bundle of capabilities plus settings, custom fields and a bill template. Restaurant, bakery, dairy, grocery, pharmacy and supermarket are templates. Any template can be changed per client with no code change.
- **Only the platform owner chooses the outlet type and features**, when creating the restaurant (pick a type for its default features, or tick features one by one). The restaurant owner cannot change them; they only set operational options (time zone, tokens, receipt, GST).
- **The licence and plan carry capabilities.** The server enforces them; the UI shows only what is switched on. Grocery is sold as a separate plan.

## Core domain

Catalog item (today's MenuItem), Sale (today's Order), Payment, Stock ledger (movements, not one quantity), Customer, Tax.

## Data

- **PostgreSQL is the source of truth**, one database with **one schema per module** (`core`, `restaurant`, `pharmacy`, ...).
- A module's fields live in its own tables, so a grocery store has no restaurant rows at all.
- **JSONB** custom fields for per-client extras, defined in the platform admin.
- Search: Postgres trigram first (barcode and name, tens of thousands of items). Meilisearch only if needed.
- Add only when needed: Redis cache, a read replica or analytics store for big reports, object storage for images.
- **Event outbox** table feeds integrations without touching billing code.
- Small clients share one database (tenant id, as today). A big chain can get its own database through a tenant-to-connection map.

## Extension points

- [Module map](module-map.md) (machine copy `docs/module-map.json`, module `NOTES.md` files, enforced by `ModuleMapTests`).
- Backend module interface (services, endpoints, migrations, menu entries, feature flags).
- Capability registry: `Modules/Platform/Capabilities.cs` lists every capability (key, name, description, depends on). Keys are lowercase kebab-case (`tables`, `kitchen-screen`, `qr-ordering` ...); `Capabilities.Validate` checks a list (unknown key, listed twice, missing dependency) and `Capabilities.WithDependencies` adds what a list needs. Outlet types (C2), the per-restaurant list (C3), plans (C4), the shop PC lease (C5) and the RequireCapability filter (C6) all use these keys.
- Outlet types: `Modules/Platform/OutletTypes.cs` lists the types the platform gives a business (restaurant, cafe, takeaway-counter, cloud-kitchen, bakery, dairy, since OT1 sweet-shop, ice-cream-parlour, juice-bar, tea-stall, pan-shop, since OT2 food-truck, fruit-veg-shop, and since RTL06 grocery (grocery billing in `Modules/Retail`, full price tier, home page `/retail/billing` when retail is on and tables are off; no type turns on pay later or advance orders); new types go at the end and the first six never change). Each type = capability keys (registry order, dependencies included) + a settings preset (`OutletTypes.ApplyPreset`: dine-in on/off, default order type, takeaway needs a name, kitchen screen, simple counter; other settings kept). The presets match today's owner presets (`OutletSettings.WithPreset`, restaurant = dine-in) until C9c moves the choice to the platform and removes the owner buttons. Screens show a type by the i18n key `outletTypes.<key>` (en, gu, hi) through `ClientApp/ClientApp/src/admin/outletTypeName.js`, falling back to the English name the server sends; a new type adds its three names. Demo menus per type: `Modules/Platform/DemoMenus.cs`.
- Capabilities per restaurant: `Tenants.Capabilities` (varchar 1000, migration AddTenantCapabilities) holds a JSON list of capability keys; `Modules/Platform/TenantCapabilities.cs` reads it (`Parse`, `Has`) and writes it (`ToJson` validates with the registry, `ForType` gives an outlet type's list). NULL = every capability: restaurants added before C3 keep everything they use today (C9b later turns them into type custom). New restaurants (platform Add business and self-signup) get the restaurant type's list until C9 lets the platform choose the type. Nothing is enforced yet; C6/C7 add the RequireCapability filter.
- Plans carry capabilities: `Modules/Platform/PlanCapabilities.cs`. Each subscription plan (trial, monthly, yearly) lists what it allows in the setting `Plans__<plan>__Capabilities` (comma-separated keys); not set or empty = every capability, no plan (free use, shop PC) = every capability. A restaurant may use `PlanCapabilities.Effective` = its own list AND its plan (registry order; a capability whose dependency is not left is dropped). `PlanCapabilities.Check` gives "Capability <key> is not in the <plan> plan." so C9/C9b cannot turn on a capability outside the plan. Nothing is enforced yet (C6/C7).
- Shop PC lease carries capabilities (C5): `LicencePayload.Capabilities` (string[], inside the signed payload). `LicenceIssuer.Renew` signs `PlanCapabilities.Effective` of the cloud restaurant the licence is linked to (`ShopLicences.TenantId`); a licence that is not linked, or linked to a restaurant that no longer exists, gets no list. `Licence.CapabilitiesOf(payload)` gives the list in registry order (unknown keys dropped); no payload or no list (leases signed before C5) = every capability, an empty list = none. Changing or removing the list breaks the signature, so the PC locks (Invalid). Old shop PCs ignore the new field. A change to the restaurant's list reaches the PC with its next renewal (at most 7 days offline). The RequireCapability filter (C6) reads it through `LicenceService.LeaseCapabilities`.
- RequireCapability filter (C6): `Modules/Platform/CapabilityFilter.cs`. `endpoint.RequireCapability(Capabilities.X)` (a route or a route group) adds `CapabilityFilter`; an unknown key throws "Unknown capability: <key>" at start-up. On a request the caller's own business (tenant_id claim) must have the capability in `PlanCapabilities.Effective` (own list AND plan) and, on a shop PC, in the signed lease (`LicenceService.LeaseCapabilities`, null when the licence is not required or there is no valid lease). Otherwise 403 with `{ "message": "<Name> is not in your plan. Ask your provider to switch it on.", "capability": "<key>" }` and the endpoint does not run. The platform role, calls without a business (guests, sign-in) and unknown business ids are not limited by the filter; the endpoint's own rules apply. C7a-e put it on the module endpoints; C8 hides the menus.
- Reservations behind the filter (C7a): the `/api/reservations` route group has `.RequireCapability(Capabilities.Reservations)` after its role check, so a staff user of a business without reservations gets the C6 403 on every reservations endpoint (the kitchen role still gets the plain role 403 first). Stored bookings are kept. The Reservations page shows the server message on a 403 and hides New reservation; the POS table grid treats the refused `/upcoming` call as no bookings.
- Loyalty behind the filter (C7b): the `/api/customers` route group has `.RequireCapability(Capabilities.Loyalty)` after its role check (cashier, manager, admin; forget and settings managers only), so a business without loyalty gets the C6 403 on every loyalty endpoint; waiter and kitchen still get the plain role 403 first. Guests and points are kept. The Loyalty guests page shows the server message and hides Add guest and the search; the loyalty panel on the bill shows nothing because the refused settings call gives no settings.
- Loyalty on bills follows the capability (C7b2): BillService checks the same rule as the C6 filter (own list, plan and, on a shop PC, the signed lease; `PlanCapabilities.Has` plus `LicenceService.LeaseCapabilities`). Without loyalty a paid bill earns no points and counts no visit, and a Points payment is refused with 400 and the C6 message before any other points rule, storing nothing. Void and credit note still run `LoyaltyRules.ReverseAsync`, so points of bills made while loyalty was on are given back or taken back after it is switched off.
- Stock and recipes behind the filter (C7c): the `/api/stock` route group has `.RequireCapability(Capabilities.Stock)` and GET/PUT `/api/menu/{id}/recipe` have `.RequireCapability(Capabilities.Recipes)`; the role checks on each endpoint run first (a waiter keeps the plain 403). A business without stock gets the C6 403 on every stock endpoint; a dairy (stock, no recipes) gets it only on recipes. Stored items, moves and recipes are kept. The Stock page shows the server message and hides Stock report and Add stock item; the Recipe dialog shows the message and cannot save; the day report shows no low stock list. Taking stock on completed orders follows the capability in C7c2.
- Stock on sales follows the capability (C7c2): `Shared/AppDbContext.Recipes.cs` takes recipe portions from stock on a completed order only when the order's own business has recipes by the C6 rule (`PlanCapabilities.Has(tenant, config, Capabilities.Recipes)`, own list AND plan; recipes need stock, so a list with recipes but no stock does not count) and, on a shop PC, the signed lease lists recipes and stock (`LicenceService.LeaseCapabilities`). IConfiguration and LicenceService come from the context's application service provider (`CoreOptionsExtension.ApplicationServiceProvider`); without it (design time) or without a business row the old behaviour stays. Without the capability the sale still completes, nothing is taken and no Used move is written; orders completed while it was off are not taken later.
- Sell straight from stock (ST5a): `Modules/Inventory/StockLink.cs` (table StockLinks: TenantId, MenuItemId unique per business, StockItemId, FK restrict) links a menu item to ONE stock item of the same kind of unit (kg item to a kg stock item, litre to l, piece to pcs). GET/PUT `/api/menu/{id}/stock-link` (manager and owner, `.RequireCapability(Capabilities.Stock)`; `{ stockItemId: null }` removes the link). An item has either a recipe or a link, never both (400 both ways). On a completed order `Shared/AppDbContext.Recipes.cs` takes line Quantity x (Measure ?? 1) from the linked item (100 g -> 0.1 kg, 2 pieces -> 2) when the business has stock by the C6 rule (and the lease lists stock); recipes still need the recipes capability. Credit notes putting stock back: ST5b (below); the screens come in ST5c.
- Stock back on credit notes (ST5b): every Used move written by a sale carries its order (`StockMoves.KitchenOrderId`, nullable, index TenantId+KitchenOrderId). `CreditNoteService.Create` calls `AppDbContext.ReturnStockForOrderAsync` (`Shared/AppDbContext.StockReturns.cs`) in the same save: per stock item it adds back minus the sum of that order's Used moves and writes one `Returned` move (kind never accepted by hand on POST /api/stock/{id}/moves). Never twice (an existing Returned move for the order stops it); moves without an order id (sales before ST5b) are not put back. A voided bill keeps the stock (the order can be billed again). The stock report's Used is net (Used + Returned).
- Tables behind the filter (C7d): GET `/api/tables`, POST `/api/tables/{id}/clear`, POST `/api/orders/{id}/move` and the `/api/admin/tables` route group have `.RequireCapability(Capabilities.Tables)`; role checks run first. A business without tables gets the C6 403 on them; placing, cooking, billing, merging and splitting orders are not limited, so takeaway and counter keep working. Stored tables and orders are kept. The POS treats a refused table list as no tables; the Tables page shows the server message and hides Add table and QR codes. The QR admin endpoints follow in C7e. The kitchen screen and token screen use the shared order endpoints, so the server does not refuse them; C8 hides their menus and routes.
- QR ordering and feedback behind the filter (C7e): the owner's QR endpoints (GET `/api/admin/tables/qr`, POST `/api/admin/tables/{id}/qr`, GET `/api/admin/tables/{id}/qr.svg`, PUT `/api/admin/tables/qr-setting`) have `.RequireCapability(Capabilities.QrOrdering)`; GET qr-setting stays readable until C9c. GET `/api/admin/feedback`, `/api/admin/feedback.csv` and the `/api/admin/feedback-setting` group have `.RequireCapability(Capabilities.Feedback)`. Guest endpoints are anonymous, so `QrOrdering.QrAllowed` and `GuestFeedbackEndpoints.FeedbackAllowed` apply the same rule (own list AND plan AND shop PC lease) by the business of the token: without QR ordering the guest menu answers `ordering: false` and order or call answer 403 `qr-off`; without feedback the guest form, the bill's feedback link and QR answer 404 and `/api/print-settings` gives `feedbackReady: false`. QR ordering needs tables, so no tables means no QR ordering. Stored tokens and ratings are kept. The QR sheet, Guest feedback page and feedback switch show the server message.
- Combos, shifts, credit notes and expenses behind the filter (QA2b): the `/api/admin/menu/items/{id}/combo` group has `.RequireCapability(Capabilities.Combos)`, the `/api/shifts` group `.RequireCapability(Capabilities.Shifts)` (the day report `/api/reports/day` is not limited), POST `/api/bills/{id}/credit-note`, GET `/api/credit-notes/{id}` and GET `/api/credit-notes` `.RequireCapability(Capabilities.CreditNotes)`, POST and GET `/api/expenses` `.RequireCapability(Capabilities.Expenses)`; role checks run first. `CapabilityMatrixTests` has no known gaps left. The bill window hides Credit note and the menu row hides Combo when the feature is off (`has(...)` from `useCapabilities`). Tea stall and pan shop have no combos or credit notes; every outlet type keeps shifts and expenses.
- Capabilities in the app (C8): GET `/api/me/capabilities` (`Modules/Platform/MeCapabilities.cs`, any signed-in role) answers `{ capabilities }` by the C6 rule (own list AND plan AND shop PC lease, registry order); the platform owner gets every key. `CapabilityContext.jsx` asks once per signed-in user (keys null = everything when the server cannot answer, so an offline till keeps working); `NavGroup` leaves out pages whose capability is off (`capabilityFor(path)`), and `RequireCapability` shows "This feature is not in your plan. Ask your provider to switch it on." on their addresses (tables, QR sheet, feedback list, reservations, expenses, kitchen and token screens, stock and stock report). The server still refuses what is off (C6, C7a-e).
- Setup steps and settings per feature (FIX7): `SETUP_STEP_CAPABILITIES` (tables -> tables, qr -> qr-ordering) and `SETTINGS_SECTION_CAPABILITIES` (tokens -> tokens) in `CapabilityContext.jsx`, next to `ROUTE_CAPABILITIES`. `SetupPage` waits for the list, does not fetch the data of a hidden step, and a hidden step never counts in "N steps left"; `SettingsPage` hides First token of the day without tokens (heading Business day; the saved value is sent back unchanged). A new capability with its own setup step or Settings section adds it to these maps.
- Outlet type at Add business (C9): `Tenants.OutletType` (varchar 30, migration AddTenantOutletType) holds the type key or `custom`; NULL = added before C9 (C9b turns those into custom). GET `/api/platform/outlet-types` (platform only) lists the types and every capability with its dependencies. POST `/api/platform/tenants` takes optional `outletType` and `capabilities`: no type = restaurant with default settings (self-signup); a ticked list that differs from the type's list is saved as `custom` (registry order, `Capabilities.Validate` messages on 400); with a type the outlet gets the C2 settings preset, with the kitchen screen and simple counter switches off when those features are unticked. An audit row (Action `OutletType`, Details JSON `{ outletType, capabilities }`) is written with the new business. The platform page ticks needed features and unticks dependants in the browser; the server still validates.
- Change the outlet type later (C9b): PUT `/api/platform/tenants/{id}/features` (platform only, others 403, unknown id 404) takes `{ outletType, capabilities }`. `outletType` is a type key or `custom` (custom needs the ticked list: "Tick the features of a custom business."); a type without a list gets the type's features; a list that differs from the type is saved as `custom`, in registry order. Checked with `Capabilities.Validate` and `PlanCapabilities.Check` ("Capability <key> is not in the <plan> plan."); nothing is saved on a 400. Unticking the kitchen screen or simple counter turns those switches off on the business's outlets; other owner settings stay. Audit row Action `OutletType` with Details JSON `{ outletType, capabilities, before }`. Businesses added before C9 (`OutletType` NULL, `Capabilities` NULL = every feature) are shown and audited as `custom` with every feature; the row is written as custom on their first change (no data migration). `PlatformTenantDto` now carries `outletType` and `capabilities`.
- Owner settings follow the outlet type (C9c): GET `/api/admin/settings/outlet-type` (owner only) answers `{ outletType, name }` of the own business (NULL or unknown = `custom` / Custom). The owner's quick setup is gone: POST `/api/admin/settings/preset` always answers 403 "The outlet type is set by your provider. Ask them to change it.". PUT `/api/admin/settings` answers 403 `{ message }` before validation when `kitchenScreenEnabled` or a sent `simpleCounter` differs from the stored value ("The kitchen screen is set by your provider. Ask them to change it." / "Simple counter is set by your provider. Ask them to change it."); only the platform changes them (C9b). Order types, takeaway name, pay first (`PayFirst`, on by default for takeaway counters, juice bars, food trucks and cloud kitchens; effective bool in `/api/admin/settings` and `/api/store/settings`), tokens (`TokenSound` `off|chime|voice`, `TokenVoiceLanguage` `en|hi|gu`, plus `CalledAt` on `KitchenOrder` and `POST /api/tokens/{orderId}/call` with `.RequireCapability(Capabilities.Tokens)`, `TokenCalled` SignalR event, 409 `not-ready`, 429 `call-too-soon` in TOK1b), business day, time zone, quantity limit, text size and support access stay owner settings; receipt and GST stay on Billing settings and Store profile. `OutletSettings.WithPreset` stays for the platform's type presets and tests. `BillReceipt` shows a centred bold `2.4em` `TOKEN` block when the business has the `tokens` capability (`/api/print-settings` `tokensReady`, `PublicBillDto.TokensReady`); note for PRN0/PRN1 direct ESC/POS printing: the ESC/POS bill must print the same big token block with double width + double height (TOK1a).
- Restaurant flow smoke (C10): `e2e/tests/restaurant-smoke.spec.ts` checks after the capability work that a restaurant works as before: `/api/me/capabilities` holds every key of the restaurant outlet type, a dine-in order goes POS -> kitchen -> Mark ready -> Bill on the Orders page -> paid and the table shows Paid; negative: a waiter is refused the bill (403), without the kitchen screen `/kitchen` says not in your plan while the POS still takes table orders, a stranger gets no capability list or outlet type.
- Audit log: `AppDbContext.Audit.cs` writes `AuditLogs` (Details is JSON, a jsonb column on PostgreSQL). `Modules/Platform/AuditLogQuery.cs` reads it for GET /api/admin/audit (owner, `?take=1..500&type=<EntityType>`) and GET /api/platform/tenants/{id}/audit (platform); each row has `support` = true for support sign-ins and changes made by a support user. Screen: `admin/ActivityLogPage.jsx` (/admin/activity and /platform/tenants/:id/activity).
- Frontend route and menu registry, lazy loaded per module.
- Hardware layer: printer, barcode scanner, weighing scale, cash drawer.
- Connectors: outbox, webhooks and a connector API for Tally, Swiggy/Zomato, GST e-invoice and other POS systems.
- Only these may later split into services: cloud sync and licence, reports, integrations worker, search.

## Engineering rules (decided 29 Nov 2026)

More outlet types and integrations must not make the system fragile. Every change follows these rules, and tests enforce them.

**1. Every feature in its own box**
- Each capability is a module behind its switch. Switched off, its code never runs: menus hide it and the server refuses it (403).
- The core never depends on a module. Modules do not read each other's tables; they talk through small interfaces or events (the event outbox).
- An architecture test (QA1, `RestaurantPOS.Tests/ArchitectureTests.cs`) fails the build when this is broken. A dependency is flagged when a file under `Modules/<X>/`, `Shared/` or `POSSystem/` (counted as `Core`) uses a declared type owned exclusively by another area (comments, strings, member access after `.`, local constants, `Customer` and the kernel types `AppDbContext`, `TenantEntity`, `AppUser`, `AuthSetup`, `RateLimits`, `Capabilities`, `CapabilityFilter`, `PlanCapabilities`, `LicenceService`, `BusinessClock`, `Outlet`, `OutletSettings`, `Tenant`, `TenantStatus`, `AuditLog` are allowed), or when a module reads another area's `DbSet` (except `Tenants`, `Outlets`, `AuditLogs`, `OutletLogos`). Existing cross-module debt is pinned in `RestaurantPOS.Tests/Architecture/allowed-dependencies.txt`, which may only shrink: M2 and later tasks remove lines, and adding a new line requires stating the reason in the task title.

**2. Every integration is a plug-in adapter (QA4)**
- Payment gateway, delivery aggregators (UrbanPiper for Swiggy and Zomato), WhatsApp, Tally and GST each sit behind one interface, with a fake for tests and contract tests with recorded responses.
- Never in the billing path: billing keeps working when an outside service is down; outgoing work is queued and retried with timeouts.
- Every incoming webhook is signature-checked and idempotent (receiving it twice does no harm).
- Adapter framework (QA4a, core, `Shared/Integrations/`, namespace `POSSystem.Integrations`): `IIntegrationAdapter` (one per `Kind`, `Send(action, payloadJson, ct)` answers `AdapterResult` Success, Retry(error) or Fail(error)); `AdapterPolicy` (10 s timeout per try, 5 tries, waits 30 s, 1 min, 2 min ... at most 1 hour); table `IntegrationMessages` (migration AddIntegrationOutbox: Kind 30, Action 50, PayloadJson jsonb, Status Pending/Sent/Failed, Tries, NextTryUtc, SentUtc, LastError 300, IdempotencyKey 100, unique per business, index Status + NextTryUtc). Business code only calls `IntegrationOutbox.Enqueue(kind, action, payload, key)` and saves with its own SaveChanges; the same key twice gives one message. `IntegrationDispatcher.RunOnce(now)` sends due messages of every business; a timeout or an exception counts as a retry and only the error type is kept, so no token or address reaches LastError or the logs. Fakes live only in `RestaurantPOS.Tests/Integrations/FakeAdapters.cs`. `IntegrationOutboxTests` also fails when a file in `Modules/` uses an adapter or the dispatcher directly. No adapter or background worker yet: QA4b adds signed webhooks, QA4c moves Telegram behind an adapter and starts the worker.

**3. Tests in layers**

| Test | Catches |
|---|---|
| Unit tests with negative cases | wrong input, wrong role, limits, another business's data |
| Real PostgreSQL tests | column types, JSON, migrations (in-memory tests miss them) |
| Capability matrix (QA2) | a switched-off feature leaking through (`RestaurantPOS.Tests/CapabilityMatrixTests.cs`, `CapabilityKeysInSyncTests.cs` and `ClientApp/ClientApp/src/CapabilityMatrix.test.jsx`); every new capability must put its endpoints behind `RequireCapability` or list a UI-only reason |
| E2E per outlet type (QA3) | one type breaking another |
| Adapter contract tests (QA4) | integration surprises |
| Upgrade test on a copy of a shop database | shop PC update failures |

**4. Safe releases**
- New capabilities start switched off, are tried on a demo business first, then switched on for everyone.
- After each release the hourly check watches the error alerts (QA5); if errors jump it pauses new work, tells Mahesh and points to the rollback steps in the runbook.
- Error counts (QA5a, `Shared/ErrorCounts.cs`): each server counts its requests and its server errors (status 500 and up, including crashes the exception handler turns into 500) since start and per minute for the last hour, in memory only. Health checks and the order hub are not counted. Public `GET /health/errors` gives version, startedAtUtc, uptimeSeconds, requests, errors, lastHourRequests and lastHourErrors (numbers only, no paths, messages or settings). A restart sets the counts back to zero, which the watch sees from startedAtUtc. QA5b adds the watch script and the rollback steps.
- A release only goes out when the E2E tests on GitHub passed for that exact code.

**5. Complexity budget**
- A new outlet type reuses existing capabilities; it is a template, not new code paths.
- A new capability needs a short design note in docs/ before its first task.
- No outside service is called from the core directly.

## Kitchen screen pairing (KDS1a)

A TV or tablet opens `/pair` and calls `POST /api/kitchen-pair/start` (anonymous): it gets a 6-digit code (10 minutes, unique among live codes, at most 2,000 live) and a secret `pairId`, and polls `GET /api/kitchen-pair/{pairId}` every few seconds. The owner types the code under **Admin → Staff → Pair kitchen screen** (`POST /api/staff/kitchen-pair`, admin role, `kitchen-screen` capability): either a new device user (role kitchen, `IsDevice`, random e-mail at `device.allinone-pos.local`, a password nobody sees) or an existing kitchen screen. The next poll signs that device in exactly like a device login (persistent cookie, 30 days) and forgets the code (one use). Wrong codes: 404; more than 5 within 10 minutes per owner: 429. **Sign out this screen** (`POST /api/staff/{id}/sign-out-device`) changes the security stamp, so the screen is back on the login page within about a minute. Codes live in memory (`KitchenPairing` singleton, like `AppTwoFactor`); a restart only loses codes younger than 10 minutes.

## Plan

Each phase is small Aider steps. Claude writes the tests that prove nothing broke.

| # | Phase | Risk |
|---|---|---|
| 0 | Finish bakery (BK1), sell by weight (WT1, WT2), release 2.3.2 | low |
| 1 | Rename visible names to AllInOne POS (app title, bills, licence text, guides, i18n). Repo, folder and Docker names later, at a quiet time. Code namespaces stay. | low |
| 2 | Capability registry, licence capabilities, menus shown only for enabled capabilities | low |
| 3 | Move code into module folders, one Postgres schema each | medium |
| 4 | Generalise the core: MenuItem to Item, Order to Sale, restaurant fields into the restaurant module. Step by step, backup before each migration, upgrade tests on a copy of a real shop database. | high |
| 5 | Stock ledger, barcodes, search, custom fields | medium |
| 6 | Retail POS screen (scan first) and grocery template: grocery R1 | medium |
| 7 | Purchase entry, batch and expiry, khata (shared by grocery and pharmacy) | medium |
| 8 | Pharmacy module: batch and expiry required, Schedule H register, doctor and patient on the bill, drug licence on the invoice, search by salt | medium |
| 9 | Promotions, multi-store, central purchasing, D-Mart template | high |
| 10 | Connectors and webhooks | low |

Order chosen: grocery before pharmacy; khata in phase 7.

## Grocery / kirana requirements (summary)

- Products: names (English and Gujarati), several barcodes, short code, HSN, GST, MRP (selling price never above MRP), cost price, unit (piece, pack, kg, litre), Excel import.
- Billing screen: USB or Bluetooth scanner works as a keyboard; scan adds or adds one more; search by name, code or barcode; hold and resume a bill; line discount; cash, UPI or split; bill shows MRP, "You saved", HSN-wise GST summary.
- Stock: purchase entry, automatic decrease on sale, low-stock alerts, stock take with the scanner, batch and expiry.
- Khata: ledger per customer, payments, balance, WhatsApp reminder.
- Returns and exchange with a credit note.
- Reports: item-wise sales, margin, fast and slow movers, HSN GST summary, stock value, near-expiry.
- Later: label printing, offers, weighing scale and price-embedded barcodes.
- Hardware: barcode scanner, thermal printer, cash drawer; later a label printer and a scale.

## Shared product catalog

Decided 27 Nov 2026. Part of grocery R1 (phase 6). Owners should not type every product by hand.

- **One master catalog owned by the platform**, read by every shop: barcode (EAN-13), name (English and Gujarati), brand, pack size, unit, category, HSN, GST rate, **last known MRP** (with the date it was seen).
- **No selling prices in the catalog.** Selling price and the shop's own MRP live in each shop's product list. A new batch can carry a new MRP, so the shop confirms MRP at purchase entry.
- **Scan flow:** scan, then look in the shop's own products, then in the master catalog. If found, the form is pre-filled and the owner only types the price (and confirms MRP).
- **Starter pack:** a new shop picks categories (staples, snacks, soaps, ...) and imports them in one click, then fills prices in an Excel sheet.
- **Storage and speed:** even 500,000 products is about 100-150 MB in PostgreSQL with indexes. Barcode lookup by a unique index (under 1 ms); name search with pg_trgm (part words and spelling mistakes). Own `catalog` schema, no tenant id.
- **Shop PC (offline):** downloads a compressed copy (tens of MB) or only its chosen categories, so lookups work without internet.
- **Sources:**
  1. Open Food Facts (free, about 15,000 Indian food products in 2025). Open Database Licence: credit them and share fixes to their data back.
  2. GS1 India DataKart (official national product data, tens of millions of barcodes). Needs retailer registration; cost and API terms to be asked before the first grocery client.
  3. Our own shops: every new product an owner adds (barcode, name, brand, size, never prices) goes to a review list; the platform owner approves it and every shop gets it. Over time this is the biggest source.
- No product images at first; later thumbnails in object storage.

## Pricing, offers and cashier discounts

Decided 27 Nov 2026, following how DMart works: prices are set in advance, the cashier does not invent discounts.

- **Selling price is never above MRP** (law); the system blocks it.
- **Price rules, set by the owner or manager:**
  - per product: a fixed price, or MRP minus X%
  - per category or brand: for example all soaps at 8% off MRP
  - per date range: for example a Diwali offer
- **Offers engine (phase 9):** buy X get Y, combos, quantity price (3 for 99), bill-value offers (above 1,000 get an item free).
- **Cashier discounts from a fixed list only**, for example "Senior citizen 5%", "Damaged pack 10%", "Staff 10%". The owner sets each discount and which roles may use it; above its limit a manager must approve (the existing bill approval flow); every discount is logged with the cashier's name; no free typing of amounts.
- **Bill:** MRP, our price and the saving on each line, a "D" mark on offer items, and "You saved X" at the bottom.
- **GST:** prices include GST, as printed on the pack; the bill works out the tax from the price after discounts.

## Supermarket (DMart style)

The full feature list is in [supermarket-dmart-style.md](supermarket-dmart-style.md). Where it lands: fast checkout, PLU, shelf labels and cashier shifts in phase 6; purchase, GRN, stock take, batch and expiry, returns in phase 7; offers, barcode label scales, auto replenishment, many stores and a warehouse in phase 9.

## Other outlet types on the roadmap

Tea, juice and ice-cream stalls, food court or canteen, Gujarati thali, farsan by weight, advance and party orders, phone and home delivery orders.
