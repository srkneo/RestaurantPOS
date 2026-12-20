# Supermarket (DMart style): features and needs

Written 27 Nov 2026. DMart does not publish how its POS works; this list comes from how DMart runs its stores (low prices below MRP, savings shown on the bill, offer items marked "D", fast counters, stock rarely out) and from what supermarket POS systems in India offer. It extends grocery R1 and the phases in [architecture.md](architecture.md).

Built so far (full code queue files): RTL01 product master in `Modules/Retail` (several barcodes per product incl. EAN-13 check, short code, HSN, GST rate, MRP, selling price never above MRP, cost price, unit piece/kg/litre/pack, local Gujarati name for search), behind the `retail` capability, tables in the `retail` schema.

RTL03 grocery bills (server): GST included in prices, owner discount list shared over the lines, HSN-wise CGST/SGST summary, round off to the rupee, "you saved" against MRP, cash and/or UPI only, hold up to 20 bills and resume them at today's prices.

RTL04 grocery counter screen: one scan box (USB or Bluetooth scanner, short code or name incl. Gujarati), `2*code` and `0.750*code` quantities, live total and "customer saves", hold and resume, cash and/or UPI with change, printed tax invoice with MRP, rate, you saved and HSN-wise GST.

RTL05 owner discount list screen and the shared product catalog: makers' EAN-13 barcodes looked up by owners and managers, new shop products sent to a review list that the platform owner approves (brand, pack size, category, last MRP with its date), no selling prices in the catalog.

RTL07 stock: a ledger of moves per outlet (paid bills take stock out, purchase entry brings it in, stock count and damage correct it), reorder level and low-stock list; stock may go below 0 until the purchase is entered.

RTL07 purchase entry: the owner or manager types each supplier bill (supplier, bill number, date, products with quantity, cost and MRP); stock comes in, cost prices and MRP update, and the same supplier bill can't be entered twice.

RTL07 stock screen: Menu & stock > Grocery stock shows stock per product, its value at cost and low stock; the owner counts the shelf, takes damaged goods out with a reason and sets reorder levels.

RTL07 purchase screen: Menu & stock > Supplier bills lists the bills typed, opens each one and enters a new bill by scanning products, with the bill total shown as you type.

RTL08 returns: the owner or manager finds a paid bill by its number and takes goods back; stock comes back in and the money goes back in cash, or by UPI up to what was paid by UPI. Nothing can come back twice.

RTL08 khata: off by default. The owner adds regular customers with a credit limit; only they can buy on khata, and never past their limit. Payments come in cash or UPI, and goods returned from a khata bill can come off the khata.

RTL08 returns screen: Menu & stock > Returns finds a paid bill by its number, takes goods back line by line and tells the owner how much to give back in cash, by UPI or off the khata.

RTL08 khata screen: Grocery billing > Khata lists credit customers with what each owes and can still take; the owner adds customers and limits, and anyone at the counter can take a payment in cash or UPI.

RTL08 khata at the counter: the pay dialog lets the cashier put the rest of a bill on a khata customer, within their limit; the printed bill shows it.

RTL09 reports: the owner sees each day's sales, cash and UPI that came in, khata given and paid back, returns, GST by HSN (returns taken off, also as a CSV for the accountant), the best-selling products and what the stock on hand is worth.

RTL10 shelf labels: the owner prints price labels for the shelf in two sizes, with the selling price large, the MRP and saving, and the barcode.

RTL11 offers: the owner sets "buy 2 get 1 free" or "3 for ₹100" on a product; the counter takes it off that line by itself, before any bill discount, and the bill shows the offer and the saving.

RTL06 outlet type "Grocery store or supermarket" (key grocery): grocery billing, simple counter, shifts and expenses; full price Rs 500 a month or Rs 5,000 a year; opens the grocery counter after sign-in. Self-signup still makes a restaurant; choosing the type at signup and grocery demo data come later.

## 1. Fast checkout (phase 6)

- Scan-first billing screen, works with the keyboard only; a scanner reads 40+ items a minute, so the screen must never slow it down.
- Scan the same item again adds one; a quantity key (for example 6 x scan); repeat last line; remove last line.
- Hold / park a bill and resume it; several counters billing at the same time, each with its own bill number series.
- Carry bag as a chargeable item on one key.
- Payments: cash, UPI (dynamic QR with the amount), card, split payment; cash drawer opens from the printer.
- Customer-facing display showing each line, the total and "You saved".
- Bill: MRP, our price and saving on each line, "D" mark on offer items, "You saved X", GST summary by HSN.
- Optional customer phone number; e-bill by WhatsApp or SMS.

## 2. Loose items and weighing (phase 6 basic, phase 9 scales)

- PLU codes for fruit, vegetables, grains, dry fruits (short numbers typed at the counter).
- Barcode label scales: the weighing section prints a label whose barcode carries the item and the weight or price (EAN-13 starting with 2); the counter only scans it.
- Pre-weighed and labelled packs for fast movers before the rush.
- Price changes pushed to every counter and every scale.

## 3. Pricing and offers (phases 6 and 9)

- See "Pricing, offers and cashier discounts" in [architecture.md](architecture.md): price never above MRP, owner-set price rules, offers engine, cashier discounts from a fixed list with approval and log.
- Shelf label (price tag) printing with MRP, our price and saving; reprint all labels whose price changed today.

## 4. Stock (phase 7, auto-replenish in phase 9)

- Purchase order to supplier, goods receipt (GRN) checked against the PO, supplier bill entry.
- Stock goes down on every sale; stock take with a handheld scanner by aisle; differences need a reason.
- Damage, wastage and expiry write-offs with reasons.
- Batch and expiry: sell oldest expiry first; near-expiry list and markdown price.
- Auto replenishment: minimum and maximum per item and store, reorder suggestions from sales speed, so the shelf is rarely empty.
- Stock transfers between stores and from a warehouse.

## 5. Returns and exchange (phase 7)

- Return against the bill number (scan the bill), reason, credit note or refund, manager approval above a limit; returned stock goes back or to damage.

## 6. Counter control and loss prevention (phase 6)

- Cashier shift: open with cash float, close with a cash count by notes and coins; X report (mid-shift) and Z report (end of shift); difference shown to the manager.
- Void line, void bill and price override need a supervisor PIN; all logged.
- Reports per cashier: voids, discounts, returns, no-sale drawer opens.

## 7. Many stores (phase 9)

- Head office keeps the product and price master and pushes it to all stores (and their counters).
- Central purchasing and a warehouse (distribution centre) that supplies the stores.
- Store-wise and company-wide reports.

## 8. Reports and accounts (phase 4 onwards, grocery in phase 6+)

- Sales by hour, counter, cashier, category and brand; margin by category; fast and slow movers; stock value and ageing; near-expiry.
- GST: HSN summary, GSTR-1 export; Tally export.

## 9. Hardware

- Per counter: PC or tablet, barcode scanner, thermal printer, cash drawer, customer display, UPI QR or card machine.
- Store: barcode label scale(s), label printer for shelf tags and own packs, handheld scanner for stock take, UPS.

## 10. Later

- Online orders picked from the store (like DMart Ready), self-checkout, loyalty (DMart has none; our loyalty module can be switched on per client).
