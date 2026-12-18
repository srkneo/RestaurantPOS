# Product structure: core, feature modules, vertical modules, outlet types

Decided with Mahesh on 30 Nov 2026. AllInOne POS combines shop billing (POS), stock and Tally-like accounting in one app for many kinds of business. Features are split into four layers.

| Layer | What it holds | Notes |
|---|---|---|
| Core (every business) | Business, outlets, users and roles, items, parties (customers and suppliers: GST, PAN, credit limit, credit days, black list, contact and bank details), bills, payments, GST, audit log | Always on |
| Feature modules (switched on per business by the platform) | Tables, kitchen screen, tokens, reservations, QR ordering, feedback, loyalty, stock and recipes, sell by weight, combos, shifts, credit notes, tips, expenses; later Purchases (phase 7), Khata, Accounts (phase 7b) | Capability registry (phase 2): menus, setup steps and settings of a switched-off feature are hidden and the server refuses it |
| Vertical modules (only some outlet types) | Quarry and transport: vehicles and tyre log, weighbridge and challan, delivery sites per party. Tailor: job orders, measurements, advance and balance, ready alert | Planned; requirements are being collected from real shops first |
| Outlet types (presets set by the platform) | Restaurant, cafe, takeaway counter, cloud kitchen, bakery, dairy, the OT1 food counters, later OT2, trader/wholesale, quarry, transport, pharmacy, grocery, supermarket, tailor | An outlet type is only a list of switched-on modules plus settings and demo data; the platform can tick or untick single features per business (type "Custom") |

## Accounts (Tally-like, phase 7b)
- One Accounts module for every outlet type, switched on per business.
- Bills, purchases, receipts, payments, credit notes and the day close post their vouchers automatically (event outbox, never inside the billing path; billing keeps working if accounting is behind). Manual vouchers too.
- Ledgers, day book, outstanding with ageing, trial balance, profit and loss, balance sheet, GST reports (GSTR-1, GSTR-3B, HSN), bank reconciliation, year end and lock date, accountant role. Tally export stays for shops that keep Tally.
- Rules: debits always equal credits; vouchers are never edited silently, only reversed; every change is audited; a CA reviews posting rules and reports before release.
- Needs phase 7 (purchases, supplier bills, khata) first. Roadmap order (30 Nov): phase 5, phase 7, phase 7b, then phase 6.

## Item kinds (G4a, phase 4 option A)

Every row of the items table (`MenuItems`) has a `Kind`: `menu` (a dish, every restaurant item and every row from before G4a), `product` (a retail product) or `service`. The column is `varchar(10)`, default `menu`, and the database refuses any other value (check constraint `CK_MenuItems_Kind`). The values are in `Modules/Menu/ItemKinds.cs`. Only the column exists so far: the screens, the menu sync and the `/api/items` aliases come with G4b and G4c.

## Why one app (modular monolith), not microservices
Shop PC edition runs offline as one app; a bill, stock, loyalty and accounts change in one database transaction; one developer with Aider; one small server is enough. Phase 3 gives every module its own code and schema with architecture tests, so a part can be moved out later if it ever needs separate scaling (online ordering, aggregator webhooks, notifications).

## Restaurant-only fields (G4c, phase 4 option A)

These belong to restaurants only. A retail or service business never fills them, and a future retail module (`Modules/Retail`) may not use them; `RetailGuardTests` (QA1 scan) fails if it does.

| Where | Restaurant-only part |
|---|---|
| Tables | `RestaurantTables` (tables and their QR), `KitchenStations` (kitchen printers and screens), `Reservations`, `OrderCounters` (day-wise token numbers) |
| `KitchenOrders` | `OrderType` dine in, `TableId`, `TokenNumber`, `PreparingAt`, `ReadyAt`, `CalledAt`, `TableFreedAt` |
| `OrderItems` | `StationId`, `StationName`, `Round` (KOT round of a running table) |
| `MenuItems` | `StationId`, `IsVeg` (the veg mark), add-on groups and combos (dishes only) |

Everything else in these tables (name, price, tax, quantity, unit, customer, payments) is shared by every kind of business. In option A they stay where they are; nothing is moved or renamed.

## Market research
- F1 Software Solutions (Ahmedabad): desktop billing + stock + accounting for many business types (quarry, transport, pharma, super mall, garments, restaurant, electronics, spare parts). Feature notes: [research/f1-software-features.md](research/f1-software-features.md). Learn what users need; never copy screens, wording or design.

## Decisions on 29-30 Nov 2026 (details in status.md)
- Mahesh's bugs and improvements go first ("Mahesh's reports" section), bugs before improvements.
- Claude writes all tests; Aider writes only the code that makes them pass.
- How much? window for items sold by kg/litre (FIX4); owner-set quick amounts (WT3).
- Stock: recipes for dishes; items sold as they are take the exact amount sold from one linked stock item (ST5); recipes of kg/litre items count per 1 kg/1 litre sold (FIX5).
- Menus, setup steps and settings follow the switched-on features for every outlet type (FIX6, FIX7).
- WhatsApp bill: customer chooses to give a number; known number sends directly, otherwise a small window asks (WA1).
- Tailor shop and quarry/transport outlet types: waiting for requirements from real shops.
