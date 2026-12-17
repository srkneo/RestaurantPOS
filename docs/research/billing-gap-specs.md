# Billing gaps from the 13 Dec 2026 competitor demo: task specs

Mahesh, 13 Dec 2026: build all 16 gaps found in the competitor demo video (list: the "Top gaps" in the research notes of 13 Dec). These are Mahesh's reports (improvements): they run after TBL1a/TBL1b and before the roadmap tasks. Each task below is one queue file; the runner writes its code and tests from this spec against the current master, one task per run, in the order given.

Our own design: build the behaviour described here with our own screens, words and look (approved style in docs/ui-review.md). Copy nothing from the other product: no names, texts, colours or layouts.

## Rules for every task in this list

- File names: `v2.5-1V<NN>-<ID>-<short-name>.txt` (NN = the order number below), so they sort after `v2.5-1TBL1b` and before the roadmap files (`v2.5-2...`).
- Tests come with the code in the same task: xUnit (in-memory, plus a Postgres test when a migration or money maths changes), Vitest for screens, one Playwright e2e per screen task. Every task has negative tests (wrong role, wrong business, bad input, version conflict where the endpoint takes a version).
- Money: decimal, rounded to paise per line like the bill does; bill maths stays in BillService. Every new amount on a bill is copied onto the bill when it is made, so a reprint never changes.
- New owner settings live in OutletSettings (jsonb), default OFF, so no outlet type changes its behaviour until the owner turns it on (changing outlet type defaults is Mahesh's decision).
- New capability keys (Capabilities.cs) where a task says so: keep the frontend list and CapabilityKeysInSyncTests in sync, hide screens and refuse endpoints (403) when the capability is off.
- Cash and UPI only: never show or mention card.
- Texts in en, gu and hi. Font Awesome icons where they help. Confirm pop-ups only for big owner decisions, never for everyday staff actions.
- Docs in the same task: user guide page 02 (owner settings) or 03 (cashier and waiter), docs/module-map.md where a new file or endpoint is added, and the task's line in docs/status.md.
- A task that fails is fixed and run again (next letter), never parked.

## Order

| NN | ID | What |
|---|---|---|
| 01 | DLV1a | Delivery order type: server |
| 02 | DLV1b | Delivery order type: screens |
| 03 | CHG1a | Packing and delivery charges: server |
| 04 | CHG1b | Packing and delivery charges: screens |
| 05 | HOLD1 | Hold an order and pick it up later (screens only) |
| 06 | OPEN1a | Open item (typed name and price): server |
| 07 | OPEN1b | Open item: screens |
| 08 | COMP1a | Complimentary (no charge) lines or order: server |
| 09 | COMP1b | Complimentary: screens |
| 10 | BOGO1a | Buy one get one in one tap: server |
| 11 | BOGO1b | Buy one get one: screens |
| 12 | MOVE1a | Move one KOT round or some items to another table: server |
| 13 | MOVE1b | Move items: screens |
| 14 | MENU2a | Several menus in one outlet: server |
| 15 | MENU2b | Several menus: screens |
| 16 | SPLIT2a | Split payment equally or by percent: server |
| 17 | SPLIT2b | Split payment: screens |
| 18 | CATD1a | Discount on one category only: server |
| 19 | CATD1b | Category discount: screens |
| 20 | CPN1a | Coupon codes and customer group discounts: server |
| 21 | CPN1b | Coupons and groups: screens |
| 22 | DUE1a | Pay later (due) for restaurants: server |
| 23 | DUE1b | Pay later: screens |
| 24 | SETTLE1 | Quick settle dialog from the table view (screens only) |
| 25 | GUEST1a | Number of guests on dine-in orders and a guests report: server |
| 26 | GUEST1b | Guests: screens |
| 27 | CUST1a | Customer history and reorder: server |
| 28 | CUST1b | Customer history: screens |
| 29 | ADV1a | Advance orders for a later date and time: server |
| 30 | ADV1b | Advance orders: screens |

Dependencies: CHG1 needs DLV1. SETTLE1 needs DLV1 (delivery bills paid on return) and uses DUE1 when it is on. CPN1 groups and CUST1 build on loyalty guests (Customer, with consent). DUE1 needs a loyalty guest. ADV1 uses the Delivery type when it is on. Every "b" task needs its "a" task merged.

## 01 DLV1a: Delivery order type (server)

Written as full code (queue file v2.5-1V01-DLV1a-delivery-server.txt); this section says what it does.

- `OrderType.Delivery` (the order type is stored as text, so no data change for old orders).
- KitchenOrder and Bill: `DeliveryAddress` (max 300). A delivery order needs the customer name, a 10-digit mobile (stored as 10 digits after dropping +91, 91 or 0) and an address of 5 to 300 characters; a table gives 400; a token like takeaway.
- OutletSettings: `DeliveryEnabled` (default false), owner setting in `/api/admin/settings` and sent to the POS by `/api/store/settings`. No new capability, so no outlet-type default changes; Delivery as the default order type needs the switch on.
- Bill: order label "Delivery" and the address copied from the order. Split orders keep the address.
- GET `/api/orders/last-address?phone=` (admin, manager, cashier, waiter): name and address of this business's newest delivery order for that mobile, 204 when none, 400 for a bad number.
- Left for later: a report split by order type (with CHG1 or a report task).
- Tests (xUnit, DeliveryOrderTests): happy path; off 400; missing or bad name, mobile, address 400; address over 300 400; table 400; takeaway ignores an address; bill label and address; last address newest, never another business, unknown 204, bad 400, kitchen 403; settings switch saved, Delivery default refused while off, older screens keep the switch.

## 02 DLV1b: Delivery order type (screens)

Written as full code (queue file v2.5-1V02-DLV1b-delivery-screens.txt).

- POS: a Delivery button next to Dine-in and Takeaway when the setting is on (also /pos?type=Delivery; F4 moves through the types that are on). Delivery shows name, Mobile (10 digits) and Delivery address; leaving the mobile box fills the last address and name when they are empty. Place order says what is missing instead of sending.
- Settings page: Delivery orders switch; Delivery in "POS starts with" only while it is on.
- Orders page: "Delivery · name"; Move, Merge and Split only for dine-in; the done button says Sent out.
- KOT shows Delivery and the address; the bill shows Deliver to with the mobile and the address.
- Left for later: a Delivery button on the table view and an order-type filter on the Orders page.
- Vitest (DLV1bDelivery.test.jsx) with negatives; Playwright dlv1-delivery.spec.ts; user guide 03; texts in en, hi, gu.

## 03 CHG1a: Packing and delivery charges (server)

Built as full code (v2.5-1V03b-CHG1ab-packing-delivery-charges.txt): charges are bill lines with `ChargeKind` (Packing or Delivery) so the tax summary and GST report include them; item sales leave them out; the day report has `PackingCharges` and `DeliveryCharges`. A charge on a regular GST bill takes the highest dish rate on that bill.

- OutletSettings: `PackingCharge` (per order, 0 = off, 0-500) for Takeaway and Delivery; `DeliveryCharge` (per order default, 0 = off, 0-1000) for Delivery. Never on dine-in (charges on dine-in are refused, in line with SVC1: no charge is added without the guest knowing).
- CreateBillRequest: optional `PackingCharge` and `DeliveryCharge` to change or remove (0) the default on this bill; cashier and above.
- Bill: `PackingCharge`, `DeliveryCharge`. They are added after the discount (a discount never reduces a charge), taxed at the bill's GST rate as part of the same supply (regular 5%: CGST + SGST halves; composition and none: no tax), then the round-off. To confirm with a CA (note in the user guide like GST1a).
- Day report and sales report show charges on their own lines, not in item sales; GST report includes them in taxable value.
- Tests: takeaway gets packing only; delivery gets both; dine-in never gets any (negative: request with a charge on dine-in 400); removed charge (0) on one bill; negative or too-high amounts 400; tax maths per mode; discount does not touch charges; reprint shows the same charges after the setting changes; Postgres maths test.

## 04 CHG1b: Packing and delivery charges (screens)

Built as full code (v2.5-1V04b-CHG1bb-charges-screens.txt): the cashier changes or removes a charge in the bill window before pressing Make bill (a printed bill is not changed afterwards); the printed bill and WhatsApp text show the charge lines in the bill language.

- Settings (owner): two amount fields with help text.
- Bill window: Packing and Delivery lines with an edit (pencil) to change or remove for this bill.
- Printed bill and WhatsApp bill page: the two lines above the tax lines.
- Vitest: lines shown only for takeaway/delivery; edit to 0 hides the line; negative amount shows the field error. E2E: delivery bill total includes both charges. User guide 02 and 03.

## 05 HOLD1: Hold an order (screens only)

Built as full code (v2.5-1V05b-HOLD1b-hold-order.txt): F7 holds; a dish that cannot be added on resume is named in a message (not shown struck out).

- POS Hold button (and a free shortcut key; check posKeys.js for clashes and add it to the keys help): puts the current order that is not yet sent to the kitchen aside on this device (lines, type, customer fields, table, notes), and clears the POS. Running table orders already on the server cannot be held (button hidden).
- Held (N) button opens the list: time held, type, table or name, item count, amount. Resume puts it back (if the POS has lines, they are held first). Remove deletes it.
- Kept in the device's local storage per business and outlet, at most 20; works offline. On resume, prices and availability are taken from the current menu: a line whose item is gone or unavailable is shown struck out with a note and not added.
- Vitest: hold and resume keep every field; 21st hold refused with a message; held list is per business (negative: another business's held orders never shown); changed price uses the new price; unavailable item dropped with a note. E2E: hold one order, take another, resume the first and place it. User guide 03.

## 06 OPEN1a: Open item (server)

Built as full code (v2.5-1V06-OPEN1a-open-item-server.txt): the hidden "Open item" is made once per outlet at 5% GST; reports list open lines by their typed names. The PIN is also asked when a cashier edits an order that holds an open line (the whole item list is sent again on an edit).

- An order line can be an open item: `OpenName` (1-60) and `OpenPrice` (> 0, up to the outlet's `OpenItemMaxPrice`, default 2000) instead of a menu item. It is stored against one hidden "Open item" menu item per business (made on first use, never shown on menus, the QR menu or menu lists), with the outlet's normal food tax rate.
- Who: owner and manager; cashier only with a manager PIN (ApprovalService, new rule "open-item"); waiters and QR guests never (400/403).
- Not linked to stock or recipes. Reports list open items under "Open items" with the typed names. Bill line uses the typed name.
- Tests: happy path; cashier without PIN 403; waiter 403; QR guest 400; empty or 61-character name 400; price 0, negative or above max 400; another business's hidden item never used; hidden item not in GET menu.

## 07 OPEN1b: Open item (screens)

Built as full code (v2.5-1V07b-OPEN1bb-open-item-screens.txt): the PIN is asked inside the Open item window and kept in memory for that order only; a held order with an open item asks a cashier for the PIN again when it is placed; a cashier's open item is never kept offline.

- POS Open item button: name, price, quantity, then manager PIN when needed. Settings (owner): Open item max price.
- Vitest: dialog checks (empty name, price above max); PIN asked for a cashier; waiter sees no button. E2E: manager adds "Birthday cake decoration" at 350 and it prints on the bill. User guide 03.

## 08 COMP1a: Complimentary (server)

Built as full code (v2.5-1V08-COMP1a-complimentary-server.txt): `POST /api/orders/{id}/complimentary` with `itemIds` or `wholeOrder`, `reason`, `approverPin` and `free` (false takes it off). The mark is on the order line, so a bill made later, or an unpaid bill worked out again, shows it. The day report has `ComplimentaryValue`. The approval is written to the audit log.

- Mark lines, or the whole order, as complimentary with a reason (3-100 characters, required) and a manager PIN (new approval rule "complimentary"; owner and manager without PIN).
- BillLine: `Complimentary` (bool). Bill: `ComplimentaryValue` (menu value of those lines) and `ComplimentaryReason`. Those lines have amount 0 and no tax on the bill (no price charged; confirm with a CA). Stock, recipes and item quantity reports still count them; sales reports show "Complimentary" value separately from sales and discounts.
- A whole complimentary order gives a bill of 0 that is Paid at once with no payment.
- Only before the bill is paid; afterwards 409. A void works as today.
- Tests: one line free, rest charged with correct tax; whole order 0 and Paid; no reason 400; cashier without PIN 403; waiter 403; paid bill 409; another business's order 404; item report counts free quantity; Postgres maths test.

## 09 COMP1b: Complimentary (screens)

Built as full code (v2.5-1V09-COMP1b-complimentary-screens.txt): the Complimentary panel is in the bill window only (before Make bill, or on an unpaid bill with no payment). It is not on the POS order line menu, because changing an order's dishes builds the lines again and would drop the mark; the user guide says to mark dishes free last.

- On the POS order line menu and in the bill window: Complimentary with reason and PIN; the line shows "Free" and the menu price struck out. Printed bill shows the lines at 0 and a "Complimentary: Rs X (reason)" line.
- Vitest: reason required; PIN for cashier; waiter has no option. E2E: manager makes one dessert free, bill total drops by its price. User guide 03.

## 10 BOGO1a: Buy one get one (server)

Built as full code (v2.5-1V10-BOGO1a-buy-one-get-one-server.txt): `MenuItem.BuyOneGetOne` (menu form, POS menu as `buyOneGetOne`), `CreateBillRequest.ApplyBuyOneGetOne`. Lines of the same dish and size count together; the free pieces go to the first lines. The free price is the size price (or the dish price), never more than the price sold at. Weighed, open and complimentary lines never count. The bill keeps `BuyOneGetOne`, `BuyOneGetOneValue` and each line's `OfferDiscount` (the line's `Discount` is the offer plus its share of the bill discount); an unpaid bill that takes more items keeps the offer. The day report has `BuyOneGetOneValue`. Not yet: the cloud menu sync does not carry the mark.

- MenuItem: `BuyOneGetOne` (bool, owner and manager set it on the menu form).
- CreateBillRequest: `ApplyBuyOneGetOne`. For each eligible dish (same item and same size), half the quantity rounded down is free: shown as a "Buy 1 Get 1" discount on those lines. Add-on prices are not made free.
- It is an owner-set offer, so the cashier discount limit and PIN do not apply to it. A bill discount, if any, applies to what is left after it. Tax on the value after both.
- Tests: qty 2 gives 1 free; qty 3 gives 1 free; qty 1 none; two sizes counted separately; not-eligible dishes untouched; with a 10% bill discount the maths matches; flag off leaves the bill as before; another business's flag not used.

## 11 BOGO1b: Buy one get one (screens)

Built as full code (v2.5-1V11-BOGO1b-buy-one-get-one-screens.txt): the one-tap Buy 1 Get 1 button is in the bill window, where the bill is made (the offer is chosen when the bill is made, like the discount), shown only when the order has a marked dish, with the free count. Menu form tick and list tag; bill window, printed bill and WhatsApp lines.

- Menu form tick "Buy 1 Get 1". POS: a BOGO button, shown only when the order has an eligible dish, with the count of free items; the bill window line "Buy 1 Get 1: -Rs X".
- Vitest: button hidden with no eligible dish; free count correct. E2E: 2 eligible pizzas billed with one free. User guide 02 and 03.

## 12 MOVE1a: Move a KOT round or some items to another table (server)

Built as full code (v2.5-1V12b-MOVE1ab-move-items-server.txt): the answer is `{ source, target }`. A new order on a free table copies the customer, the waiter and the kitchen stage; joining a busy table keeps the slower kitchen stage. Order lines now keep the open item and free dish marks when they move (also for merge and split).

- POST `/api/orders/{id}/move-items` with `TargetTableId`, `Version`, and either `Round` (move that whole KOT round) or `Lines` (order item id and quantity).
- If the target table has an open order, the items join it as a new round; otherwise a new dine-in order (new token) is made on the target table. The kitchen screen gets the change live; no KOT reprint.
- Moving every item leaves the source order empty: it is closed with the reason "Moved to table X" and its table becomes free.
- Refused: billed source or target (409 "Bill printed"), same table, inactive table, quantity above the line, unknown round, old version (409), another business (404). Who may move: the same roles as Move table today. Audit log entry.
- Tests: one round to a busy table; two of five items to a free table; everything moved closes the source; every refusal above.

## 13 MOVE1b: Move items (screens)

Built as full code (v2.5-1V13-MOVE1b-move-items-screens.txt): `MoveItemsDialog.jsx` and `moveItems.js`; the POS button shows under the running-table note, the table view icon on running tables (waiters too). Paid tables that are not freed yet are not offered either.

- POS on a running table: Move items opens a dialog: pick a KOT round or tick items with quantities, then the target table from the table grid (sections from TBL1). Table view: a move icon on running tables opens the same dialog.
- Vitest: round pick moves all its lines; quantity cannot pass the line; billed tables not offered. E2E: move one round from table 1 to table 2 and both table amounts update. User guide 03.

## 14 MENU2a: Several menus in one outlet (server)

Built as full code (v2.5-1V14d-MENU2ad-several-menus-server.txt): menus are per outlet, like categories (`MenuCard`, `MenuCardCategory`). `GET /api/menus` for the POS drop-down, `/api/admin/menus` (owner, manager) to add, change, delete and choose the default (`PUT /api/admin/menus/default`). `GET /api/menuitems` without `menuId` still returns every category. Not in the cloud menu sync yet.

- New `Menus` (business level: Name 1-40, SortOrder, IsActive) and a link of categories to menus (a category can be in several menus). No menus = today's behaviour (all categories).
- OutletSettings: `DefaultMenuId`. GET menu takes `menuId` and returns only that menu's categories and dishes; QR guests see the default menu.
- Owner and manager create, rename, sort, turn off and delete menus (delete only removes the menu, never dishes or categories).
- Later the time-based menu can switch menus by time; not part of this task.
- Migration. Tests: filter by menu; category in two menus; no menus returns all; inactive menu 404 on the POS; cashier cannot edit (403); another business's menu 404; delete keeps categories.

## 15 MENU2b: Several menus (screens)

Built as full code (v2.5-1V15-MENU2b-several-menus-screens.txt): the category ticks are inside each menu's form (`admin/MenusSection.jsx`), not in the category form. The POS loads every dish as before (so the saved menu works offline) and shows only the chosen menu's categories (`components/posMenus.js`).

- Menu page: Menus section (add, rename, order, on/off) and menu ticks per category. POS: a menu drop-down at the top when the outlet has 2 or more active menus, remembered on the device.
- Vitest: drop-down hidden with 0 or 1 menu; switching shows only that menu's categories. E2E: two menus, switch and add a dish from each. User guide 02 and 03.

## 16 SPLIT2a: Split payment equally or by percent (server)

Built as full code (v2.5-1V16b-SPLIT2ab-bill-shares-server.txt) in `Modules/Billing/BillShares.cs`. Two choices made in the code: when the amount due has paise, the paise go on share 1; and a split that would leave a share under 1 rupee is refused (400). Waiters and the kitchen cannot split (403). No database change.

- The bill stays one GST invoice (item split to a new token stays as today). New: GET `/api/bills/{id}/shares?parts=N` (2-20) or `?percents=60,40` (2-10 parts, whole numbers, adding to 100).
- Shares are in whole rupees and add up exactly to the amount still due; the remainder goes to the first shares (100 in 3 = 34, 33, 33).
- Each share is paid as a normal payment (cash or UPI) through the existing payments endpoint. A share slip print (not a tax invoice: "Share 2 of 3 of bill INV-..") is available.
- Tests: shares add up for many totals (random test); percents not adding to 100 400; 1 or 21 parts 400; paid bill 409; part already paid splits only what is due; another business 404.

## 17 SPLIT2b: Split payment (screens)

Built as full code (v2.5-1V17b-SPLIT2bb-bill-shares-screens.txt) in `components/SplitSharesPanel.jsx`. The share slip opens in a small print window from the bill window (no new print page).

- Bill window: Split button with Equally (number of people) or By percent; each share shows its amount, a Paid in cash / Paid by UPI button and a print slip button; the bill is Paid when all shares are paid.
- Vitest: shares shown add up; percent form error when not 100. E2E: 3-way equal split paid in cash, UPI and cash. User guide 03.

## 18 CATD1a: Discount on one category only (server)

Built as full code (v2.5-1V18-CATD1a-category-discount-server.txt): `Modules/Billing/CategoryDiscount.cs`, an optional per-line flag in `BillCalculator.Calculate`, and the bill keeps the category name, percent and reason (migration AddCategoryDiscount). When more items come on an unpaid bill, the rupee discount stays on that category's lines.

- CreateBillRequest: `DiscountCategoryId` and `DiscountReason`. The discount (percent or amount) is shared only over that category's lines; the reason (3-100) is required for a category discount.
- Same limits as the bill discount (cashier maximum percent, manager PIN above it), counted against that category's value.
- Tests: only that category's lines get a discount share; tax after it; amount above the category's value 400; category not on the bill 400; another business's category 400; no reason 400; cashier over limit without PIN 403.

## 19 CATD1b: Category discount (screens)

Built as full code (v2.5-1V19-CATD1b-category-discount-screens.txt): the category list comes from the order's dishes and the POS menu (`components/categoryDiscount.js`); the bill window and the printed bill show Discount (Drinks 10%).

- Bill window discount area: "Whole bill" or a category pick, percent or amount, and a reason. Printed bill: "Discount (Drinks 10%): -Rs X".
- Vitest: category list from the bill's lines only; reason required. E2E: 10% off drinks only. User guide 03.

## 20 CPN1a: Coupon codes and customer group discounts (server)

Built as full code in two parts. v2.5-1V20-CPN1a1-offers-admin-server.txt: `Modules/Billing/Offers.cs` with `Coupon` and `CustomerGroup` (migration AddOffers), `Customer.GroupId`, and `/api/offers` for coupons (add, change, turn off; no delete, so used counts stay), groups (add, change, delete) and putting a guest in a group (`PUT /api/offers/guests/{id}/group`). Managers and owners manage them; `GET /api/offers/guest-group?phone=` is open to the till. The new capability `offers` is in the capability list but not yet in any outlet type preset: which outlet types get it is the owner's decision, so businesses made from a preset have it off until it is switched on. v2.5-1V20-CPN1a2-offers-on-bill-server.txt: `CreateBillRequest.CouponCode` and `UseGroupDiscount` (the screen sends it when the guest's group chip is on); the bill keeps the coupon code or group name and percent (migration AddCouponOnBill). The discount is worked out on what is left after buy one get one, and a coupon or group discount may not make the whole bill free. A zero own discount does not count as a second discount. If the last use was taken by another bill first, paying refuses with a message and the bill stays unpaid.

- Coupons (business level): Code (3-20 letters and digits, unique per business, case does not matter), Percent or Amount, MinBill, MaxDiscount, ValidFrom, ValidTo, MaxUses (empty = no limit), Active. Owner and manager manage them.
- Customer groups (business level): Name (1-40) and DiscountPercent (0-50); a loyalty guest can be in one group. Only guests who gave consent (loyalty Customer) can be grouped.
- CreateBillRequest: `CouponCode`. A bill has one discount: manual, coupon, or the guest's group (the group discount is filled in when the guest is on the order and can be removed). Two at once 400. Owner-set offers skip the cashier limit.
- A use is counted when the bill is paid and given back when that bill is voided. New capability `offers`.
- Migration. Tests: valid coupon; expired, not yet valid, unknown, other business's code, below MinBill, MaxUses reached all 400 with clear messages; MaxDiscount caps; group discount for a grouped guest; coupon plus manual discount 400; void gives the use back; Postgres: two tills using the last use at the same second give one success.

## 21 CPN1b: Coupons and groups (screens)

Built as full code in two parts. v2.5-1V21-CPN1b1-offers-admin-screens.txt: the Offers page (`/admin/offers`, managers, behind the `offers` capability, menu entry under Menu & stock) and the Customer group pick on the Loyalty guests page for managers. v2.5-1V21-CPN1b2-offers-on-bill-screens.txt: the bill window's Coupon code box (Apply asks `GET /api/offers/coupon-check` and shows the server's reason) and the group chip, on by default for a grouped guest when the order has their mobile number; the printed bill names the coupon or group.

