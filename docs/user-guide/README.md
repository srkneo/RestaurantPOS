# User Guide – AllInOne POS (how to use, non-technical)

This guide explains every part of AllInOne POS (earlier called RestaurantPOS) in plain words: what each screen is for and how to use it step by step. It is written for business owners (restaurant, cafe, bakery, dairy, sweet shop and the other outlet types), managers, cashiers, waiters and kitchen staff, and for Mahesh as the platform owner.

> Version covered: 3.2.3.
> Versions 3.2.4 to 3.2.7 (the Help box) are covered too.

Screens, messages and bills say **business**: a restaurant, cafe, bakery or dairy is each one business.

The front page (/) shows visitors what AllInOne POS does; Login is at the top right. The user guide is public at /guide (no sign-in needed): pick your kind of business to see only the pages you use, or search it. The footer of every screen links to it.

## Your features come from your provider

Your provider (the platform owner) sets the **outlet type** of your business and its **features** (tables, kitchen screen, tokens, QR ordering, feedback, reservations, loyalty, stock and recipes). Menus show only the features your business has, also in a support session; opening the address of a missing page says "This feature is not in your plan. Ask your provider to switch it on." **Admin ▾ → Settings** shows "Outlet type: ... (set by your provider)". Your saved data is kept when a feature is switched off and comes back when it is switched on.

## Who sees what

| Role | What they use | Main menu they see (only the features your business has) |
| --- | --- | --- |
| Owner (Admin) | Everything for their business, including the Activity log | POS, Orders ▾, Kitchen ▾, Menu & stock ▾, Reports ▾, Admin ▾ |
| Manager | Daily running, menu, stock, reports, approvals with PIN | POS, Orders ▾, Kitchen ▾, Menu & stock ▾, Reports ▾ |
| Cashier | Taking orders, bills and payments, day close, expenses, stock entries | POS, Orders ▾, Stock |
| Waiter (captain) | Taking orders at tables, reservations | POS, Reservations |
| Kitchen | Kitchen screen and token screen, stock entries | Kitchen ▾, Stock |
| Platform owner (Mahesh) | All businesses, features, subscriptions, support login, support details, shop licences | Businesses, Licences, Support details, Diagnostics |

## What is new

- **v3.2.7 (2 Jan 2027)**: Help can also do things for you, like cancelling an order or putting a payment right, after a card and your Yes, with Undo.

- **v3.2.6 (31 Dec 2026)**: Help also answers questions about your own orders, bills, prices and stock.

- **v3.2.5 (28 Dec 2026)**: the shop PC starts its free trial by itself, with your mobile number and without a licence key. Sign in there with a short PIN, and copy the backups to your own Google Drive or OneDrive. Dark colours with the moon on top of the page. Send feedback from the menu. Help understands more everyday words.

- **v3.2.4 (27 Dec 2026)**: the Help box, press Alt+H on any page.

- **v3.2.3 (26 Dec 2026)**: put mistakes right (Cash or UPI, expenses, khata payments, supplier bills), cash in and out, find an old bill, two printers.

- **v3.2.2 (25 Dec 2026)**: shop PC for Windows, billing without internet.

- **v3.2.1 (25 Dec 2026)**: Windows apps for restaurants and grocery stores, with printing without a print window.

- **v3.2.0 (25 Dec 2026)**: starter products, product import from Excel, purchase orders, stock take, wastage, batch expiry and credit notes for grocery; supplier bills from a photo and khata reminders.

- **v3.1.0 (23 Dec 2026)**: keyboard for every page, product list while typing at the grocery counter, cashier shifts, manager PIN, customer screen with UPI, e-bill, scale labels and price rules for grocery.

- **v3.0.1 (22 Dec 2026)**: safer scanning, a full-screen grocery counter with keys, and grocery bill numbers for each financial year.

- **v3.0.0 (21 Dec 2026)**: grocery and supermarket billing with barcodes, stock, supplier bills, khata, returns, offers and reports.

- **v2.6.2 (19 Dec 2026)**: launch offer for the first 10 businesses that sign up.

- **v2.6.1 (19 Dec 2026)**: no change on the screens; a tidier database and many more automatic tests.

- **v2.6.0 (18 Dec 2026)**: expiry dates on stock with a 7-day warning list.

