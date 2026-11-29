# Roadmap status (the hourly check works through this list in order)

Status: todo / queued / done / parked / STOP (wait for Mahesh's "go" in chat before starting) / RELEASE (automatic: when every task above it is done, write E:\Projects\tasks\queue\release.req containing the version; the PC releases only if the E2E tests on GitHub passed for the current master and outside rush hours; then mark it done and message Mahesh the version and what is in it).
Details of each task: docs/build-plan.md in the repo. Task files are named v2.4-<ID>-<short-name>.txt (alphabetical order = run order).
Rules: one new task per hourly run, only when tasks/queue has no task files and nothing failed. Mark a task done when its PR merged (runner-summary.txt shows "merged").

## In progress
- SUP1 support login (cloud): done (SUP1f, PR #249)
- SUP2 shop PC password of the day: done (SUP2b, PR #252)

## Release
- RELEASE: v2.4.2 (UI1 activity log, RN5 business wording, C1-C3; asked by Mahesh 28 Nov 18:00): done (release.req written by Claude in chat)
- RELEASE: v2.3.3 (SUP1, SUP2): done (tagged 28 Nov 02:43 IST)

## Fixes first
- FIX2 audit Details must be JSON (production 500 on support login, 28 Nov 10:44): SupportAccess.cs and SupportDayLogin.cs wrote plain text into AuditLogs.Details, a json column in PostgreSQL; in-memory tests did not catch it. Hotfix queued by Claude as v2.4-0FIX2-audit-json.txt: done (PR #258)
- RELEASE: v2.4.1 (FIX2 hotfix): done (tagged 28 Nov 12:48 IST)
- FIX1 flaky test DayCloseTests.Shift_CountsCashSalesAndMovements_AndShowsShortOnClose: failed in CI at 04:00 IST (22:30 UTC), exactly the business-day start hour (4 AM), so the shift and its sales fell into different business days. Make the test independent of the time of day (fixed clock / set the business day explicitly / create the data relative to the business-day start). Test-only change; also scan the other DayClose and shift tests for the same pattern: done (FIX1, PR #254)

- UI1 Activity log page: there is an API (GET /api/admin/audit) but no screen. Add "Activity log" under the Admin menu for the OWNER only (role admin, also in a support session; managers, cashiers, waiters and kitchen get 403): newest first, who, when, what (action, item, details shown readably from the JSON), filter by type, support sessions highlighted; the platform owner gets the same log per restaurant on Platform -> Restaurants. Tests: list, filter, manager and cashier get 403, another restaurant's log is never shown, Playwright: a support login appears in the log: done (UI1b, PR #261)

- RN5 rename "restaurant" to "business" in everything users see (Mahesh, 28 Nov): platform list "Restaurants" -> "Businesses", "Add restaurant" -> "Add business", column "Restaurant" -> "Business", owner screens "Restaurant name" -> "Business name", messages, Telegram texts, emails, bills where it says restaurant; English, Gujarati (બિઝનેસ / વ્યવસાય) and Hindi (व्यवसाय); keep "Outlets"; code, database, API paths and C# names stay as they are (Tenant/Restaurant). Search all i18n files and .jsx/.cs user-facing strings; update tests that expect the old words; update the user guide and docs to say business: done (PR #262)

- FIX3 e2e test data: give every spec its own name prefix and a truly unique id, and make every POS item click search first (like C10b addOnPos) in all specs: done (FIX3b, PR #283; earlier: PR #282 closed: bills-19 E4 expected the old waiter name, E6 failed on the retry with a duplicate manager PIN)

- FIX4 weight dialog (Mahesh, phone, 29 Nov 17:06): the How much? question for items sold by kg or litre had no styling and showed at the bottom of the page, so tapping milk seemed to do nothing; restyle it as a window over the POS (WeightDialog.jsx), phone e2e test: done (FIX4b, PR #288; tests reviewed OK; FIX4b by Claude in chat 29 Nov 19:45 IST; PR #287 not merged: the new e2e test called /api/platform, which the E2E server refuses with 403)

## Phase 1: rename to AllInOne POS
- RN1 app name in one i18n key (app.name) on all screens, title, PWA manifest, index.html: done (PR #253)
- RN2 printed and sent texts (bill and KOT footer, licence texts, Telegram and email, authenticator issuer): done (PR #255)
- RN3 root README and docs titles: done (PR #256)
- RN4 checklist for Mahesh (repo, folder, Docker images, runner paths): done (PR #257)
- RELEASE: v2.4.0 (phase 1: RN1-RN4, FIX1): done (release.req written 28 Nov 09:42 IST)

## Phase 2: capability registry
- C1 capability list in code (keys, names, depends on): done (C1b, PR #259)
- C2 outlet types (templates) owned by the PLATFORM, not the owner: restaurant, cafe, takeaway counter, cloud kitchen, bakery, dairy; each = capabilities + settings preset: done (C2, PR #263)
- C3 capabilities per restaurant (JSON column) + migration backfilling what each restaurant uses today: done (PR #264)
- C4 plans carry allowed capabilities: done (PR #265)
- C5 shop PC lease carries capabilities, signed; old leases keep today's behaviour: done (PR #266)
- C6 RequireCapability endpoint filter (403 with message): done (PR #267)
- C7a reservations behind the filter: done (C7a, PR #268)
- C7b loyalty: done (C7b, PR #269)
- C7b2 loyalty on bills: with loyalty switched off by the plan, a paid bill earns no points and paying with Points is refused with the C6 message (BillService / LoyaltyRules use PlanCapabilities.Has and the lease); tests: earn and redeem on/off, credit note still reverses old points: done (C7b2, PR #270)
- C7c stock and recipes behind the filter (/api/stock group, recipe GET/PUT; Stock page and Recipe dialog show the server message): done (C7cb, PR #271)
- C7c2 stock on sales: without recipes (or stock) a completed order takes nothing from stock (AppDbContext.Recipes.cs uses the same rule as the C6 filter); tests: on/off, another business, plan without recipes: done (C7c2, PR #272)
- C7d tables, kitchen screen, tokens: /api/tables, clear, move order and the /api/admin/tables group behind the Tables filter; Tables page shows the server message, the POS treats a refused table list as no tables (takeaway and counter keep working). The kitchen screen and token screen have no endpoints of their own (they read the shared order endpoints the POS also needs), so they are hidden by C8, not refused by the server: done (C7db, PR #273)
- C7e QR ordering and feedback: owner QR endpoints (QR list, new code, QR image, switch) and the feedback list, CSV and switch behind the filter; guests of a business without QR ordering see the menu but cannot order or call (qr-off), without feedback the bill has no feedback QR and the guest link is gone; QR sheet, Guest feedback page and feedback switch show the server message: done (C7e, PR #274)
- C8 GET /api/me/capabilities, frontend context, hide menus and routes: done (C8, PR #275)
- C9 platform Add restaurant: choose the outlet type BEFORE creating; the feature checklist is pre-filled from the type and each feature can be ticked or unticked (custom); saved with the new restaurant; audit logged: done (C9, PR #276)
- C9b platform edit restaurant: change outlet type or single features later (only the platform), audit logged; existing restaurants become type "custom" with exactly the features they use today: done (C9b, PR #277)
- C9c owner Settings: remove the quick setup (outlet type) buttons and every switch a capability controls (simple counter, kitchen screen, QR ordering, loyalty, reservations...); show "Outlet type: <type> (set by your provider)"; the server refuses (403) owner changes to platform-controlled settings; the owner keeps operational settings (time zone, tokens, receipt, GST) (scope: Settings page and /api/admin/settings; the loyalty, QR ordering, feedback and reservations switches on their own pages are already behind the C6/C7 filters): done (C9c, PR #278)
- C10 Playwright smoke: restaurant flow unchanged: done (C10c, PR #281; PRs #279 and #280 closed. Real cause: on screens 992px+ the POS category buttons wrap onto unlimited rows, so many categories squeeze out the item grid and items cannot be clicked - a real bug for shops with many categories; C10c limits categories to 2 scrolling rows)
- C11 sample (demo) data per outlet type: the platform Demo data button fills data that fits the restaurant's outlet type - restaurant (menu, tables, orders), cafe, takeaway counter, cloud kitchen, bakery (cakes, breads, sweets, simple counter bills), dairy (milk, curd, paneer and chaas sold by kg/litre); only for empty restaurants; tests per type and a negative test (refused when the restaurant already has data): done (PR #284; tests reviewed by Claude in chat 29 Nov 16:45 IST)
- DOC10 roadmap docs: done (PR #285)
- DOC11 engineering rules: done (PR #286)
- RELEASE: v2.5.0 (phase 2; docs/CHANGELOG.md already has its entry from C11, so write release.req as soon as FIX3b and C11 are merged): done (tagged 29 Nov 16:48 IST, release.req by Claude in chat)

## Quick-win outlet types (after the v2.5.0 release; KEEP the existing six types restaurant, cafe, takeaway counter, cloud kitchen, bakery, dairy exactly as they are)
- OT1 food counter types: sweet shop / farsan (mithai and farsan by kg, simple counter), ice-cream parlour (cups and cones, sizes and toppings), juice bar (sizes), tea and coffee stall (fastest counter billing), pan shop (simple counter). Each type = capabilities + settings preset in OutletTypes, a demo menu in DemoMenus, names in English, Gujarati and Hindi, offered on Add business; tests per type (capabilities, preset, demo data) and an e2e test that creates one and fills demo data: done (OT1b; OT1 failed: Aider test helpers and DemoMenus constructor, fixed by Claude)
- OT2 more food types: food truck (takeaway only, works offline), fruit and vegetable shop (sold by kg, simple counter), meat and fish shop (sold by kg, simple counter); same parts as OT1: todo
- RELEASE: v2.5.1 (quick-win outlet types)

## Quality guards (after the quick-win outlet types, before phase 3; see "Engineering rules" in docs/architecture.md)
- QA1 architecture test: a test that fails the build when core code references a module (Reservations, Loyalty, Inventory ...) or a module reads another module's tables; list the allowed directions in the test: todo
- QA2 capability matrix test: for every capability, with it off every endpoint of that module gives 403 and its menu entries are hidden, with it on they work; driven by the capability list, so new capabilities are covered automatically: todo
- QA3 e2e per outlet type: one Playwright test per outlet type (create the business with that type, fill demo data, take and pay one order on the POS, check that switched-off features are not shown); new types must add theirs: todo
- QA4 adapter framework for integrations (needed before online ordering): one interface per outside service (payment gateway, delivery aggregator, WhatsApp, Tally, GST), a fake for tests, contract tests with recorded responses, signed and idempotent webhooks, timeouts and retries, never inside the billing path (billing keeps working when the service is down): todo
- QA5 release watch: after each release, the hourly check reads the error alerts (aider-logs and GitHub, Sentry if reachable); if errors jump, it pauses new roadmap work, tells Mahesh, and suggests rollback (write rollback steps in the runbook): todo

- HANDOVER (before 9 Dec 2026, when Claude Pro ends): docs/handover.md - what runs by itself (runner, queue-watch, Aider), what needed Claude (writing tests and specs, fixing failures), how to write a task file by hand with the templates, how to release, how to roll back, the open roadmap, and what to do if the hourly check stops; link it from AGENTS.md and docs/README.md. Docs only: todo

## Phase 3: modules and schemas
- M1 IModule interface, Program.cs loops modules, endpoint list snapshot test: todo
- M2a-h move each module's database model setup into the module (Billing, Inventory, Loyalty, Menu, Orders, Platform, Reservations, Staff), model snapshot unchanged: todo
- STOP: M3 schema plan (which table goes to which schema) - write docs/schema-plan.md, then wait for Mahesh's review
- STOP: M4a-e move tables into schemas (risky, shop PCs) - wait for Mahesh's go
- M5 frontend module registry, lazy loading: todo
- RELEASE: v2.6.0 (phase 3)

- UPG1 major dependency upgrades (Dependabot PRs #233-#238, not merged because they are major versions; close them once this task is queued): one task per upgrade with full tests and e2e - (a) Font Awesome 6 -> 7: @fortawesome/fontawesome-svg-core, free-solid-svg-icons and react-fontawesome 0.2 -> 3 together; (b) @testing-library/jest-dom 7 -> 8; (c) Scalar.AspNetCore 2 -> 3 (API docs page). Also set .github/dependabot.yml to ignore semver-major updates so only minor and patch updates are opened and auto-merged: todo

## Phase 4 onwards
- STOP: phase 4 (generic core, high risk) - Claude breaks it into tasks first, Mahesh says go
- PLAN phase 5 (stock ledger, several barcodes per item, pg_trgm search, custom fields): break it into tasks in this file from docs/build-plan.md against the current code, then build them: todo
- PLAN phase 6 (GROCERY / KIRANA R1 and DMART-STYLE CHECKOUT, a separate plan and price): scan-first POS, shared product catalog with last known MRP and the BIG starter catalog below, MRP rule, owner price rules, fixed cashier discount list with approval, PLU codes, shelf labels, cashier shifts with X/Z reports, supervisor PIN for voids, customer display, e-bill, grocery and supermarket outlet types; see docs/supermarket-dmart-style.md and docs/architecture.md: todo
- Later, phase 6 (grocery and supermarket): a BIG starter catalog of the products most kirana and DMart-style stores sell (target several thousand items across staples, packaged food, snacks, beverages, personal care, home care, baby care, stationery): barcode, name (English and Gujarati), brand, pack size, unit, category, HSN, GST and last known MRP; built from Open Food Facts India plus a curated list; a new grocery or supermarket store imports it by category in one click, and the Demo data for these types uses it with sample prices: todo (not before phase 6)
- PLAN phase 7 (purchase orders, goods receipt, supplier bills, stock take with a handheld scanner, wastage, batch and expiry, returns with credit note, khata / customer credit): todo
- PLAN phase 8 (PHARMACY: batch and expiry required, Schedule H register, doctor and patient on the bill, drug licence on the invoice, search by salt, substitutes): todo
- PLAN phase 9 (DMART-STYLE SUPERMARKET: offers engine, barcode label scales, auto replenishment, head office product and price master, central purchasing, warehouse, store transfers, supermarket outlet type): todo
- PLAN phase 10 (connectors: event outbox, webhooks, Tally, GSTR-1 export, GST e-invoice; Swiggy and Zomato are ONL4): todo
- RELEASE: after each phase above (one release per phase)

## Online ordering (at the end of the roadmap, before making the repo private)
- ONL1 own online ordering, part 1: a public order page per business (its own link and QR for Instagram and WhatsApp) for pickup and delivery, reusing QR ordering; customer name, phone and address; opening hours; orders go to the POS and kitchen like any other order: todo
- ONL2 own online ordering, part 2: delivery areas and delivery charges, minimum order, order alerts to the shop (WhatsApp or Telegram) and order status for the customer: todo
- STOP: ONL3 online payment - Mahesh opens a payment gateway account (Razorpay, PhonePe or Cashfree) and gives the keys; then pay online, payment webhooks, refunds, reconciliation in day close
- STOP: ONL4 Swiggy and Zomato orders in the POS through a middleware such as UrbanPiper - Mahesh applies as an integration partner first; then orders in, menu and out-of-stock sync out
- ONL5 ONDC (open network) as a seller app, later: todo
- RELEASE: online ordering

## After the whole roadmap
- STOP: PRIVATE repo (Mahesh, 29 Nov: keep public until the roadmap is complete). Before Mahesh switches GitHub to private: self-hosted GitHub Actions runner on his PC (private repos get only 2,000 free minutes a month), drop or replace CodeQL and secret scanning (paid for private repos), server docker login to pull private GHCR images, branch protection needs GitHub Pro; update the runbook and docs