- Admin Offers page: coupons list (active, used count) with add, edit, turn off; groups list. Loyalty guest form: group pick.
- Bill window: coupon box with Apply and Clear; group discount shown as a chip that can be removed.
- Vitest: Apply shows the server message on a bad code; chip appears for a grouped guest. E2E: create a coupon and use it on a bill. User guide 02 and 03.

## 22 DUE1a: Pay later (due) for restaurants (server)

- OutletSettings: `DueEnabled` (default false), `MaxDuePerGuest` (default 5000). New capability `due`.
- POST `/api/bills/{id}/due` (cashier and above, Version): an unpaid bill is put on due for a loyalty guest (consent needed, phone known). The bill stays Unpaid with `DueCustomerId` and `DueAt`; the order is closed and the table freed.
- Refused: no guest, guest's dues would pass the maximum (manager PIN allows it), paid or void bill (409), setting off (400), capability off (403).
- GET `/api/dues` (by guest, total, oldest date) and the guest's due bills. Payments on a due bill use the existing payments endpoint on any later day and count in that day's cash and UPI.
- Day report: "Given on due" and "Due collected". Built so phase 7 khata can reuse it.
- Migration. Tests: happy path; every refusal above; part payment leaves the rest due; void removes it from dues; another business never sees the dues; day report lines.