- **v2.5.19 (18 Dec 2026)**: delivery orders, coupons and customer groups, pay later, split payment, hold order, advance orders, table view and customer history.

- **v2.5.18 (13 Dec 2026)**: **Bill only (no KOT)** button and **Shift+F9** print just the bill; in the bill window **Paid in cash** / **Paid by UPI** and **Shift+C** / **Shift+U** record the exact amount in one step ([Keyboard shortcuts](keyboard-shortcuts.md)); the Android app opens Open ESC/POS Print Service cleanly.
- **v2.5.17 (13 Dec 2026)**: **KOT & print bill** prints the KOT and the bill together in the browser print window (USB printer in Windows); 58 mm bills keep a gap between Qty, Rate and Amount and no number is cut at the edges.
- **v2.5.16 (13 Dec 2026)**: new Shops and counters price ₹300/month or ₹3,000/year; Customer GST details on bills, Specified premises for hotels and Outside GST dishes; GST report with GSTR-1 download (JSON and Excel CSV); GST lines on the WhatsApp bill and Z report; printed bills with cashier and waiter, add-ons, Total qty, Paid by, You saved and loyalty points; bill header, logo and bill QR; paper width and bill language per device; Set up printer asks how the printer is connected; **Bluetooth speed → Safe** stops symbol printing; **Print logo and pictures on bills** (off: plain text bills).
- **v2.5.15 (11 Dec 2026)**: the whole POS works without a mouse ([Keyboard shortcuts](keyboard-shortcuts.md) with a printable cheat sheet); short codes; KOT & bill in one tap; add-on groups with prices per size; kitchen tickets with type, KOT number, timer and who placed it; Touch size Large; Set up printer helper, auto-print and the printer chip; the AllInOne POS Android app (download from the About page, optional fingerprint lock); service charge never added by default.
- **v2.5.14 (9 Dec 2026)**: kitchen screen with a TV remote or keyboard (arrows, OK, 1-9) and the screen stays on; one printer on the shop PC for every phone (shop PC edition); web side of the Android app printer.
- **v2.5.13 (8 Dec 2026)**: print straight to a Bluetooth (BLE) printer from Chrome on Android or a PC, or to a USB or paired Bluetooth printer on a Windows computer (**Printer on this device → Choose printer**).
- **v2.5.12 (8 Dec 2026)**: paste (Ctrl+V) or drag and drop a dish photo in Add/Edit item; Find photo previews show; POS tiles on PC keep name and price under photos; pair a kitchen screen with a 6-digit code (**Admin ▾ → Staff → Pair kitchen screen**).
- **v2.5.11 (8 Dec 2026)**: **Find photo** works on the live site once the owner adds a free Pixabay key on the server (`PIXABAY_API_KEY` in `~/pos/.env`); server part of kitchen screen pairing with a 6-digit code.
- **v2.5.10 (8 Dec 2026)**: **Reports → Analysis** with sales charts (over time, top items, categories, Cash/UPI, weekdays vs weekend, busy days and hours, items selling more or less); menu item photos (**Upload photo** or **Find photo**) on the menu, POS tiles and QR menu; one-tap Android printing through the free Open ESC/POS Print Service app.
- **v2.5.9 (7 Dec 2026)**: Pay-first billing right after placing an order for token counters and big **TOKEN** numbers on bills; spoken token announcements (English, Hindi or Gujarati) with **Tap to turn on sound** and **Call again** on the Kitchen and Orders screens; unlocked accounts can sign in immediately without waiting out the countdown; ESC/POS thermal print encoder groundwork.
- **v2.5.8 (7 Dec 2026)**: Cash and UPI only across payments, refunds, tips, reports and guides; clear sign-in errors with a 15-minute lockout countdown and unlock buttons on Staff and Businesses; cleaner Subscription card padding; browser error reporting.
- **v2.5.7 (6 Dec 2026)**: UPI QR subscription payments with one-tap "I have paid", two price tiers (₹500/month Full restaurant and ₹200/month Shops and counters), per-business grace days, removed meat & fish shop outlet type (13 types on the front page), and clearer error alerts.
- **v2.5.6 (4 Dec 2026)**: new front page at vyompos.in for visitors with Login at the top right; star dishes as favourites on the Menu page so they come first on the POS; Day report (Z report) is now in the Reports menu.
- **v2.5.5 (3 Dec 2026)**: new outlet types — food truck and fruit and vegetable shop — with demo menus and Gujarati/Hindi names (pages 2, 3, 11); WhatsApp bill link to view/print without signing in (page 3); phone cards and cleaner actions across Menu, operational and admin screens.
- **v2.5.4 (1 Dec 2026)**: pop-up header spacing fixed on "How much?" and all dialogs; Platform **Businesses** screen shows Outlet type, one **Features** button and a **More** menu, with phone cards (page 11).
- **v2.5.3 (1 Dec 2026)**: faster cash payment with Exact / quick note buttons (page 3); send bill directly to the customer's WhatsApp number (page 3); owner-configured quick amounts for kg/litre items (pages 2 and 3); counter orders finish on payment (pages 3 and 5); Create stock item popup with opening stock (page 6); sticky Close (X) on popups and Tip section hidden without Tips; cloud Licence page hidden when not needed.
- **v2.5.2 (30 Nov 2026)**: sell straight from stock from the menu item form (page 6); credit notes put stock back (page 5); Setup checklist and Settings follow your features (page 2).

- **v2.5.1 (30 Nov 2026)**: five new outlet types (sweet and farsan shop, ice-cream parlour, juice bar, tea and coffee stall, pan shop, page 2); stock for items sold by kg or litre takes only the amount sold (page 6); the **How much?** window opens over the POS, also on a phone (page 3); menus hide features that are not in your plan, also in a support session; the footer and About page say AllInOne POS.
- **v2.5.0 (29 Nov 2026)**: your provider sets the outlet type and features; switched-off features disappear from menus and are refused by the server, also on shop PCs offline; owner Settings no longer has outlet type buttons or feature switches; demo data fits the outlet type (page 11); category buttons on the POS take at most two rows.
- **v2.4.2 (28 Nov 2026)**: **Activity log** for the owner (page 8); "Restaurant" is now "Business" on every screen.
- **v2.4.1 (28 Nov 2026)**: support login and the shop PC day code work on the live server.
- **v2.4.0 (28 Nov 2026)**: the app is called **AllInOne POS** on screens, bills, messages and the authenticator app.
- **v2.3.3 (28 Nov 2026)**: **support login** for the platform owner (2 hours, red banner, payments and passwords blocked, logged; page 11) and a shop PC **support day code** (page 10).
- **v2.3.2 (27 Nov 2026)**: bakery and dairy outlet types, selling by kg or litre, cloud menu for shop PCs, authenticator app, change password.

Full list: [CHANGELOG](../CHANGELOG.md).

## The guide, page by page

> 📷 Screenshots: each page marks where a screenshot belongs. They are captured automatically from the test copy of the app (zz-guide-shots.spec.ts) and added to these spots.

[Process note](process-note.md)

[2. First-time setup for a new business (owner)](02-first-time-setup-for-a-new-restaurant-owner.md)

[3. Taking orders and billing (cashier and waiter)](03-taking-orders-and-billing-cashier-and-waiter.md)

[Keyboard shortcuts (work without a mouse, with a printable cheat sheet)](keyboard-shortcuts.md)

[4. Kitchen screen and token screen](04-kitchen-screen-and-token-screen.md)

[5. Orders page, day close and expenses](05-orders-page-day-close-and-expenses.md)

[6. Stock and recipes](06-stock-and-recipes.md)

[7. Reservations](07-reservations.md)

[8. Reports, feedback, accountant exports and Activity log](08-reports-feedback-and-accountant-exports.md)

[9. Guests: table QR ordering and feedback QR](09-guests-table-qr-ordering-and-feedback-qr.md)

[10. Shop PC edition: licence, support day code, updates and backups](10-shop-pc-edition-licence-updates-and-backups.md)

[11. Platform owner guide (Mahesh): businesses, features, demo data, support login](11-platform-owner-guide-mahesh.md)

[12. Common questions and fixes](12-common-questions-and-fixes.md)

[13. Loyalty guests](13-loyalty-guests.md)

[14. Grocery billing (kirana and supermarket)](14-grocery-billing.md)

[16. Windows app](16-windows-app.md)

[17. Shop PC on Windows: billing without internet](17-windows-shop-pc.md)