Built as full code: v2.5-1V22-DUE1a-pay-later-server.txt. `Modules/Billing/Dues.cs` (`DueService`, `/api/dues`), bill fields `DueCustomerId`, `DueAt`, `DueAmount`, `DueBy`, `DueApprovedBy` (migration AddBillDue). Settings are `GET /api/dues/settings` (till) and `PUT /api/dues/settings` (owner only; the most one guest can owe is above 0 and at most 10,00,000). The new capability `due` needs `loyalty` and is not in any outlet type preset (the owner's decision). Any guest in the guest list can be chosen: the guest list already needs a phone and consent. Over the limit a cashier needs a manager PIN; managers and owners pass. The order completes like a paid bill, so a dine-in table shows Paid until staff tap Customer left. A bill with a credit note is refused like a void one. "Due collected" counts Cash and UPI received that business day on due bills after they went on due.

## 23 DUE1b: Pay later (screens)

- Bill window: Due button (needs a guest: search by phone or add with consent). Dues page (cashier and above): guests with dues, total, oldest; open a guest to see bills and collect (full or part).
- Vitest: Due needs a guest; limit message shown. E2E: put a bill on due, collect it the next step, dues total back to 0. User guide 03 and 05.

Built as full code: v2.5-1V23-DUE1b-pay-later-screens.txt. Bill window: `DueSection.jsx` shows the Due button only when the `due` capability is on and the owner turned pay later on; `DuePanel.jsx` finds the guest by mobile number or adds them with a consent tick, and asks for a manager PIN when the server says the limit is passed. Dues page `/dues` (cashier and above, menu Orders ▾ → Dues): guests, bills, total and oldest; Open shows the guest's bills, each with an amount (full due by default) and Cash or UPI. Owner settings card in Billing settings. Day report and its WhatsApp summary show Given on due and Due collected when not 0. The E2E checks the guest leaves the list, not a total of 0, because other tests share the database.

## 24 SETTLE1: Quick settle from the table view (screens only)

- Table view: a Settle icon on tables whose bill is printed opens one dialog: amount due, Cash or UPI (Due when DUE1 is on), cash given with change, tip (when tips are on), and Settle. It records the payment(s) and tip with the existing endpoints; the table turns Paid.
- The same dialog opens from the Delivery list for unpaid delivery bills (paid when the rider returns).
- Vitest: change shown; Settle disabled while cash given is less than due; tip only with the tips capability. E2E: settle a printed table bill in cash with change. User guide 03.

Built as full code: v2.5-1V24-SETTLE1-quick-settle.txt. `SettleDialog.jsx` uses the existing endpoints (GET the order's bill, POST payments for the full amount due, POST tips). Table view: a tick icon on Billed tables next to the cash register (the full bill window stays for split, discounts and void). Orders page: Settle on every delivery order that is not cancelled, because a delivery that was sent out is already Completed while its bill can still be unpaid; the window says when there is no bill or it is paid. The tip uses the same method as the payment and is shared (no waiter name). If the payment works and the tip fails, the bill stays paid and a message says to add the tip in the bill window.

## 25 GUEST1a: Number of guests (server)

- KitchenOrder and Bill: `Guests` (1-99, dine-in only). OutletSettings: `AskGuests` = off / optional / required (default off).
- Required and missing on a dine-in order 400; 0 or 100 400; given on takeaway or delivery 400.
- Report "Guests" for a date range: guests, dine-in bills, average spend per guest, by day.
- Migration. Tests: each rule above; report maths; another business's orders not counted.

Built as full code: v2.5-1V25-GUEST1a-guests-server.txt. `Guests` on KitchenOrder and Bill (copied when the bill is made, dine-in only); OutletSettings `AskGuests` ("off" default, "optional", "required"; unknown values read as off) through the normal settings DTO (owner only). Rules in `Modules/Orders/Guests.cs`: 1 to 99, dine-in only, required means a dine-in order without guests is refused, except QR orders from the guest's phone and simple counters, which are never refused for it. Adding a round to a running table does not ask again. `GET /api/reports/guests?from&to` (manager, owner): guests, dine-in bills, bills with guests, their total and average per guest, by day; void bills never count and bills without a number of guests stay out of the average.

## 26 GUEST1b: Guests (screens)

- POS dine-in: Guests box (quick buttons 1-8 and a number field); bill shows "Guests: 4"; Reports page Guests section; setting on the Settings page.
- Vitest: required blocks Place order; optional does not. E2E: dine-in with 4 guests shows on the bill and in the report. User guide 02, 03 and 08.

Built as full code: v2.5-1V26-GUEST1b-guests-screens.txt. `GuestsField.jsx` (buttons 1 to 8 and a box up to 99) sits under the table picker for a new dine-in order only (not when adding to a running table, not on a simple counter); the POS checks the number before Place order and sends `guests` only when the setting is on. Settings page: Ask number of guests (shown when dine-in is on). Bill: a Guests row under the waiter. Reports page: Guests section after the GST section (`GuestReportSection.jsx`).

## 27 CUST1a: Customer history and reorder (server)

- Loyalty guest gets optional Email, Birthday and Anniversary (day and month only), NoMessages (opt-out), Favourite. Only for guests who gave consent; Forget erases all of it.
- GET `/api/customers/{id}/history`: visits, average bill, customer since, top 5 dishes, the last 30 days' orders (date, total, items).
- GET `/api/customers/{id}/reorder?orderId=`: that order's lines with today's prices and availability (unavailable lines flagged), for the POS to add.
- Migration. Tests: history numbers; reorder uses today's price, flags an unavailable dish; another business's guest 404; Forget removes the new fields; bad email or date 400; waiter 403 on edit.

Built as full code: v2.5-1V27-CUST1a-customer-history-server.txt. Details are sent as `details` on POST and PUT `/api/customers` (left out = kept). History and reorder live in `Modules/Billing/CustomerHistory.cs` (Billing already reads Loyalty); only paid bills not cancelled by a credit note count, matched by the guest's mobile number however it was typed. Reorder flags `sold-out`, `removed` (not on this outlet's menu) or `open-item` lines with price 0.

## 28 CUST1b: Customer history (screens)

- POS customer panel: phone lookup shows the guest's name, group and Favourite star; History opens a side panel with the numbers and recent orders, each with Reorder. Loyalty guest form: the new fields.
- Vitest: Reorder adds lines and skips flagged ones with a note. E2E: reorder a guest's last order. User guide 03.

Built as full code: v2.5-1V28-CUST1b-customer-history-screens.txt. `CustomerCard.jsx` sits under the phone field of a new takeaway or delivery order (dine-in has no phone field) and looks the guest up once 10 digits are typed; waiters and outlets without loyalty never look up. `reorderCart.js` merges the lines into the cart (more of a dish already there, never above 99; weighed dishes as their own line). The guest form sends `details` on save. User guide 03 and 13.

## 29 ADV1a: Advance orders (server)

- KitchenOrder: `ScheduledFor` (UTC; from 30 minutes to 60 days ahead), for Takeaway or Delivery. It does not reach the kitchen or take a token until `AdvanceLeadMinutes` before (setting, default 60): a background job releases it then.
- Advance payment: new `OrderAdvance` rows (amount, cash or UPI, time, staff) against the order; when the bill is made they become payments on it. Cancel of an advance order needs a reason; the advance is shown as to be returned (refund through the existing cash out with reason).
- GET orders takes `advance=true` and a date range. New capability `advance-orders`; setting `AdvanceOrdersEnabled` (default false).
- Migration. Tests: time in the past or more than 60 days 400; dine-in 400; advance above the order value 400; kitchen list does not show it before the lead time and does after; advance becomes a bill payment; cancel without reason 400; another business 404.

Built as full code: v2.5-1V29-ADV1a-advance-orders-server.txt. Changed from the plan above: an advance order is its own table (`AdvanceOrder`, with `AdvancePayment` rows; migration AddAdvanceOrders), not a field on KitchenOrder, so no kitchen, table or report query had to change. `AdvanceReleaseWorker` looks every minute and makes the normal order (token, kitchen) `AdvanceLeadMinutes` (15 to 1440, default 60) before it is due, signed in as the staff who booked it; when that fails (sold out, takeaway turned off) the reason is kept as `releaseProblem` and it tries again the next minute, or staff use `POST /api/advance-orders/{id}/release`. List with `GET /api/advance-orders?from=&to=` (outlet dates, up to 62 days). Cash advances are also cash in on the open shift; the day report has `advanceReceived`. On the bill the advance is a new payment method `Advance` (staff can never pick it); a booked order is cancelled with a reason and shows `toReturn`, returned by staff with a cash out. Settings with `GET/PUT /api/advance-orders/settings` (owner only). Booked orders cannot be edited: cancel and book again.

## 30 ADV1b: Advance orders (screens)

- POS Takeaway/Delivery: Advance order switch with date and time and an advance payment. Orders page: Advance tab (today, tomorrow, later). POS top bar: today's advance orders count.
- Vitest: date in the past blocked; tab groups by day. E2E: book a cake for tomorrow with an advance, it shows in the Advance tab. User guide 03 and 05.

Built as full code: v2.5-1V30-ADV1b-advance-orders-screens.txt. POS: **Advance order** button next to Clear (cashier and above, not for a running tab or an edit) shows only when the `advance-orders` capability is on and the owner turned advance orders on; it needs the customer name and 10-digit mobile (and the address for delivery), refuses open items, and asks for the date and time, an advance (0 to the order value) by Cash or UPI and a note. Top bar chip "Advance orders today: N" opens the tab. Orders page: Orders / Advance orders switch; the tab lists today, tomorrow and later with value, advance, status, a release problem and the amount to return, and has Take more advance, Send to kitchen now and Cancel order (reason needed). Owner settings card (on/off and minutes before) in Billing settings. Bills show an Advance payment line; day report and its WhatsApp summary show Advance received when not 0.
