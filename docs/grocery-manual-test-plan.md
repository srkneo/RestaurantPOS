# AllInOne POS: grocery shop manual test plan

Covers the grocery store or supermarket outlet type and the Retail module as specified in queue tasks RTL01 to RTL11c (written 15 Dec 2026). On 15 Dec 2026 none of this is on `master` yet. Run a section only after its task is merged, and check the labels against `ClientApp/src/i18n/en.json` when it lands.

How to use this file:

- Each test has an ID, the role to sign in as, what must be ready first, numbered steps and the expected result.
- Tests marked **(neg)** check that a wrong action is refused cleanly. **(API, neg)** tests send a request straight to the server (browser dev tools or curl while signed in) for rules the screens cannot reach.
- Run a whole section for a feature you changed. Run the **Grocery smoke checklist** at the end before every release that touches grocery.
- When a result differs, write down the test ID, the device, the browser and a screenshot.
- Payments are cash and UPI only. There is no card option anywhere in grocery billing.

Labels in **bold** are the exact words the task files put on the screen. Where a task file defines no label, the step is written in plain words.

Which task each section tests:

| Section | Tasks |
| --- | --- |
| 1 Outlet type and plan (GTYP) | RTL06 |
| 2 Products and barcodes (GPRD) | RTL01, RTL02 |
| 3 Shared product catalog (GCAT) | RTL05b, RTL05c |
| 4 Counter screen (GCTR) | RTL04b |
| 5 Counter discount list (GDSC) | RTL05a |
| 6 Bill maths and GST by HSN (GBIL) | RTL03 |
| 7 Printed grocery bill (GPRT) | RTL04a |
| 8 Stock (GSTK) | RTL07a, RTL07c |
| 9 Supplier bills (GPUR) | RTL07b, RTL07d |
| 10 Returns (GRET) | RTL08a, RTL08c |
| 11 Khata, customer credit (GKHT) | RTL08b, RTL08d, RTL08e |
| 12 Reports (GRPT) | RTL09a, RTL09b |
| 13 Shelf price labels (GLBL) | RTL10 |
| 14 Offers (GOFR) | RTL11a, RTL11b, RTL11c |

---

## 0. Setup before testing

### 0.1 Test businesses (Platform → Businesses → Add business)

| Name | Outlet type | Why |
| --- | --- | --- |
| Test Kirana | Grocery store or supermarket | Main grocery shop. Regular GST, state Gujarat. Two outlets: "Main" and "Outlet 2" (for per-outlet checks) |
| Other Kirana | Grocery store or supermarket | Only for "other business" checks. Owner owner.other@test.local. Give it at least one product of its own |
| Test Restaurant | Restaurant | Business without grocery billing, for "Grocery billing is not switched on for this shop." checks |
| Test Dairy | Dairy | Shows that other shop types keep the POS and the shop plan |

Test Kirana's store details (Admin ▾ → Store): address "Station Road, Vadodara", phone 9825012345, GSTIN 24ABCDE1234F1Z5 (made-up test number), one header line and one footer line.

### 0.2 Users (Admin ▾ → Staff → Add staff), in Test Kirana

| Role | Email | Note |
| --- | --- | --- |
| Owner | owner.kirana@test.local | made with the business |
| Manager | manager.kirana@test.local | PIN 1234 |
| Cashier | cashier.kirana@test.local | |
| Kitchen (optional) | kitchen.kirana@test.local | only for "no access" checks |

Password for every test user: `Test@1234`.

### 0.3 Test products (Menu & stock ▾ → Grocery products, made in GPRD-02 to GPRD-06)

Prices include GST. All products are on sale.

| Id | Product name | Barcodes | MRP | Selling price | GST | HSN | Sold by | Short code |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P1 | Salt 1 kg | 8901000000019 | 28 | 25 | 5% | 2501 | Pack | |
| P2 | Butter 100 g | 8901000000026 | 58 | 56 | 12% | 0405 | Piece | |
| P3 | Biscuits 250 g | 8901000000033, 8901000000040 | 30 | 30 | 18% | 1905 | Pack | |
| P4 | Detergent 1 kg | 8901000000057 | 140 | 130 | 18% | 3402 | Pack | DET1 |
| P5 | Sugar loose | none | 44 per kg | 44 per kg | 5% | 1701 | Kg | SUG1 |
| P6 | Rice 5 kg | 8901000000064 | 450 | 420 | 5% | 1006 | Pack | |
| P7 | Papad local | none | 20 | 20 | 5% | none | Pack | (only for GBIL-05 and GPRT-05) |

Other barcodes used: 2000000000015 (valid, but on no product), 8901000000018 (wrong check digit), 8901000000071 and 2000000000022 (valid, spare).

### 0.4 Other test data

- **Discounts** (Menu & stock ▾ → Grocery discounts): Senior citizen 5%, largest ₹50; Staff 10%, no limit; Regular customer 7.5%, largest ₹20; Damaged pack 10%, no limit; Festival 0.5%, switched off.
- **Supplier bill** (opening stock, GPUR-01): Shree Traders, bill ST/1001, Salt 50 at cost ₹20, Butter 24 at ₹48, Detergent 10 at ₹110, Rice 5 at ₹380. Reorder levels: Butter 10, Rice 3.
- **Khata customers** (Grocery billing ▾ → Khata): Ramesh Patel, 9876500001, limit ₹2,000; Sita Shah, 9876500002, limit ₹500; Mohan Lal, no mobile, limit ₹1,00,000.
- **Offers** (Menu & stock ▾ → Offers): Biscuits 250 g "Buy 2 get 1 free"; Salt 1 kg "3 for ₹70".

### 0.5 Devices

- Desktop or laptop with Chrome and a USB barcode scanner (it types the digits, then Enter). Without a scanner, type the barcode in the scan box and press Enter.
- Phone: Android with Chrome, for the phone layout checks.
- Printer: one thermal printer, or the browser print window and "Save as PDF". The grocery bill is fixed at 72 mm wide.

### 0.6 General rules for every test

- Each section can be run on its own. Its intro and each test's **Pre** line say what must exist first. Lists and drop-downs may show extra rows made by other sections; ignore those rows.
- The worked figures assume the products, prices and offers above. If you changed a price in an earlier test, put it back first.
- After each money test, check that the printed bill matches the screen.
- The business day starts at 4 AM: bills after midnight count for the evening's day.

---

## 1. Grocery outlet type and plan (GTYP)

Role: Owner unless said. Test data: business "Test Kirana" (outlet type Grocery store or supermarket, Regular GST, Gujarat); second business "Other Kirana" (same type) for isolation; a restaurant business "Test Restaurant" and a dairy business "Test Dairy" for comparison. Password for all staff: Test@1234. The spec has no screen labels for the platform's add-business form or the subscription page, so those steps are described plainly.

**GTYP-01 Platform owner adds a grocery business**
Role: Platform owner. Pre: signed in as platform owner.
1. Open the platform page that adds a business.
2. Enter business name "Test Kirana", outlet name "Main", owner name "Kirana Owner", owner email owner.kirana@test.local, password Test@1234.
3. In the outlet type list pick **Grocery store or supermarket** and save.
Expected: the business is created and shows outlet type **Grocery store or supermarket**. Repeat for "Other Kirana" (owner.other@test.local).

**GTYP-02 Outlet type list order and names**
Role: Platform owner.
1. Open the outlet type list on the add-business form.
2. Switch the app language to Gujarati, then Hindi, and open the list again.
Expected: **Grocery store or supermarket** is the last of 14 types, after **Fruit and vegetable shop**. Gujarati shows "કરિયાણાની દુકાન અથવા સુપરમાર્કેટ"; Hindi shows "किराना स्टोर या सुपरमार्केट". All earlier types keep their names and order.

**GTYP-03 Owner sign-in opens the grocery counter**
Pre: GTYP-01 done.
1. Sign in as owner.kirana@test.local.
Expected: the app opens the grocery counter at /retail/billing (not /pos). The scan box **Scan barcode or type code or name** is visible.

**GTYP-04 Cashier and manager sign-in open the grocery counter**
Pre: Test Kirana has manager.kirana@test.local (Manager) and cashier.kirana@test.local (Cashier).
1. Sign in as the cashier. 2. Sign out; sign in as the manager.
Expected: both land on /retail/billing. (The spec's unit test covers owner and cashier only; manager is expected to behave the same.)

**GTYP-05 Restaurant and other shops still open the POS**
1. Sign in as the owner of Test Restaurant (tables on). 2. As platform owner switch on **Grocery billing** for Test Restaurant; sign in again as its owner. 3. Sign in as the owner of Test Dairy.
Expected: all three open /pos, not /retail/billing. A business with tables stays on the POS even with grocery billing on.

**GTYP-06 Kitchen-only user is not sent to the grocery counter**
Pre: a user in Test Kirana whose only role is Kitchen.
1. Sign in as that user.
Expected: the kitchen screen (/kitchen) opens, not /retail/billing.

**GTYP-07 Restaurant parts are off for a grocery store (neg)**
1. Signed in as owner of Test Kirana, open every menu.
2. Type /tables, /kitchen and the tokens and reservations pages in the address bar.
Expected: no tables, kitchen screen, tokens or reservations in the menu; the typed pages are refused or not shown. **Grocery products** is in the menu.

**GTYP-08 Settings preset of a new grocery business**
1. Open the outlet settings of Test Kirana.
Expected: dine-in off, takeaway on, simple counter on, kitchen screen off, "takeaway needs a name" off. Other settings (for example max item quantity) keep their defaults.

**GTYP-09 Pay later and advance orders start off (neg)**
1. Look for **Dues** in the menu. 2. Type /dues in the address bar. 3. Open the advance orders page.
Expected: neither is offered; the dues settings are refused (the server answers 403). The owner can switch them on later in settings (user guide); this is not set by the outlet type.

**GTYP-10 No outlet type turns on pay later or advance orders**
Role: Platform owner.
1. Add one business of each other type (Restaurant, Café, Dairy, Fruit and vegetable shop).
2. Sign in as each owner and look for **Dues** and advance orders.
Expected: off for every type.

**GTYP-11 Grocery store is on the full plan**
1. As owner of Test Kirana open the subscription page.
Expected: plan tier "full", regular price Rs 500 a month and Rs 5,000 a year (a launch offer, if set, is shown separately).

**GTYP-12 Dairy stays on the shop plan**
1. As owner of Test Dairy open the subscription page.
Expected: shop plan, Rs 300 a month. Nothing changed by the grocery type.

**GTYP-13 Platform owner moves a grocery shop to the shop price by hand**
Role: Platform owner.
1. Open Other Kirana and set its price tier to the shop plan; save.
2. Sign in as owner.other@test.local and open the subscription page.
Expected: shop plan, Rs 300 a month. Test Kirana still shows Rs 500 / Rs 5,000.

**GTYP-14 Pricing page text**
1. Open the pricing page (signed out) in English, then Gujarati, then Hindi.
Expected: the full plan reads exactly "Restaurant, café or cloud kitchen with tables and kitchen screen, or a grocery store or supermarket with scan billing, stock and supplier bills." Gujarati and Hindi texts contain "સુપરમાર્કેટ" / "सुपरमार्केट". The shop plan text does not mention grocery.

**GTYP-15 Self-signup as a grocery store**
1. Open the public sign-up page and press **Start free trial** without choosing a type.
2. Pick **Grocery store or supermarket**, fill in the form and start the trial.
Expected: step 1 says "Choose your type of business." and makes no business. Step 2 opens the new business as a grocery store: grocery billing is on, tables and kitchen screen are off.

**GTYP-16 First bill smoke test**
Pre: P1 Salt 1 kg added (GPRD-02).
1. Sign in as owner; the grocery counter opens.
2. In **Scan barcode or type code or name** scan 8901000000019 (or type it and press Enter).
3. Click **Take payment**, type 50 in **Cash**, click **Save bill**.
Expected: line "Salt 1 kg" with quantity 1; total ₹25.00; after cash 50 the check shows "Give back ₹25.00"; the receipt shows "Salt 1 kg". Payment is cash (UPI also allowed), never card.

**GTYP-17 Features fail to load (neg)**
1. Block the request /api/me/capabilities (browser dev tools, request blocking) and sign in as owner of Test Kirana.
Expected: the app opens /pos instead of the grocery counter (safe fallback). Unblock and sign in again: /retail/billing opens.

**GTYP-18 Other business is not affected**
1. Sign in as owner of Other Kirana.
Expected: it also opens /retail/billing, but shows none of Test Kirana's products or bills (see GPRD-21).

---

## 2. Grocery products and barcodes (GPRD)

Role: Owner unless said. Screen: **Menu & stock ▾ → Grocery products** (/retail/products). Products (all on sale):

| Id | Product name | Barcodes | MRP | Selling price | GST | HSN | Sold by | Short code |
|---|---|---|---|---|---|---|---|---|
| P1 | Salt 1 kg | 8901000000019 | 28 | 25 | 5% | 2501 | Pack | |
| P2 | Butter 100 g | 8901000000026 | 58 | 56 | 12% | 0405 | Piece | |
| P3 | Biscuits 250 g | 8901000000033, 8901000000040 | 30 | 30 | 18% | 1905 | Pack | |
| P4 | Detergent 1 kg | 8901000000057 | 140 | 130 | 18% | 3402 | Pack | |
| P5 | Sugar loose | none | 44 | 44 | 5% | 1701 | Kg | SUG1 |
| P6 | Rice 5 kg | 8901000000064 | 450 | 420 | 5% | 1006 | Pack | |

**GPRD-01 Empty product list**
Pre: Test Kirana has no products.
1. Open **Menu & stock ▾ → Grocery products**.
Expected: title **Grocery products**, search box "Search by name, short code or barcode", **Find** and **Add product** buttons, and the message "No products yet. Add the first one, or scan its barcode in the form."

**GPRD-02 Add a product with all fields**
1. Click **Add product**.
2. **Product name** "Salt 1 kg"; **Name in Gujarati or Hindi** "મીઠું"; **HSN code** 2501; **GST rate (included in price)** 5%; **MRP (₹)** 28; **Selling price (₹)** 25; **Cost price (₹)** 22; **Sold by** Pack; **Barcodes (one per line)** scan 8901000000019; **On sale** ticked.
3. Click **Save product**.
Expected: toast "Salt 1 kg saved."; the dialog closes and the list reloads. Row: "Salt 1 kg" with "મીઠું" under it; Codes "8901000000019"; MRP "₹28.00"; Price "₹25.00 / Pack" with "Customer saves ₹3.00"; GST "5% · HSN 2501"; Status "On sale".

**GPRD-03 Form defaults and hints**
1. Click **Add product** and look at the form.
Expected: title **Add product**; **GST rate (included in price)** shows 5%; **Sold by** shows Piece; **On sale** is ticked. Hints: "Type it at the counter for loose items." (Short code), "Never more than the MRP." (Selling price), "Only owners and managers see this." (Cost price), "Scan each barcode here. The scanner starts a new line by itself." (Barcodes). GST options: 0%, 0.25%, 1.5%, 3%, 5%, 12%, 18%, 28%, 40%. Sold by options: Piece, Kg, Litre, Pack.

**GPRD-04 Product with two barcodes**
1. Add P3 "Biscuits 250 g" with barcodes 8901000000033 and 8901000000040 (scan both; each scan starts a new line). MRP 30, selling price 30, GST 18%, HSN 1905.
Expected: saved. Codes column "8901000000033 +1 more". No "Customer saves" line (MRP = price). GST "18% · HSN 1905".

**GPRD-05 Loose product sold by kg with a short code**
1. Add P5: name "Sugar loose", **Short code** "sug1", HSN 1701, GST 5%, MRP 44, selling price 44, **Sold by** Kg, no barcode.
Expected: saved; Codes "SUG1" (stored upper case); Price "₹44.00 / Kg"; no "Customer saves" line.

**GPRD-06 Add the rest of the test products**
1. Add P2, P4 and P6 from the table (P6 **Sold by** Pack).
Expected: each toast "<name> saved."; P2 "Customer saves ₹2.00", P4 "Customer saves ₹10.00", P6 "₹420.00 / Pack" and "Customer saves ₹30.00". List sorted by name A to Z.

**GPRD-07 Search by name, local name, short code and barcode**
1. In the search box type "salt", click **Find**. 2. "SALT". 3. "મીઠું". 4. "sug1" and press Enter. 5. Scan 8901000000040.
Expected: 1-3 show only Salt 1 kg; 4 shows only Sugar loose; 5 shows only Biscuits 250 g (second barcode works).

**GPRD-08 Search with no match (neg)**
1. Scan 2000000000015 into the search box. 2. Search "xyz".
Expected: "No product matches 2000000000015." and "No product matches xyz." Clearing the box and clicking **Find** lists all products again.

**GPRD-09 Edit a product**
1. On Salt 1 kg click **Edit**.
2. Check the form, change **Selling price (₹)** to 26, click **Save product**.
Expected: dialog title "Edit Salt 1 kg"; boxes show the saved values (barcodes one per line, cost price 22). After save: toast "Salt 1 kg saved."; Price "₹26.00 / Pack", "Customer saves ₹2.00". The "Scan the maker's barcode" box is not shown when editing.

**GPRD-10 Replace barcodes on edit**
1. Edit Biscuits 250 g; delete the line 8901000000040; save.
2. Search 8901000000040.
3. Add a new product "Biscuits 250 g promo" (MRP 30, price 28) with barcode 8901000000040.
Expected: Codes column now "8901000000033" only; search says "No product matches 8901000000040."; step 3 saves (the freed code can be reused).

**GPRD-11 Switch a product off and on**
1. Edit Detergent 1 kg, untick **On sale**, save.
2. At the grocery counter scan 8901000000057.
3. Edit it again, tick **On sale**, save; scan again at the counter.
Expected: row Status "Not on sale" (still listed on Grocery products); the counter does not find it (no product has this barcode). After switching on, Status "On sale" and the counter adds it.

**GPRD-12 Price boxes checked on screen (neg)**
In **Add product** with name "Test item":
1. MRP 55, selling price 58. 2. MRP empty, price 50. 3. MRP "fifty", price 50. 4. MRP 55, price empty. 5. MRP 55, price 50, cost price "abc".
Expected: 1 shows "The selling price cannot be more than the MRP."; 2-5 show "Enter the MRP and selling price, using numbers only in the price boxes." Nothing is sent or saved; the dialog stays open.

**GPRD-13 Price rules checked by the server (neg)**
In **Add product** with name "Test item":
1. MRP 0, price 0. 2. MRP -5, price -10. 3. MRP 50, price 0. 4. MRP 50, price 45, cost -1. 5. MRP 1000001, price 100.
Expected: 1 and 2 "Enter the MRP (more than 0)."; 3 "Enter the selling price (more than 0)."; 4 "The cost price cannot be below 0."; 5 "The MRP can be at most ₹10,00,000." (GAP03a). Nothing saved.

**GPRD-14 Price boundaries (pass)**
1. Add "Edge item" MRP 50, price 50, cost 0. 2. Edit it: MRP 1000000, price 999999.99. 3. Edit it: MRP 28.125, price 25.
Expected: all save. Step 1 shows no saving line; step 3 MRP is stored rounded to 2 places, half up (₹28.13, GAP03a).

**GPRD-15 Name checks (neg)**
1. Leave **Product name** empty (or type only spaces) and save. 2. Paste 250 characters into **Product name** and **Name in Gujarati or Hindi**.
Expected: 1 refused: the browser asks to fill the box, or the dialog shows "Enter the product name." Nothing saved. 2 each box stops at 200 characters.

**GPRD-16 HSN code checks (neg)**
1. HSN "17". 2. "17011". 3. "17A1". 4. Paste "123456789".
Expected: 1-3 refused with "The HSN code must be 4, 6 or 8 digits." Nothing saved. 4 the box stops at 8 digits. HSN 1701, 170199 and 17019910 all save.

**GPRD-17 Short code checks (neg)**
1. Short code "SUG 1". 2. "SUG@1". 3. Paste 25 characters. 4. New product "Sugar 1 kg pack" with short code "SUG1" (already on Sugar loose).
Expected: 1-2 "The short code can be at most 20 letters, digits or dashes."; 3 the box stops at 20; 4 "Short code SUG1 is already used by another product." Nothing saved.

**GPRD-18 Barcode format checks (neg)**
On a new product (MRP 50, price 45) put in **Barcodes (one per line)**:
1. "ab". 2. "AB CD". 3. 33 characters of letters and digits. 4. 8901000000018. 5. 11 different codes (OWN-1 to OWN-11).
Expected: 1 "Barcode AB must be 3 to 32 letters, digits or dashes."; 2 "Barcode AB CD must be 3 to 32 letters, digits or dashes."; 3 same message with that code; 4 "Barcode 8901000000018 is not a valid EAN-13 code. Check the last digit."; 5 "A product can have at most 10 barcodes." Nothing saved. Ten codes save.

**GPRD-19 Barcode already on another product (neg)**
1. New product "Biscuits copy" (MRP 30, price 28) with barcode 8901000000033.
2. New product "Detergent copy" (MRP 140, price 130) with 8901000000057 while Detergent 1 kg is switched off (GPRD-11 step 1).
Expected: 1 "Barcode 8901000000033 is already on Biscuits 250 g."; 2 "Barcode 8901000000057 is already on Detergent 1 kg." (switched-off products keep their barcodes). Nothing saved.

**GPRD-20 Barcode box tidies the list**
1. In **Barcodes (one per line)** type " own-9 , OWN-9" then a blank line then "x12"; save (MRP 20, price 18, name "Tidy item").
Expected: saved with two codes OWN-9 and X12 (upper case, commas and lines both split, blank lines and the repeat dropped). Editing shows them one per line. (The server message "The same barcode is in the list twice." cannot be reached from the screen because the screen drops repeats.)

**GPRD-21 Other business sees nothing (isolation)**
Pre: Test Kirana has P1-P6.
1. Sign in as owner of Other Kirana; open **Grocery products**. 2. Search 8901000000019 and "salt". 3. Add "Biscuits 250g" there with barcode 8901000000033, MRP 30, price 29.
Expected: 1 "No products yet. Add the first one, or scan its barcode in the form."; 2 "No product matches 8901000000019." and "No product matches salt."; 3 saves (the same maker barcode may be in two businesses). Test Kirana's Biscuits price stays ₹30.00.

**GPRD-22 Manager can keep products**
Role: Manager (manager.kirana@test.local).
1. Open **Menu & stock ▾ → Grocery products**; edit Butter 100 g and change price to 55; add "Tea 250 g" (MRP 120, price 115).
Expected: allowed; cost price is visible in the form; both save with the "<name> saved." toast.

**GPRD-23 Cashier cannot open or change products (neg)**
Role: Cashier.
1. Look for **Grocery products** in the menu. 2. Type /retail/products in the address bar. 3. At the grocery counter scan 8901000000019.
Expected: 1 not in the menu; 2 page not opened (not allowed for the role); 3 the counter finds Salt 1 kg. The cashier never sees the cost price anywhere (API answers costPrice null for a cashier; adding a product as cashier is refused with 403).

**GPRD-24 Business without grocery billing (neg)**
1. Sign in as owner of Test Restaurant (grocery billing off) and type /retail/products.
Expected: the page shows "Grocery billing is not switched on for this business." and no **Add product** button (or the route is not offered at all).

**GPRD-25 Load failure**
1. Stop the server (or block /api/retail/products) and open **Grocery products**. 2. Start it again and click retry.
Expected: an error message with a retry button; after retry the list shows.

**GPRD-26 More than 50 products (gap check)**
1. Add products until Test Kirana has 51 or more; open **Grocery products** without a search.
Expected per spec: only the first 50 by name are listed and there is no next-page control; searching still finds the others. Log as a gap if confirmed.

---

## 3. Shared product catalog (GCAT)

Role: Owner unless said. The shared catalog is filled only by the platform owner approving shop products. The spec has no review screen, so platform steps use the API (Swagger or an API tool) signed in as platform owner: list GET /api/catalog/suggestions (optional ?status=waiting|approved|rejected), approve POST /api/catalog/suggestions/{id}/approve (body may set name, localName, brand, packSize, unit, category, hsn, gstRate, mrp), reject POST /api/catalog/suggestions/{id}/reject. Pre: catalog empty; GPRD-02 to GPRD-06 done in Test Kirana (P1-P6).

**GCAT-01 New maker barcodes go to the review list**
Role: Platform owner.
1. GET /api/catalog/suggestions.
Expected: one waiting row per maker barcode Test Kirana saved: 8901000000019 (Salt 1 kg), 8901000000026, 8901000000033, 8901000000040 (both "Biscuits 250 g"), 8901000000057, 8901000000064. Each has fromShop "Test Kirana", name, unit, hsn, gstRate, mrp (shop's MRP, e.g. 28 for Salt), status "waiting", inCatalog false, and no sellingPrice or costPrice field. Sugar loose (no barcode) and shop codes like OWN-9, X12 are not listed. If GPRD-21 ran, there is also an "Other Kirana" row for 8901000000033.

**GCAT-02 Only once per shop while waiting**
1. In Test Kirana, edit Biscuits 250 g and remove 8901000000040 (if not done in GPRD-10).
2. Add "Biscuits 250 g promo" with 8901000000040.
3. Platform owner lists waiting rows.
Expected: still one waiting row for 8901000000040 from Test Kirana.

**GCAT-03 Second shop adds the same product**
1. In Other Kirana add "Butter 100g" with 8901000000026 (MRP 58, price 57).
2. Platform owner lists waiting rows.
Expected: two waiting rows for 8901000000026, one with fromShop "Test Kirana", one with "Other Kirana".

**GCAT-04 Review list filter (neg)**
Role: Platform owner.
1. GET ?status=approved. 2. ?status=rejected. 3. ?status=Waiting. 4. ?status=maybe.
Expected: 1-2 empty lists at first; 3 same as no filter; 4 refused (400) with "Status must be waiting, approved or rejected."

**GCAT-05 Approve fills the catalog and answers duplicates**
Role: Platform owner.
1. Approve the Test Kirana row for 8901000000026 with brand "Amul", packSize "100 g", category "Dairy".
2. GET waiting rows; GET ?status=approved.
Expected: 1 returns the catalog item: barcode 8901000000026, name "Butter 100 g", brand "Amul", packSize "100 g", category "Dairy", hsn 0405, gstRate 12, lastMrp 58, mrpSeenOn = the date the suggestion was made (UTC), no selling price. 2 no waiting rows for 8901000000026; both its rows (Test Kirana and Other Kirana) are approved with inCatalog true.

**GCAT-06 Approve with no changes**
Role: Platform owner.
1. Approve the 8901000000019 row with an empty body {}. 2. Approve the 8901000000033 and 8901000000057 rows the same way.
Expected: items created from the shop's data (e.g. "Salt 1 kg", hsn 2501, gst 5, unit pack, lastMrp 28); brand, pack size and category empty.

**GCAT-07 Approve checks (neg)**
Role: Platform owner. On the waiting 8901000000040 row send:
1. gstRate 7. 2. hsn "34A1". 3. mrp -1. 4. mrp 1000001. 5. unit "box". 6. brand of 101 characters. 7. packSize of 41. 8. category of 61. 9. localName of 201. 10. name of 201.
Expected: each 400 with, in order: "GST rate must be one of the GST slabs."; "HSN must be 4, 6 or 8 digits."; "MRP must be more than 0 and at most 10,00,000." (3 and 4); "Unit must be piece, kg, litre or pack."; "Brand must be at most 100 characters."; "Pack size must be at most 40 characters."; "Category must be at most 60 characters."; "Local name must be at most 200 characters."; "Name must be 1 to 200 characters." Nothing saved; the row stays waiting.

**GCAT-08 Decided or missing suggestion (neg)**
Role: Platform owner.
1. Approve the 8901000000026 row again. 2. Approve id 9999. 3. Reject id 9999.
Expected: 1 409 "This suggestion is already decided."; 2 and 3 404.

**GCAT-09 Reject keeps a product out**
Role: Platform owner, then Owner.
1. Reject the 8901000000064 (Rice) row. 2. Reject it again. 3. Approve it. 4. GET ?status=rejected. 5. As Test Kirana owner, in **Add product** scan 8901000000064 into **Scan the maker's barcode**.
Expected: 1 204 (no body); 2 and 3 409 "This suggestion is already decided."; 4 lists the Rice row; 5 "This barcode is not in the shared product list yet. Type the details; after you save, it goes for review."

**GCAT-10 After a rejection another shop can suggest again**
1. In Other Kirana add "Rice 5kg" with 8901000000064. 2. Platform owner lists waiting rows.
Expected per spec: a new waiting row for 8901000000064 from Other Kirana (a rejection does not block other shops).

**GCAT-11 No new suggestion once in the catalog**
1. In Other Kirana add "Detergent 1kg" with 8901000000057 (approved in GCAT-06).
Expected: product saves; no new waiting row for 8901000000057.

**GCAT-12 Scan fills the add form from the shared list**
Role: Owner of Other Kirana. Pre: Salt 1 kg approved (GCAT-06) and not yet added in Other Kirana.
1. **Menu & stock ▾ → Grocery products → Add product**.
2. In **Scan the maker's barcode** scan 8901000000019 (scanner sends Enter).
Expected: note "Filled from the shared product list. MRP last seen on <YYYY-MM-DD>: check it on the pack and type your price."; **Product name** "Salt 1 kg"; **HSN code** 2501; **GST rate (included in price)** 5%; **Sold by** Pack; **MRP (₹)** 28; **Selling price (₹)** empty; **Barcodes (one per line)** 8901000000019; the scan box is empty again. The form is not saved by the Enter.
3. Type selling price 27 and click **Save product**.
Expected: toast "Salt 1 kg saved."; no new review row (already in the catalog).

**GCAT-13 Fill keeps what the owner already typed**
1. **Add product**: type name "Butter small", MRP 60, choose GST 18% and **Sold by** Kg, barcodes "OWN-5".
2. Type 8901000000026 in the scan box and click **Fill**.
Expected: name stays "Butter small", MRP stays 60; HSN fills 0405; GST becomes 12% and Sold by becomes Piece (always taken from the list); Local name stays empty if the list has none; Barcodes "OWN-5" and 8901000000026 on two lines. Scanning 8901000000026 again does not add it twice.

**GCAT-14 Unknown maker barcode in the scan box (neg)**
1. **Add product**, scan 2000000000015 into **Scan the maker's barcode**.
2. Fill name "Shop pack", MRP 20, price 18; save.
3. Platform owner lists waiting rows.
Expected: 1 note "This barcode is not in the shared product list yet. Type the details; after you save, it goes for review."; the code is added to **Barcodes (one per line)**, other boxes stay empty, scan box clears. 2 saves. 3 a waiting row for 2000000000015.

**GCAT-15 Not a maker barcode in the scan box (neg)**
1. Scan or type 12345 and press Enter. 2. 8901000000018. 3. SUG1.
Expected: each shows the red alert "The shared catalog has only makers' 13-digit EAN barcodes."; the code stays in the scan box and is not added to the barcodes; nothing else changes.

**GCAT-16 Scan box behaviour**
1. Open **Add product**: look at **Fill**. 2. Click **Cancel**, open **Add product** again after a lookup. 3. Click **Edit** on any product.
Expected: 1 **Fill** is disabled while the box is empty; hint "We fill the name, HSN, GST and last MRP from the shared product list. You type your price." 2 box and note are cleared. 3 no scan box in the edit form.

**GCAT-17 Lookup fails on the network (neg)**
1. In **Add product** type 8901000000019, block /api/catalog/barcode (dev tools) and click **Fill**.
Expected: a red network error alert; the form is unchanged; unblock and **Fill** works.

**GCAT-18 Lookup and search by API**
Role: Manager (Test Kirana).
1. GET /api/catalog/barcode/8901000000026. 2. GET /api/catalog?q=butter, ?q=AMUL, ?q=8901000000026. 3. ?q=rice.
Expected: 1 the Amul butter item with brand, pack size, category, lastMrp 58 and mrpSeenOn; no sellingPrice or costPrice fields. 2 each returns Butter 100 g (name and brand are case-insensitive; Gujarati local names searchable as typed). 3 empty (Rice was rejected). At most 20 rows are returned.

**GCAT-19 Lookup and search checks (neg)**
Role: Owner.
1. GET /api/catalog/barcode/12345. 2. /api/catalog/barcode/8901000000018. 3. /api/catalog/barcode/2000000000022 (valid EAN not in the list). 4. GET /api/catalog?q=a. 5. GET /api/catalog with no q.
Expected: 1-2 400 "The shared catalog has only makers' 13-digit EAN barcodes."; 3 404 "This barcode is not in the shared catalog yet."; 4-5 400 "Type at least 2 letters to search the shared catalog."

**GCAT-20 Who can use the catalog (neg)**
1. As Cashier: GET /api/catalog/barcode/8901000000019 and /api/catalog?q=salt. 2. As Owner and Manager: GET /api/catalog/suggestions, POST approve and reject on any id. 3. As owner of Test Restaurant (grocery billing off): GET /api/catalog/barcode/8901000000019.
Expected: all refused with 403. Only the platform owner sees and decides the review list.

**GCAT-21 Shop prices are never shared**
1. Test Kirana sells Salt at 26 and Other Kirana at 27.
2. As Other Kirana owner look up 8901000000019; as platform owner read the approved rows.
Expected: only lastMrp 28 and its date; no selling or cost price of either shop anywhere in the catalog or the review list.

**GCAT-22 Adding a maker barcode on edit (gap check)**
1. Edit Sugar loose in Test Kirana, add barcode 8901000000071 (valid EAN), save.
2. Platform owner lists waiting rows.
Expected per spec: no waiting row (only new products are sent for review). Log as a gap if the business expects edits to be suggested too.

---

## 4. Grocery counter screen (GCTR)

Role: Cashier unless said. Business "Test Kirana" (outlet type Grocery store or supermarket), products P1-P6 as in the shared test data, no discounts set up unless said. Screen: **Grocery billing** (route /retail/billing). Money shows as ₹ with 2 decimals. There are no function-key shortcuts on this screen: the scanner (or the keyboard) types into the scan box and Enter adds the item.

**GCTR-01 Counter opens after sign-in**
Role: Cashier. Pre: no held bills.
1. Sign in as cashier.kirana@test.local / Test@1234.
2. Look at the screen without clicking anything.
3. Sign out, sign in as manager.kirana@test.local, then as owner.kirana@test.local, and repeat step 2 each time.
Expected: each user lands on the counter, title **Grocery billing**. The cursor already blinks in the box **Scan barcode or type code or name**, with the hint "Type 2*code for 2 pieces, or 0.5*code for half a kg." below it. The lines area says "Scan the first item to start the bill." The right side shows **Items** 0, **MRP total** ₹0.00, **To pay** ₹0.00. **Take payment**, **Hold bill** and **Clear bill** are greyed out; **Held bills (0)** can be pressed. **Shop discount** shows **No discount** and is greyed out (no discounts exist yet).

**GCTR-02 Scan the first item**
Pre: counter open, empty bill.
1. With the scanner, scan P1 Salt 1 kg (8901000000019; the scanner types the digits and presses Enter).
Expected: one line appears: Item "Salt 1 kg", **Qty** 1, **MRP** ₹28.00, **Rate** ₹25.00, **Amount** ₹25.00, and a × button. Right side: **Items** 1, **MRP total** ₹28.00, **To pay** ₹25.00, "Customer saves ₹3.00". The scan box is empty again and keeps the cursor. **Take payment**, **Hold bill** and **Clear bill** are now active.

**GCTR-03 Same product again adds to its line (also by its second barcode)**
Pre: empty bill.
1. Scan P3 Biscuits 250 g by 8901000000033.
2. Scan P3 again by its second barcode 8901000000040.
Expected: still one line "Biscuits 250 g", **Qty** 2, **Amount** ₹60.00 (no second line). **Items** 1, **MRP total** ₹60.00, **To pay** ₹60.00. No "Customer saves" line (MRP equals the selling price).

**GCTR-04 Several products, newest on top**
Pre: empty bill.
1. Scan P1 (8901000000019).
2. Scan P2 Butter 100 g (8901000000026).
Expected: two lines, "Butter 100 g" (₹56.00) on top, "Salt 1 kg" (₹25.00) below. **Items** 2, **MRP total** ₹86.00, **To pay** ₹81.00, "Customer saves ₹5.00". No **Round off** or **Discount** row.

**GCTR-05 Type a barcode by hand and press Add**
Pre: empty bill.
1. Click in **Scan barcode or type code or name** and type 8901000000064 (P6) on the keyboard.
2. Press the **Add** button next to the box (not Enter).
Expected: line "Rice 5 kg", **Qty** 1, **MRP** ₹450.00, **Rate** ₹420.00, **Amount** ₹420.00. **To pay** ₹420.00, "Customer saves ₹30.00". The box is cleared and keeps the cursor.

**GCTR-06 Quantity with a star (2*code)**
Pre: empty bill.
1. Type 3*8901000000019 and press Enter.
2. Type 2 * 8901000000019 (with spaces) and press Enter.
Expected: after step 1 one line "Salt 1 kg", **Qty** 3, **Amount** ₹75.00, **MRP total** ₹84.00, "Customer saves ₹9.00". After step 2 the same line shows **Qty** 5, **Amount** ₹125.00, **To pay** ₹125.00, "Customer saves ₹15.00".

**GCTR-07 Loose item by weight, found by name**
Pre: empty bill. P5 Sugar loose is sold per kg at ₹44 (MRP ₹44), no barcode.
1. Type 0.750*sugar and press Enter.
2. Type 0.5*sugar and press Enter.
Expected: after step 1 a line "Sugar loose", **Qty** 0.75, **Rate** ₹44.00, **Amount** ₹33.00 (found by name because "sugar" is not a code). After step 2 the same line shows **Qty** 1.25, **Amount** ₹55.00, **To pay** ₹55.00. No "Customer saves" line.

**GCTR-08 Search by name, one match**
Pre: empty bill.
1. Type RICE (capitals) and press Enter.
Expected: "Rice 5 kg" is added at once with **Qty** 1, ₹420.00. No pick list appears (only one product matches; the search ignores capitals).

**GCTR-09 Search by name, several matches**
Pre: empty bill.
1. Type 1 kg and press Enter.
2. Look at the list under the box, then click "Detergent 1 kg".
3. Type 2*1 kg, wait for the list, press Down until "Salt 1 kg" is marked and press Enter.
Expected: step 1 shows a list "Which product?" with "Salt 1 kg · ₹25.00" and "Detergent 1 kg · ₹130.00"; nothing is added yet. Step 2 adds "Detergent 1 kg" **Qty** 1, ₹130.00, and the list closes. Step 3 adds "Salt 1 kg" with **Qty** 2, ₹50.00. **To pay** ₹180.00.

**GCTR-10 Unknown barcode (neg)**
Pre: bill with P1 only (₹25.00).
1. Scan 2000000000015.
2. Scan P2 (8901000000026).
Expected: step 1 shows a yellow alert "Nothing found for 2000000000015." The box is cleared and keeps the cursor; no line is added and **To pay** stays ₹25.00. Step 2 adds Butter, the alert disappears, **To pay** ₹81.00.

**GCTR-11 Checks on the star quantity (neg)**
Pre: empty bill.
1. Type 1.5*8901000000019, Enter.
2. Type 0*8901000000019, Enter.
3. Type 10000*8901000000019, Enter.
4. Type 0.0005*sugar, Enter.
5. Type -2*8901000000019, Enter.
6. Type 9999*8901000000019, Enter, then scan 8901000000019 once more, press **Take payment** → **All cash** → **Save bill**.
Expected: 1 shows "Salt 1 kg is sold in whole packs." 2 shows "Nothing found for 0*8901000000019." 3 shows "Check the quantity of Salt 1 kg." 4 shows "Nothing found for 0.0005*sugar." 5 shows "Nothing found for -2*8901000000019." Cases 1-5 add no line. In 6 the second scan is refused with "Check the quantity of Salt 1 kg." and the line stays at **Qty** 9999 (GAP03b); a bill of 10000 sent straight to the server is refused with "Enter a quantity of Salt 1 kg between 0 and 9999." and no bill is saved.

**GCTR-12 Change the quantity on a line**
Pre: empty bill.
1. Scan P1. In **Qty** of the Salt line (field "Quantity of Salt 1 kg") select the 1 and type 4.
2. Press **Clear bill**. Type sugar, Enter. In the Sugar line's **Qty** type 0.333.
Expected: step 1: **Amount** ₹100.00, **To pay** ₹100.00, "Customer saves ₹12.00". Step 2: Sugar **Amount** ₹14.65, a **Round off** row minus ₹0.65, **To pay** ₹14.00 (rounding up would pass the MRP total, so it rounds down, GAP03a), "Customer saves ₹0.65".

**GCTR-13 Checks on the line quantity (neg)**
Pre: bill with P1 (Qty 1) and Sugar loose (Qty 1).
1. In the Salt **Qty** type 1.5.
2. Type 0. 3. Clear the field. 4. Type 10000. 5. Type -2.
6. In the Sugar **Qty** type 0.3333.
Expected: 1 shows "Salt 1 kg is sold in whole packs." 2-5 show "Check the quantity of Salt 1 kg." 6 shows "Use at most 3 decimals for Sugar loose." Each time the line keeps its last good quantity and the totals do not change.

**GCTR-14 Remove a line**
Pre: bill P1 + P2 (₹81.00).
1. Press × on the Butter line (button "Remove Butter 100 g").
2. Press × on the Salt line.
Expected: step 1 removes Butter at once (no question asked); **Items** 1, **To pay** ₹25.00. Step 2 empties the bill: "Scan the first item to start the bill.", **To pay** ₹0.00, **Take payment**, **Hold bill** and **Clear bill** greyed out. The cursor is back in the scan box after each removal.

**GCTR-15 Clear the whole bill**
Pre: bill P1 + P2 + P4.
1. Press **Clear bill**.
Expected: all lines go at once (no question asked), **To pay** ₹0.00, **Shop discount** back to **No discount**, cursor in the scan box. Nothing is saved: **Held bills (0)** unchanged.

**GCTR-16 Whole bill with the keyboard only**
Pre: empty bill. Do not touch the mouse.
1. Scan P1 and P2.
2. Press Tab until **Take payment** is highlighted and press Enter.
3. Type 100 in **Cash**, press Tab until **Save bill** is highlighted and press Enter.
4. Press Tab to **Next customer** and press Enter.
Expected: the bill (₹81.00) is taken and saved without the mouse: "Give back ₹19.00" shows before saving and in the last-bill bar after. After step 4 the cursor is in the scan box, ready for the next scan. (No function keys exist for pay or hold.)

**GCTR-17 Pay in cash with change**
Pre: bill P1 + P2 (₹81.00).
1. Press **Take payment**.
2. Read the window, then type 100 in **Cash**.
3. Press **Save bill**.
Expected: the window title is "Take ₹81.00", with **Cash** and **UPI** boxes, **All cash** and **All UPI** links, and the line "₹81.00 more is needed." until an amount is typed. After step 2 the line reads "Give back ₹19.00". After saving the window closes; a bar at the top shows "Bill N paid: ₹81.00" (N = next bill number) and "Give back ₹19.00", with **Print bill** and **Next customer**, and the bill below it with **Cash** ₹100.00, **Change** ₹19.00 and "You saved ₹5.00 on MRP ₹86.00". The lines area is already empty ("Scan the first item to start the bill.") and the cursor is in the scan box.

**GCTR-18 All cash and All UPI**
Pre: bill P1 + P2 (₹81.00).
1. **Take payment** → **All cash**. Read the line, then press **All UPI**. Read the line.
2. Press **Save bill**.
Expected: **All cash** fills **Cash** 81 and empties **UPI**: "Give back ₹0.00". **All UPI** fills **UPI** 81 and empties **Cash**: "Give back ₹0.00". After saving the top bar shows "Bill N paid: ₹81.00" with no "Give back" text, and the bill shows **UPI** ₹81.00 and no **Cash** or **Change** row.

**GCTR-19 Split cash and UPI**
Pre: empty bill.
1. Scan P3 twice and P4 once (**To pay** ₹190.00, "Customer saves ₹10.00").
2. **Take payment**, type 100 in **UPI** and 100 in **Cash**.
3. Press **Save bill**.
Expected: step 2 shows "Give back ₹10.00". The saved bill shows **Cash** ₹100.00, **UPI** ₹100.00, **Change** ₹10.00, **Total** ₹190.00. There is no card option anywhere in the window.

**GCTR-20 Checks on the payment window (neg)**
Pre: bill 2×P3 + P4 (₹190.00), payment window open.
1. Type 200 in **UPI**, Cash empty. 2. Type 190.50 in **UPI**. 3. Empty **UPI**, type 150 in **Cash**. 4. Type abc in **Cash**. 5. Type -10 in **Cash**. 6. Empty both boxes.
After each case press **Save bill**.
Expected: 1 and 2 "UPI cannot be more than the bill." 3 "₹40.00 more is needed." 4 and 5 "Type amounts in numbers." 6 "₹190.00 more is needed." The line under the boxes shows the message as you type, and **Save bill** repeats it as a red alert in the window. Nothing is saved; **Cancel** closes the window and the bill is still on screen.

**GCTR-21 Next customer and bill numbers**
Pre: bill P1 just paid (GCTR-17 style), last-bill bar showing "Bill N paid: ₹...".
1. Without pressing anything, scan P6.
2. Press **Next customer**.
3. Pay the Rice bill with **All cash** → **Save bill**.
Expected: step 1 starts the new bill while the last-bill bar still shows (the cursor was already in the scan box). Step 2 hides the last-bill bar; the Rice line stays. Step 3 shows "Bill N+1 paid: ₹420.00": numbers go up by one.

**GCTR-22 Print the bill**
Pre: a bill just paid, last-bill bar showing.
1. Press **Print bill**.
Expected: the browser print window opens showing only the narrow bill (shop name, "Tax invoice", "Bill no. N", lines, totals); the counter screen, menus and buttons are not in the print preview. Closing the print window leaves the counter as it was. (Bill content is checked in the printed-bill section.)

**GCTR-23 Hold a bill**
Pre: no held bills. Bill P1 + P2 (₹81.00).
1. Press **Hold bill**.
Expected: a message "Bill held as Held bill 1." The bill area is empty ("Scan the first item to start the bill."), **To pay** ₹0.00, and the button reads **Held bills (1)**. **Hold bill** is greyed out on the empty bill.

**GCTR-24 Serve the next customer, then open the held bill and pay**
Pre: "Held bill 1" from GCTR-23.
1. Scan P6 for the next customer, **Take payment**, type 500 in **Cash**, **Save bill**.
2. Press **Held bills (1)**.
3. Press **Open** on the line "Held bill 1: 2 items, ₹81.00".
4. **Take payment** → **All cash** → **Save bill**.
Expected: step 1 saves ₹420.00 with "Give back ₹80.00"; **Held bills (1)** unchanged. Step 2 opens the window **Held bills** with that line and the buttons **Open**, **Delete** and **Close**. Step 3 closes the window and puts Salt and Butter back on the bill (₹81.00), with the badge "Held bill opened" next to the title. Step 4 saves it; the button now reads **Held bills (0)** and the badge is gone.

**GCTR-25 Open a held bill while another bill is on screen (neg)**
Pre: one held bill; P4 scanned on the current bill.
1. Press **Held bills (1)** → **Open**.
Expected: the window closes and the alert "Finish or hold the current bill first." shows. The current bill (Detergent ₹130.00) is unchanged and the held bill stays held.

**GCTR-26 Hold a reopened bill again**
Pre: "Held bill 1" (P1 + P2) opened on screen.
1. Scan P4 (**To pay** ₹211.00).
2. Press **Hold bill**, then **Held bills (1)**.
Expected: the button still reads **Held bills (1)** (the same held bill is updated, not copied). The window shows one line "...: 3 items, ₹211.00".

**GCTR-27 Delete held bills**
Pre: two held bills.
1. **Held bills (2)** → **Delete** on the first line.
2. **Delete** on the remaining line.
Expected: each Delete removes the line at once (no question asked); the button count drops. After the last one the window says "No bills are on hold." Press **Close**: **Held bills (0)**.

**GCTR-28 At most 20 held bills (neg)**
Pre: 20 bills on hold (hold 20 one-item bills).
1. Scan P1 and press **Hold bill**.
Expected: the alert "At most 20 bills can be held. Pay or remove one first." The Salt line stays on screen and **Held bills (20)** is unchanged. After deleting one held bill, **Hold bill** works.

**GCTR-29 Same held bill at two counters (neg)**
Role: Cashier in browser A, Manager in browser B. Pre: one held bill (P1 + P2).
1. In both browsers open **Held bills** → **Open** the same bill.
2. In A: **Take payment** → **All cash** → **Save bill**.
3. In B: **Take payment** → **All cash** → **Save bill**.
4. Repeat with a new held bill, but in step 2 **Delete** it in A (open Held bills with an empty bill), then save in B.
Expected: step 2 saves. Step 3 is refused in the window with "This held bill is already paid." Step 4 is refused with "This held bill was not found." No second bill is saved.

**GCTR-30 Price changed or product switched off while on the bill (neg)**
Role: Cashier, Owner in a second browser. Pre: "Held bill 1" with P1 + P2 (₹81.00); P4 on nothing.
1. Owner changes P1's selling price from 25 to 26 in **Menu & stock ▾ → Grocery products**.
2. Cashier opens Held bill 1. Note the Salt **Rate** and **To pay**. **Take payment**, type 81 in **Cash**, **Save bill**.
3. Type 100 in **Cash**, **Save bill**.
4. New bill: scan P4. Owner switches P4 off. Cashier: **Take payment** → **All cash** → **Save bill**.
Expected: step 2 still shows **Rate** ₹25.00 and **To pay** ₹81.00 (the held price), but saving is refused with "₹1.00 more is needed to pay this bill." Step 3 saves "Bill N paid: ₹82.00" at today's price; the bill shows **Change** ₹18.00. Step 4 is refused with "A product on this bill is no longer on sale. Remove it and scan again."; after × on the Detergent line the bill is empty. (See gap note: the screen shows the old price.)

**GCTR-31 Phone layout**
Pre: open the counter on a phone, or a browser window narrower than 900 px.
1. Scan P1, P2 and P6.
2. Scroll down.
Expected: one column: scan box, lines, then the totals panel (**To pay**, **Shop discount**, **Take payment**, **Hold bill**, **Held bills (0)**, **Clear bill**) below the lines instead of on the right. The lines table scrolls sideways if it is too wide; nothing is cut off. The payment window fits the screen with **Cash** and **UPI** side by side.

**GCTR-32 Who can use the counter; switched off; other shop (neg)**
1. As cashier, manager and owner: open **Grocery billing** from the top menu. 2. As a staff member of Test Kirana with none of these roles (for example kitchen staff, if set up): look for **Grocery billing** and type /retail/billing in the address bar. 3. As the owner of a business without grocery billing (a restaurant-type business): open /retail/billing. 4. Hold a bill in "Test Kirana", then sign in to "Other Kirana" and open **Held bills**.
Expected: 1 opens the counter for all three. 2 shows no **Grocery billing** menu item and the counter does not open. 3 shows the title **Grocery billing** with the error "Grocery billing is not switched on for this shop." and no scan box. 4 shows **Held bills (0)** in Other Kirana: Test Kirana's held bill is not visible there.

---

## 5. Counter discount list (GDSC)

Role: Owner unless said. Screen: **Menu & stock ▾ → Grocery discounts** (route /retail/discounts). Discounts used in this section (created in GDSC-02/03): Senior citizen 5%, largest discount ₹50; Damaged pack 10%, no limit; Regular customer 7.5%, largest discount ₹20. There is no manager PIN for discounts in this release: cashiers may pick any discount that is switched on, and cannot type their own.

**GDSC-01 Open the discount list**
Pre: no discounts.
1. Open **Menu & stock ▾ → Grocery discounts**.
Expected: title **Grocery discounts**, the hint "Cashiers pick one of these at the counter. They cannot type their own discount.", the empty text "No discounts yet. Add the ones your cashiers may give, like Senior citizen 5%." and the button **Add discount**.

**GDSC-02 Add a discount with a limit**
1. Press **Add discount**.
2. Read the window, then fill **Discount name** Senior citizen, **Discount (%)** 5, **Largest discount (₹)** 50.
3. Press **Save discount**.
Expected: the window is titled "Add a discount"; **Largest discount (₹)** has the hint "Leave empty for no limit."; **Cashiers can use it** is ticked. After saving: message "Senior citizen saved." and a row: **Discount name** Senior citizen, **Discount** 5%, **Largest discount** ₹50.00, **Cashiers** On, button **Change**.

**GDSC-03 Add without a limit and with a decimal percent**
1. **Add discount**: Damaged pack, 10, limit empty, **Save discount**.
2. **Add discount**: Regular customer, 7.5, limit 20, **Save discount**.
Expected: "Damaged pack saved." with **Largest discount** "No limit"; "Regular customer saved." with 7.5% and ₹20.00. Rows are sorted by percent: Senior citizen 5%, Regular customer 7.5%, Damaged pack 10%.

**GDSC-04 Change a discount**
1. Press **Change** on Senior citizen.
2. Change **Largest discount (₹)** to 100, **Save discount**.
3. Change it back to 50 and save.
Expected: the window is titled "Change discount" and shows the saved values (5, 50, ticked). After step 2: "Senior citizen saved." and the row shows ₹100.00; after step 3, ₹50.00.

**GDSC-05 Switch a discount off and on**
Role: Owner, Cashier in a second browser.
1. **Change** on Damaged pack, untick **Cashiers can use it**, **Save discount**.
2. Cashier reloads **Grocery billing** and opens **Shop discount**.
3. Owner ticks **Cashiers can use it** again and saves; cashier reloads.
Expected: step 1: the row stays in the list with **Cashiers** Off (greyed). Step 2: the list shows **No discount**, "Senior citizen (5% off)" and "Regular customer (7.5% off)" only. Step 3: "Damaged pack (10% off)" is back. There is no delete button on any row; switching off is the only way to stop a discount.

**GDSC-06 Checks on the discount form (neg)**
Pre: **Add discount** window open, name "Test".
1. **Discount (%)** ten. 2. **Discount (%)** empty. 3. **Discount (%)** 0. 4. **Discount (%)** 95. 5. **Discount (%)** 90.01. 6. **Discount (%)** 5 and **Largest discount (₹)** 0. 7. **Largest discount (₹)** -5. 8. **Largest discount (₹)** abc. 9. Limit empty, **Discount name** empty. 10. Try to type a 61-character name.
Press **Save discount** after each case.
Expected: 1, 2 and 8 "Type the discount and the limit in numbers." 3, 4 and 5 "A discount must be more than 0% and at most 90%." 6 and 7 "The largest discount must be more than ₹0, or empty." 9 "Enter a discount name of at most 60 characters." 10 the name box stops at 60 characters. Each message shows as an alert in the window, the window stays open and no row is added.

**GDSC-07 Limits that are allowed**
1. **Add discount**: Festival, 90, no limit, save.
2. **Change** Festival: 0.5, save. Then untick **Cashiers can use it** and save (keep it off for later tests).
Expected: both save ("Festival saved."): 90% and 0.5% are accepted. The row ends as 0.5%, No limit, Off.

**GDSC-08 Who can manage discounts (neg)**
1. As manager.kirana@test.local open **Menu & stock ▾ → Grocery discounts** and change Regular customer to 8, then back to 7.5.
2. As cashier.kirana@test.local look for **Grocery discounts** in the menu, then type /retail/discounts in the address bar.
3. As the owner of "Other Kirana" open **Grocery discounts**.
4. As the owner of a business without grocery billing open /retail/discounts.
Expected: 1 the manager sees all rows (also the ones Off) and saves "Regular customer saved." 2 the cashier has no **Grocery discounts** menu item and the screen does not open. 3 Other Kirana's list does not show Test Kirana's discounts. 4 the error "Grocery billing is not switched on for this shop." and no **Add discount** button.

**GDSC-09 Use a discount at the counter**
Role: Cashier. Pre: Senior citizen, Regular customer and Damaged pack On.
1. Scan P1 and P2 (**To pay** ₹81.00).
2. In **Shop discount** pick "Senior citizen (5% off)".
3. **Take payment** → **All cash** → **Save bill**.
Expected: no PIN or approval is asked. After step 2: a **Discount** row -₹4.05, **Round off** ₹0.05, **To pay** ₹77.00, "Customer saves ₹9.00". The payment window title is "Take ₹77.00". The saved bill shows "Discount Senior citizen" -₹4.05 and **Total** ₹77.00. The next bill starts with **No discount**.

**GDSC-10 Discount limit caps the amount**
Role: Cashier.
1. Scan P4 and P6 (**To pay** ₹550.00).
2. Pick "Regular customer (7.5% off)".
3. Switch back to **No discount**.
Expected: step 2: **Discount** -₹20.00 (7.5% would be ₹41.25, the limit is ₹20), **To pay** ₹530.00, "Customer saves ₹60.00". Step 3: the **Discount** row goes and **To pay** is ₹550.00 again.

**GDSC-11 Cashier cannot type a discount**
Role: Cashier.
1. Open **Shop discount** and look at the choices. Look for any box to type a discount or amount.
2. Owner switches all discounts off; cashier reloads the counter.
Expected: step 1: only **No discount** and the switched-on discounts ("{name} ({percent}% off)"); no box to type a percent or amount anywhere on the counter or in the payment window. Step 2: **Shop discount** shows only **No discount** and is greyed out.

**GDSC-12 Discount switched off during the bill (neg)**
Role: Cashier, Owner in a second browser.
1. Cashier scans P1 + P2 and picks "Senior citizen (5% off)".
2. Owner switches Senior citizen off.
3. Cashier: **Take payment** → **All cash** → **Save bill**.
4. Cashier: **Cancel**, pick **No discount**, **Take payment** → **All cash** → **Save bill**.
Expected: step 3 is refused in the window with "This discount is not available. Ask the owner." and nothing is saved. Step 4 saves ₹81.00. Owner switches Senior citizen back on afterwards.

**GDSC-13 Discount on a held bill**
Role: Cashier.
1. Scan P1 + P2, pick "Senior citizen (5% off)" (**To pay** ₹77.00), press **Hold bill**.
2. **Held bills (1)**: read the line, then **Open**.
Expected: the held line shows ₹77.00 (held with the discount). After **Open**, **Shop discount** shows **No discount** and **To pay** ₹81.00: the cashier must pick the discount again before **Take payment** (see gap note).

---

## 6. Grocery bill maths and GST by HSN (GBIL)

Role: Cashier unless said.

Spec: RTL03 (server) with the counter screen from RTL04b. The counter is **Grocery billing** in the menu (route /retail/billing), open to Cashier, Manager and Owner.

Assumptions taken from the spec:
- Prices include GST (RTL03: "Prices include GST"). There is no setting for prices without GST, so no exclusive-price test exists. GST is taken out of each line: taxable = amount × 100 / (100 + rate), rounded to 2 decimals (half away from zero); tax = amount less taxable.
- Only CGST and SGST (intra-state, Gujarat). CGST = half the HSN row's tax rounded to 2 decimals, SGST = the rest. No IGST.
- A bill discount comes only from the owner's discount list (percent, optional largest amount). It is shared over the lines by their value; the last scanned line takes what rounding leaves. GST is worked out on what is left.
- The bill is rounded to the rupee (half rounds up). Round off is not taxed. "You saved" = MRP total less the rounded bill (never below 0).
- Payment is cash and/or UPI only. There is no card.

Shared data used (units and P5 MRP are not in the shared list, so these were set): P1 Salt 1 kg = pack, P2 Butter 100 g = piece, P3 Biscuits 250 g = pack, P4 Detergent 1 kg = pack, P5 Sugar loose = kg with MRP 44 and sale 44, P6 Rice 5 kg = pack. Product names on screen: "Salt 1 kg", "Butter 100 g", "Biscuits 250 g", "Detergent 1 kg", "Sugar loose", "Rice 5 kg".
Owner discounts (set up by the Owner on the discounts screen before these tests): "Senior citizen" 5%, largest amount ₹50; "Staff" 10%, no limit.
Type a loose quantity in the scan box as 0.750*Sugar loose. Items appear on screen newest on top; the server and printed bill use scan order.

### Worked examples (Regular GST, Gujarat, prices include GST)

Scan in the order listed. Taxable, CGST and SGST are the sums of the HSN rows on the printed bill.

| # | Setting | Items | Discount | Taxable | CGST | SGST | Round off | Total |
|---|---|---|---|---|---|---|---|---|
| E1 | Regular GST, Gujarat | P1 ×2, P2 ×1, P3 ×3 (gross 196.00) | none | 173.89 | 11.06 | 11.05 | 0.00 | 196 |
| E2 | Regular GST, Gujarat | P6 ×1, P4 ×1, P5 0.750 kg (gross 583.00) | Senior citizen 5% = 29.15 | 514.52 | 19.67 | 19.66 | +0.15 | 554 |
| E3 | Regular GST, Gujarat | P6 ×3, P4 ×2 (gross 1520.00) | Staff 10% = 152.00 | 1278.31 | 44.85 | 44.84 | 0.00 | 1368 |
| E4 | Regular GST, Gujarat | P6 ×3, P4 ×2 (gross 1520.00) | Senior citizen 5% = 76.00, capped to 50.00 | 1373.61 | 48.20 | 48.19 | 0.00 | 1470 |
| E5 | Regular GST, Gujarat | P5 0.375 kg (gross 16.50) | none | 15.71 | 0.40 | 0.39 | -0.50 | 16 |
| E6 | Regular GST, Gujarat | P5 1.234 kg (gross 54.30) | none | 51.71 | 1.30 | 1.29 | -0.30 | 54 |
| E7 | Regular GST, Gujarat | P1 ×1, P6 ×1 (gross 445.00) | none | 423.81 | 10.60 | 10.59 | 0.00 | 445 |
| E8 | Regular GST, Gujarat | P2 ×1, P3 ×1, P4 ×1 (gross 216.00) | Staff 10% = 21.60 | 167.03 | 13.69 | 13.68 | -0.40 | 194 |

HSN rows (order: GST rate, then HSN code), MRP total and "you saved":

| # | HSN rows: HSN, GST, Taxable, CGST, SGST | MRP total | You saved |
|---|---|---|---|
| E1 | 2501, 5%, 47.62, 1.19, 1.19 / 0405, 12%, 50.00, 3.00, 3.00 / 1905, 18%, 76.27, 6.87, 6.86 | 204.00 | 8.00 |
| E2 | 1006, 5%, 380.00, 9.50, 9.50 / 1701, 5%, 29.86, 0.75, 0.74 / 3402, 18%, 104.66, 9.42, 9.42 | 623.00 | 69.00 |
| E3 | 1006, 5%, 1080.00, 27.00, 27.00 / 3402, 18%, 198.31, 17.85, 17.84 | 1630.00 | 262.00 |
| E4 | 1006, 5%, 1160.52, 29.02, 29.01 / 3402, 18%, 213.09, 19.18, 19.18 (discount shared: rice 41.45, detergent 8.55) | 1630.00 | 160.00 |
| E5 | 1701, 5%, 15.71, 0.40, 0.39 | 16.50 | 0 (not shown) |
| E6 | 1701, 5%, 51.71, 1.30, 1.29 | 54.30 | 0.30 |
| E7 | 1006, 5%, 400.00, 10.00, 10.00 / 2501, 5%, 23.81, 0.60, 0.59 | 478.00 | 33.00 |
| E8 | 0405, 12%, 45.00, 2.70, 2.70 / 1905, 18%, 22.88, 2.06, 2.06 / 3402, 18%, 99.15, 8.93, 8.92 | 228.00 | 34.00 |

**GBIL-01 Bill with three GST rates, no discount (E1)**
Role: Cashier. Pre: P1, P2, P3 on sale; no bill open.
1. Open **Grocery billing**. The cursor is in **Scan barcode or type code or name**.
2. Scan 8901000000019 twice, then 8901000000026 once, then type 3*8901000000033 and press Enter.
3. Check the lines and the **Bill total** panel.
4. Press **Take payment**, press **All cash**, press **Save bill**.
Expected: Salt 1 kg qty 2 (one line, not two), Butter 100 g qty 1, Biscuits 250 g qty 3, newest on top. Each line shows **MRP**, **Rate** and **Amount** (₹50.00, ₹56.00, ₹90.00). Panel: **Items** 3, **MRP total** ₹204.00, no **Discount** or **Round off** row, **To pay** ₹196.00, "Customer saves ₹8.00". Dialog title "Take ₹196.00"; after **All cash** the check line reads "Give back ₹0.00". After saving: "Bill n paid: ₹196.00" with no "Give back" text, and the printed bill shows the E1 HSN rows. The screen is ready for the next customer.

**GBIL-02 Loose item with a capped discount and round off up (E2)**
Pre: discount "Senior citizen" (5%, largest ₹50) is on.
1. Scan 8901000000064, then 8901000000057, then type 0.750*Sugar loose and press Enter.
2. In **Shop discount** pick "Senior citizen (5% off)".
3. Press **Take payment**, type **Cash** 300 and **UPI** 300, press **Save bill**.
Expected: Sugar loose line qty 0.75, amount ₹33.00. Before the discount **To pay** ₹583.00. After: **Discount** -₹29.15, **Round off** ₹0.15, **To pay** ₹554.00, "Customer saves ₹69.00". Check line "Give back ₹46.00". After saving: "Bill n paid: ₹554.00" and "Give back ₹46.00". Printed bill shows "Discount Senior citizen" -₹29.15 and the E2 HSN rows (1006, 1701, 3402).

**GBIL-03 Discount with no limit vs discount stopped by its largest amount (E3, E4)**
1. Scan 3*8901000000064 and 2*8901000000057. Pick "Staff (10% off)".
2. Note the panel. Change **Shop discount** to "Senior citizen (5% off)". Note the panel.
3. Pay **All UPI**, **Save bill**.
Expected: Step 1: **Discount** -₹152.00, **To pay** ₹1,368.00 (thousands separator as the app formats money), "Customer saves ₹262.00". Step 2: 5% would be ₹76.00 but the discount stops at ₹50: **Discount** -₹50.00, **To pay** ₹1,470.00, "Customer saves ₹160.00". Printed bill HSN rows match E4 (taxable 1160.52 and 213.09: the ₹50 is shared 41.45 / 8.55 by line value before GST is taken out).

**GBIL-04 Round off: half rupee up, small amount down (E5, E6, E8)**
1. Type 0.375*Sugar loose, Enter. Note the panel. Press **Clear bill**.
2. Type 1.234*Sugar loose, Enter. Note the panel. Press **Clear bill**.
3. Scan 8901000000026, 8901000000033, 8901000000057, pick "Staff (10% off)". Pay **All cash**.
Expected: Step 1: amount ₹16.50, **Round off** minus ₹0.50, **To pay** ₹16.00, "Customer saves ₹0.50" (rounding up never takes the bill above the MRP total, GAP03a). Step 2: amount ₹54.30, **Round off** shows minus ₹0.30, **To pay** ₹54.00, "Customer saves ₹0.30". Step 3: **Discount** -₹21.60, **Round off** minus ₹0.40, **To pay** ₹194.00; saved bill total ₹194.00 with HSN rows as E8. A bill whose amount is already whole rupees shows no **Round off** row.

**GBIL-05 HSN-wise GST: same rate, different HSN codes; product without HSN (E7)**
Pre: Owner adds a test product "Papad local", GST 5%, no HSN, MRP 20, sale 20, unit pack.
1. Scan 8901000000019 and 8901000000064. Pay **All cash**.
2. New bill: type Papad local and Enter, then scan 8901000000064. Pay **All cash**.
Expected: Bill 1 HSN summary has two 5% rows, 1006 first then 2501 (sorted by HSN within a rate), values as E7; total ₹445.00. Bill 2 (₹440.00) HSN summary: first a "-" row for Papad local (5%, 19.05, 0.48, 0.47), then 1006 (5%, 400.00, 10.00, 10.00); rows are never merged across HSN codes.

**GBIL-06 MRP checks (neg)**
Role: Owner, then Cashier.
1. Owner: edit Biscuits 250 g and set the selling price to 32 (MRP 30). Save.
2. Owner: set it back to 30. Cashier: scan 8901000000033 and look at the panel.
3. Scan 8901000000019 too.
Expected: Step 1 refused with "The selling price cannot be more than the MRP."; nothing saved, so no bill can charge above MRP. Step 2: **MRP total** ₹30.00, **To pay** ₹30.00, no "Customer saves" line, and the printed bill has no "You saved" box. Step 3: "Customer saves ₹3.00".

**GBIL-07 Quantity rules on the counter (neg)**
1. Type 1.5*8901000000019 and Enter.
2. Add Sugar loose. In **Quantity of Sugar loose** type 0.1234.
3. In **Quantity of Sugar loose** type 0. Then type 10000.
4. In **Quantity of Salt 1 kg** (after adding Salt) type 2.5.
5. Type 0*8901000000019 and Enter. Type *8901000000019 and Enter.
Expected: 1: "Salt 1 kg is sold in whole packs." and nothing added. 2: "Use at most 3 decimals for Sugar loose." 3: "Check the quantity of Sugar loose." both times. 4: "Salt 1 kg is sold in whole packs." In 2-4 the line keeps its last good quantity. 5: no star rule applies, so the text is looked up as a code: "Nothing found for 0*8901000000019." and "Nothing found for *8901000000019." Bill total unchanged.

**GBIL-08 Quantity above 9999 is stopped on the screen and by the server (neg)**
1. Type 9999*8901000000019 and Enter. Scan 8901000000019 once more.
2. API: POST /api/retail/sales with Salt 1 kg quantity 10000, once with hold true and once with cash 250000.
Expected: 1: alert "Check the quantity of Salt 1 kg." and the line stays at 9999 (GAP03b). 2: both refused (400) with "Enter a quantity of Salt 1 kg between 0 and 9999."; nothing held, no bill saved, no number used. Press **Clear bill** to finish.

**GBIL-09 Bill numbers**
Role: Cashier, then Owner. Pre: a business with no paid grocery bills yet (or note the last number L and read 1, 2, 3 as L+1...).
1. Pay a bill for P3 ×1 (**All cash**).
2. Hold a bill for P1 ×1. Pay another bill for P2 ×1.
3. Open the held bill from **Held bills (1)** and pay it.
4. Owner signs in to the same business and pays a bill for P3 ×1.
Expected: "Bill 1 paid: ₹30.00", then "Bill 2 paid: ₹56.00" (the held bill took no number while held), then "Bill 3 paid: ₹25.00" (number given when paid), then Bill 4. Numbers never repeat or skip after a refused payment. Optional, two counters: press **Save bill** on two browsers at the same moment; the two bills get two different numbers in a row.

**GBIL-10 Cash and UPI payments and change**
1. Bill E2 (₹554.00). **Take payment**, **All cash**, **Save bill**.
2. Bill E2 again. **Cash** 600, **Save bill**.
3. Bill E2 again. **All UPI**, **Save bill**.
4. Bill E2 again. **Cash** 254, **UPI** 300, **Save bill**.
5. Bill E2 again. **Cash** 100, **UPI** 554, **Save bill**.
Expected: 1: "Give back ₹0.00", saved, no "Give back" after saving. 2: "Give back ₹46.00" before and after saving; printed bill Cash ₹600.00, Change ₹46.00. 3: saved, printed bill shows UPI ₹554.00, no Cash or Change row. 4: saved, change 0, printed bill shows both Cash ₹254.00 and UPI ₹300.00. 5: allowed (UPI equals the bill): "Give back ₹100.00". There is no card choice anywhere in the dialog.

**GBIL-11 Payment checks (neg)**
Pre: bill E2 (₹554.00) on screen, **Take payment** open.
1. **UPI** 600. 2. **Cash** 500, UPI empty. 3. Both empty. 4. **Cash** -5. 5. **Cash** ten. 6. Press **Save bill** after each.
Expected: 1: "UPI cannot be more than the bill." 2: "₹54.00 more is needed." 3: "₹554.00 more is needed." 4 and 5: "Type amounts in numbers." Each time **Save bill** shows the same message, the dialog stays open and no bill is saved or numbered. Via an API tool the server answers "The UPI amount cannot be more than the bill.", "₹54.00 more is needed to pay this bill." and "Amounts cannot be below 0."; a card amount (card 554) is ignored: "₹554.00 more is needed to pay this bill."

**GBIL-12 Cashier can use only the owner's discounts**
Role: Cashier. Pre: "Senior citizen" and "Staff" are on.
1. Open **Shop discount**.
2. Look for any place to type a percent or amount.
3. With an API tool, as Cashier, try to add a discount "My own 50%" at 50%.
Expected: options "No discount", "Senior citizen (5% off)", "Staff (10% off)" (sorted by percent). There is no free-typed discount. Step 3 is refused as forbidden (403) and nothing is added. When the owner has no active discounts the drop-down is greyed out.

**GBIL-13 Discount set-up checks (neg)**
Role: Owner (repeat one case as Manager). On the discounts screen (or the API):
1. Name empty. 2. Name of 61 characters. 3. Percent 0. 4. Percent 95. 5. Largest amount 0. 6. Name "Festival", 2.5%, largest amount empty.
Expected: 1-2: "Enter a discount name of at most 60 characters." 3-4: "The discount must be more than 0% and at most 90%." 5: "The largest discount must be more than ₹0, or empty for no limit." Nothing saved for 1-5. 6: saved with no limit; 90% exactly is also accepted. Manager can add and change discounts like the Owner.

**GBIL-14 Discount switched off or changed while the counter is open (neg)**
Role: Cashier and Owner in two browsers.
1. Cashier: bill E3 with "Staff (10% off)".
2. Owner: switch "Staff" off.
3. Cashier: **Take payment**, **All cash**, **Save bill**.
4. Cashier: reload **Grocery billing** and open **Shop discount**.
5. Owner: switch Staff on again (10%). Cashier: reload the counter.
6. Owner: change Staff to 20%. Cashier (without reloading) bills E3 with "Staff (10% off)" and pays **All cash**.
Expected: 3: "This discount is not available. Ask the owner." in the dialog; no bill saved. 4: Staff is no longer listed (Owner still sees it as switched off). 5: Staff is listed again. 6: the counter showed ₹1,368.00 but the server uses 20%: saved total ₹1,216.00, Discount ₹304.00, and "Give back ₹152.00" shows after saving (see spec gaps).

**GBIL-15 Hold a bill and open it again**
1. Bill E1. Press **Hold bill**.
2. Scan 8901000000033. Press **Held bills (1)** and press **Open** on the held bill.
3. Press **Clear bill**. Press **Held bills (1)**, **Open**.
4. Press **Take payment**, **All cash**, **Save bill**.
Expected: 1: toast "Bill held as Held bill 1.", screen shows "Scan the first item to start the bill.", button reads **Held bills (1)**, list line "Held bill 1: 3 items, ₹196.00" (3 = lines). 2: "Finish or hold the current bill first." and the open bill is unchanged. 3: lines come back with their quantities and a "Held bill opened" badge. 4: paid with the next bill number; **Held bills (0)**; the list shows "No bills are on hold."

**GBIL-16 Held bill does not keep its discount**
1. Bill E2 with "Senior citizen". **Hold bill**.
2. Open **Held bills (1)**.
3. **Open** it.
Expected: 2: "Held bill 1: 3 items, ₹554.00" (discounted total saved at hold time). 3: **Shop discount** shows "No discount" and **To pay** ₹583.00; the cashier must pick "Senior citizen" again to get ₹554.00 (see spec gaps).

**GBIL-17 Held bill is paid at today's price**
Role: Cashier and Owner.
1. Cashier: scan 2*8901000000057 (₹260.00). **Hold bill**.
2. Owner: change Detergent 1 kg selling price to 135 (MRP 140).
3. Cashier: **Open** the held bill, **Take payment**, **All cash**, **Save bill**.
4. Type **Cash** 270, **Save bill**.
Expected: 3: the screen still shows ₹260.00 (old price), but the server prices at ₹135: "₹10.00 more is needed to pay this bill." 4: saved as ₹270.00 with change 0 (the check line had said "Give back ₹10.00"). If the price is lowered to 125 instead, **All cash** ₹260.00 saves a ₹250.00 bill and "Give back ₹10.00" shows after saving. (See spec gaps.)

**GBIL-18 Delete a held bill; paid bills stay**
1. Hold bill P1 ×1. **Held bills (1)**, **Delete**.
2. With an API tool, try to remove a paid bill.
Expected: 1: list shows "No bills are on hold.", button **Held bills (0)**. 2: refused with "A paid bill cannot be removed." and the bill stays.

**GBIL-19 At most 20 held bills (neg)**
1. Hold 20 bills (P3 ×1 each).
2. Scan P3 again and press **Hold bill**.
3. Open one held bill and press **Hold bill** again.
Expected: 1: **Held bills (20)**. 2: alert "At most 20 bills can be held. Pay or remove one first."; the open bill stays on screen. 3: allowed (the re-held bill does not count against itself); still 20 held. Held bills are counted per business, not per cashier.

**GBIL-20 Held bill paid or deleted on another counter (neg)**
Role: two Cashier browsers A and B.
1. Hold bill P1 ×1 on A. On both A and B press **Held bills (1)** and **Open** it.
2. B: pay it. A: **Take payment**, **All cash**, **Save bill**.
3. Repeat with a new held bill, but B deletes it instead; A pays.
Expected: 2: A shows "This held bill is already paid." and no second bill is saved. 3: A shows "This held bill was not found." No bill number is used by the refused attempts.

**GBIL-21 Product switched off after it was scanned (neg)**
Role: Cashier and Owner.
1. Cashier: bill E1. Owner: switch Butter 100 g off.
2. Cashier: **Hold bill**. Then **Take payment**, **All cash**, **Save bill**.
3. Remove Butter 100 g (×) and pay.
Expected: 2: both refused with "A product on this bill is no longer on sale. Remove it and scan again." 3: saved for ₹140.00.

**GBIL-22 A paid bill never changes**
Role: Cashier, Owner.
1. Pay bill P3 ×1 (₹30.00). Note its number.
2. Owner: rename Biscuits 250 g to "Biscuits 250 g new" and set GST 12%.
3. Cashier: press **Print bill** again on that bill; with an API tool read the bill by its id.
Expected: still "Biscuits 250 g", ₹30.00, HSN 1905 at 18% (25.42, 2.29, 2.29). Lines keep their own copy.

**GBIL-23 Who can bill (roles)**
1. Manager (PIN 1234 if asked) and Owner each open **Grocery billing** and pay one bill. 2. A Waiter user (if the business has one) tries **Grocery billing** or the API. 3. Cashier with an API tool tries to change a discount.
Expected: 1: both can bill and see all held bills of the business. 2: no menu item; the API refuses (403). 3: refused (403). The cashier's discount list never shows switched-off discounts, even when asking for all.

**GBIL-24 Other business cannot see or use this shop's bills (neg)**
Role: Cashier of Other Kirana (has its own products). Pre: Test Kirana has one held bill and paid bills.
1. Open **Grocery billing**, **Held bills (0)**.
2. Scan 8901000000019 (a Test Kirana barcode, not set up in Other Kirana).
3. Pay its first own bill.
4. With an API tool open Test Kirana's held bill id, or send a bill with Test Kirana's product id.
Expected: 1: "No bills are on hold." 2: "Nothing found for 8901000000019." 3: "Bill 1 paid: ..." (numbers are per business). 4: not found (404) and "A product on this bill is no longer on sale. Remove it and scan again." A business without grocery billing switched on sees "Grocery billing is not switched on for this shop." and no scan box.

**GBIL-25 Server checks without the screen (neg)**
Role: Tester with an API tool, signed in as Cashier.
1. Bill with no lines. 2. 301 lines. 3. Salt 1 kg qty 1.5. 4. Sugar loose qty 0.1234. 5. Price a cart with the "price only" call (/api/retail/sales/quote).
Expected: 1: "Scan at least one product." 2: "A bill can have at most 300 lines." 3: "Salt 1 kg is sold by the pack, so its quantity must be a whole number." 4: "The quantity of Sugar loose can have at most 3 decimals." Nothing saved for 1-4. 5: returns the full bill (total, round off, HSN rows) with no id, and no bill is saved. Paid bill responses never include the cost price.

---

## 7. Printed grocery bill (GPRT)

Role: Cashier unless said.

Spec: RTL04a. The bill shows on screen under "Last bill" after **Save bill**; **Print bill** prints only the bill (the rest of the page is hidden while printing). Everything on it comes from the saved bill. Header details come from the business name and the outlet's store details (**Admin > Store**). The bill is a fixed 72 mm wide layout; the spec has no 58 mm or 80 mm choice, so only 72 mm is tested. Money totals use ₹ with 2 decimals; MRP, Rate, Amount and HSN figures print as plain numbers with 2 decimals.
Pre for all: Owner fills **Admin > Store** for Test Kirana: address "Station Road, Vadodara", phone 9825012345, GSTIN 24ABCDE1234F1Z5, a receipt header line "Fresh groceries daily", footer "Thank you, visit again".

**GPRT-01 Shop details at the top**
1. Pay bill E1. Look at the bill under "Last bill".
Expected, top to bottom, centred: "Test Kirana" (large, bold); the outlet name only if it differs from the business name; "Station Road, Vadodara"; "Fresh groceries daily"; "Phone 9825012345"; "GSTIN 24ABCDE1234F1Z5"; "TAX INVOICE" (the label "Tax invoice" in capitals); "Bill no. n · date, time" (en-IN style, for example "15 Dec 2026, 6:30 pm").

**GPRT-02 Item lines**
1. Pay bill E2 (scan order: Rice, Detergent, Sugar loose 0.750 kg). Owner had set Sugar loose's local name to ખાંડ before.
Expected: columns **Item**, **Qty**, **MRP**, **Rate**, **Amount**. Lines in scan order (Rice first), not the screen's newest-on-top order. Rice 5 kg: 1, 450.00, 420.00, 420.00. Detergent 1 kg: 1, 140.00, 130.00, 130.00. Sugar loose with ખાંડ below its name: 0.750, 44.00, 44.00, 33.00. Pack and piece quantities print without decimals (for example 2); kg and litre print 3 decimals.

**GPRT-03 Totals and payment block**
1. Bill E2 paid with **Cash** 300 and **UPI** 300.
Expected: "3 items" ₹583.00; "Discount Senior citizen" -₹29.15; "Round off" ₹0.15; "Total" ₹554.00 (bold, larger); "Cash" ₹300.00; "UPI" ₹300.00; "Change" ₹46.00. "3 items" counts lines, not units (E1 prints "3 items" for 6 units).

**GPRT-04 "You saved" against MRP**
1. Bill E2 (paid). 2. Bill with P3 ×1 only. 3. Bill E6.
Expected: 1: a boxed line "You saved ₹69.00 on MRP ₹623.00". 2: no "You saved" box (price equals MRP). 3: "You saved ₹0.30 on MRP ₹54.30" (comes only from round off; see spec gaps).

**GPRT-05 HSN-wise GST summary**
1. Bill E8. 2. Bill with "Papad local" (no HSN) and Rice 5 kg.
Expected: a table "GST by HSN code" with columns **HSN**, **GST**, **Taxable**, **CGST**, **SGST**. 1: rows 0405, 12%, 45.00, 2.70, 2.70 / 1905, 18%, 22.88, 2.06, 2.06 / 3402, 18%, 99.15, 8.93, 8.92, sorted by rate then HSN. Rate prints as "12%". 2: the no-HSN row prints "-" in the HSN column. Each row's Taxable + CGST + SGST matches the HSN workings in GBIL; the table has no totals row.

**GPRT-06 Empty parts are left out (neg)**
Role: Owner, then Cashier.
1. Owner clears phone, GSTIN, header and footer in **Admin > Store**.
2. Cashier pays bill P3 ×1 with **All cash**.
Expected: only "Test Kirana", "TAX INVOICE" and the bill number line at the top; no "Phone", no "GSTIN", no footer. No "Discount", "Round off", "UPI" or "Change" rows, no "You saved" box. "Cash" ₹30.00 and "Total" ₹30.00 show. The HSN table still shows 1905.

**GPRT-07 Negative round off prints clearly**
1. Pay bill E6 (Sugar loose 1.234 kg).
Expected: Qty 1.234, Amount 54.30; "Round off" shows minus ₹0.30 with a clear minus sign; "Total" ₹54.00; HSN 1701, 5%, 51.71, 1.30, 1.29.

**GPRT-08 Print only the bill, at 72 mm**
1. After paying bill E1, press **Print bill**. Look at the print preview. Cancel.
2. Press **Print bill** again. Then press **Next customer**.
3. Print any other page of the app (for example a report) from the browser.
Expected: 1: the preview shows only the bill, black on white, monospace, about 72 mm wide, starting top-left; the counter, menu and buttons are hidden. 2: prints the same bill again; **Next customer** removes the "Last bill" panel. 3: the other page prints normally (the bill-only rule is on only while the counter prints).

**GPRT-09 Reprint matches the original**
1. Pay bill E1. Owner changes Salt 1 kg selling price to 26 and MRP to 30.
2. Cashier presses **Print bill** again.
Expected: still Salt 1 kg 28.00 / 25.00 / 50.00, Total ₹196.00, "You saved ₹8.00 on MRP ₹204.00", same HSN rows and bill number.

**GPRT-10 Bill in Gujarati and Hindi**
1. Switch the app language to Gujarati and pay bill E2. 2. Repeat in Hindi.
Expected: Gujarati: "ટેક્સ ઇન્વોઇસ", "બિલ નં. n", columns "વસ્તુ", "જથ્થો", "MRP", "ભાવ", "રકમ", "3 વસ્તુ", "છૂટ Senior citizen", "રાઉન્ડ ઓફ", "કુલ", "રોકડ", "UPI", "પરત", "તમે MRP ₹623.00 પર ₹69.00 બચાવ્યા", table "HSN કોડ મુજબ GST" with "કરપાત્ર", "CGST", "SGST". Hindi: "टैक्स इनवॉइस", "बिल नं. n", "आपने MRP ₹623.00 पर ₹69.00 बचाए", "HSN कोड के अनुसार GST". Numbers are the same as in English; the date stays in en-IN style.

**GPRT-11 Each business prints its own details (neg)**
Role: Cashier of Other Kirana (its store details have no GSTIN).
1. Pay a bill in Other Kirana and look at the header.
Expected: "Other Kirana" and its own address; no GSTIN line; nothing from Test Kirana (no "Station Road, Vadodara", no 24ABCDE1234F1Z5). A Waiter user cannot load the shop details (403).

---

## 8. Grocery stock (GSTK)

Role: Owner unless said. Screen: **Menu & stock ▾ → Grocery stock** (route /retail/stock, owner and manager only). Units: P1–P4 and P6 are Pack, P5 Sugar loose is Kg. Pack quantities show as whole numbers ("50 Pack"), Kg with 3 decimals ("12.500 Kg"). Money shows as ₹ with 2 decimals and no thousands comma (₹5152.00).

Base stock for this section (call it "after GPUR-01"): supplier bill ST/1001 from Shree Traders saved with P1 50 at cost 20, P2 24 at 48, P4 10 at 110, P6 5 at 380. P3 and P5 have no stock and no cost price. No reorder levels, no sales yet.

**GSTK-01 Stock list after the first supplier bill**
Role: Owner. Pre: after GPUR-01.
1. Sign in as owner.kirana@test.local, open **Menu & stock ▾ → Grocery stock**.
2. Read the hint, the column heads and each row.
Expected: Title **Grocery stock**; hint "Paid bills take stock out and supplier bills bring it in. Count the shelf here, or take damaged goods out." Columns **Product**, **In stock**, **Reorder at**, **Value at cost**. Rows sorted by name: Biscuits 250 g "0 Pack" ₹0.00; Butter 100 g "24 Piece" ₹1152.00; Detergent 1 kg "10 Pack" ₹1100.00; Rice 5 kg "5 Pack" ₹1900.00; Salt 1 kg "50 Pack" ₹1000.00; Sugar loose "0.000 Kg" ₹0.00. **Reorder at** shows "Not set" on every row; no **Low** badge. Each row has **Count**, **Damage**, **Reorder level**, **Moves**. Top right: "Stock value at cost: ₹5152.00".

**GSTK-02 Search the stock list**
Pre: after GPUR-01.
1. Type " salt " in **Name, barcode or short code**, press **Search**.
2. Type 8901000000064, press **Search**.
3. Type P4's short code, press **Search**.
4. Type xyz, press **Search**.
5. Clear the box, press **Search**.
6. Switch P3 off under Grocery products, come back and search for it.
Expected: 1. Only Salt 1 kg (spaces trimmed); top shows "Stock value at cost: ₹1000.00" (the total counts only the rows shown). 2. Only Rice 5 kg. 3. Only Detergent 1 kg. 4. "No grocery products found." and no table. 5. All six rows again, ₹5152.00. 6. Biscuits 250 g is not listed (only active products show).

**GSTK-03 A paid bill takes stock out**
Role: Cashier, then Owner. Pre: after GPUR-01.
1. As cashier.kirana@test.local, on grocery billing bill P1 × 3 and P6 × 2, take cash and pay the bill.
2. As owner, open **Grocery stock**.
3. Press **Moves** on Salt 1 kg.
Expected: Salt 1 kg "47 Pack" ₹940.00; Rice 5 kg "3 Pack" ₹1140.00; total "Stock value at cost: ₹4332.00". Dialog **Moves of Salt 1 kg**: newest first, row 1 **What** "Sale", **Change** "-3" in red, **By** the cashier; row 2 "Supplier bill" "+50". Other products unchanged.

**GSTK-04 A held bill does not change stock**
Role: Cashier, then Owner. Pre: GSTK-03 done (Salt 47).
1. As cashier, put P1 × 5 on a bill and hold it (do not pay).
2. As owner, open **Grocery stock** and **Moves** of Salt 1 kg.
3. As cashier, recall the held bill and pay it in cash.
4. As owner, reload **Grocery stock**.
Expected: 2. Salt still "47 Pack"; no new "Sale" move. 4. Salt "42 Pack"; one new "Sale" move "-5" (stock leaves only when the bill is paid).

**GSTK-05 Selling more than in stock shows stock below 0 (edge)**
Role: Cashier, then Owner. Pre: Biscuits 250 g at 0 Pack, cost price not set.
1. As cashier, bill P3 × 2 and pay in cash.
2. As owner, open **Grocery stock**.
Expected: The sale is allowed (no stock check at billing). Biscuits 250 g shows "-2 Pack" in red; **Value at cost** ₹0.00 (stock below 0 counts as 0). No **Low** badge (no reorder level).

**GSTK-06 Stock count lower than the system stock**
Pre: Salt 1 kg at 47 Pack (GSTK-03).
1. Press **Count** on Salt 1 kg.
2. Check the dialog: title **Count Salt 1 kg**, box **Counted on the shelf (Pack)**, box **Note**, button **Save**.
3. Type 45, Note "Shelf count", press **Save**.
4. Press **Moves** on Salt 1 kg.
Expected: Toast "Salt 1 kg: stock is now 45 Pack." Dialog closes. Row shows "45 Pack", **Value at cost** ₹900.00. Moves: newest row "Stock count", **Change** "-2" in red, **Note** "Shelf count", **By** owner; then "Sale" "-3", "Supplier bill" "+50".

**GSTK-07 Count equal to the stock adds no move**
Pre: GSTK-06 done (Salt 45).
1. Press **Count** on Salt 1 kg, type 45, press **Save**.
2. Press **Moves** on Salt 1 kg.
Expected: Toast "Salt 1 kg: stock is now 45 Pack." Stock stays 45. Moves list is the same as after GSTK-06 (no new "Stock count" row, because the difference is 0).

**GSTK-08 Count a loose (kg) product and count to 0**
Pre: Sugar loose at 0.000 Kg, no cost price; Biscuits 250 g at -2 Pack (GSTK-05).
1. Press **Count** on Sugar loose; label reads **Counted on the shelf (Kg)**. Type 12.5, **Save**.
2. As cashier, bill 1.25 kg of P5 and pay in cash; as owner, reload.
3. Press **Count** on Biscuits 250 g, type 0, **Save**.
Expected: 1. Toast "Sugar loose: stock is now 12.500 Kg."; row "12.500 Kg", **Value at cost** ₹0.00 (no cost price yet). 2. Sugar loose "11.250 Kg". 3. Toast "Biscuits 250 g: stock is now 0 Pack."; row "0 Pack", no longer red; **Moves** shows "Stock count" "+2".

**GSTK-09 Checks on stock count (neg)**
Pre: after GPUR-01. Open **Count** on Salt 1 kg (Pack) unless said.
1. Leave the box empty, **Save**. 2. Type ten. 3. Type -1. 4. Type 1.5. 5. Type 100001. 6. On Sugar loose type 0.7505. 7. Type 2.50 on Salt.
Expected: each refused in the dialog's alert, dialog stays open, stock and moves unchanged: 1. "Type the quantity." 2. "Use numbers only, like 12 or 1.5." 3. "Use numbers only, like 12 or 1.5." 4. "Pieces and packs are counted in whole numbers." 5. "The quantity must be 0 or more, up to 1,00,000." 6. "Use at most 3 decimals for kg and litre." 7. "Pieces and packs are counted in whole numbers." Typing 0.750 on Sugar loose is accepted (trailing zeros do not count as decimals). The **Note** box takes at most 80 characters.

**GSTK-10 Take damaged goods out with a reason**
Pre: after GPUR-01 (Detergent 10 Pack); Sugar loose at 11.250 Kg (GSTK-08).
1. Press **Damage** on Detergent 1 kg. Dialog **Damage of Detergent 1 kg**, boxes **Damaged quantity (Pack)** and **Reason** with hint "For example expired or broken pack.", and **Kind of loss** (P7-03b) showing Other until a reason is typed.
2. Type 2, Reason "Broken pack" (Kind of loss turns to Damaged), **Save**.
3. Press **Damage** on Sugar loose, type 0.25, Reason "Wet bag", **Save**.
4. Open **Moves** of Detergent 1 kg.
Expected: 2. Toast "Detergent 1 kg: 2 Pack taken out as damaged."; row "8 Pack", ₹880.00. 3. Toast "Sugar loose: 0.250 Kg taken out as damaged."; row "11.000 Kg". 4. Newest move "Damage", "-2" in red, **Note** "Broken pack".

**GSTK-11 Checks on damage (neg)**
Pre: after GPUR-01. Open **Damage** on Detergent 1 kg (Pack).
1. Empty quantity, Reason "Broken", **Save**. 2. Quantity 0. 3. Quantity ten. 4. Quantity -2. 5. Quantity 1.5. 6. Quantity 100001. 7. Quantity 2, Reason empty. 8. Quantity 2, Reason only spaces.
Expected: each refused, dialog stays open, nothing saved, stock unchanged: 1. "Type the quantity." 2. "The quantity must be more than 0, up to 1,00,000." 3. "Use numbers only, like 12 or 1.5." 4. "Use numbers only, like 12 or 1.5." 5. "Pieces and packs are counted in whole numbers." 6. "The quantity must be more than 0, up to 1,00,000." 7 and 8. "Say why, for example expired or broken pack." The **Reason** box takes at most 80 characters.

**GSTK-12 Damage more than in stock (edge)**
Pre: Biscuits 250 g at 0 Pack (GSTK-08).
1. Press **Damage** on Biscuits 250 g, type 1, Reason "Torn pack", **Save**.
Expected: Before saving, the dialog warns "This is more than the 0 Pack in stock, so stock will go below 0. Save only if the count was wrong." (GAP03b). Accepted (the server does not check stock). Toast "Biscuits 250 g: 1 Pack taken out as damaged."; row "-1 Pack" in red, ₹0.00.

**GSTK-13 Set a reorder level and see Low stock**
Pre: GSTK-03 done (Butter 24, Rice 3).
1. Press **Reorder level** on Butter 100 g. Dialog **Reorder level of Butter 100 g**, box **Reorder level (Piece)**, hint "The product shows as low at or below this. Leave it empty for no alert." Type 10, **Save**.
2. Press **Reorder level** on Rice 5 kg, type 3, **Save**.
3. Tick **Only low stock**. 4. Untick it.
Expected: 1. Toast "Butter 100 g: reorder level saved."; **Reorder at** "10"; no **Low** (24 > 10). 2. Toast "Rice 5 kg: reorder level saved."; **Reorder at** "3"; red **Low** badge beside "3 Pack" (3 is at the level). 3. Only Rice 5 kg is listed; top value shows ₹1140.00 (rows shown only). 4. All rows back.

**GSTK-14 Low badge at the boundary, and clearing the level**
Role: Cashier, then Owner. Pre: GSTK-13 done (Butter 24, level 10; Rice 3, level 3).
1. As cashier, bill P2 × 14 and pay. As owner, reload.
2. **Count** Butter 100 g as 11, **Save**.
3. Press **Reorder level** on Rice 5 kg: the box already shows "3". Empty the box, **Save**.
Expected: 1. Butter "10 Piece" with **Low** (at the level counts as low). 2. Butter "11 Piece", **Low** gone. 3. Toast "Rice 5 kg: reorder level saved."; **Reorder at** "Not set"; **Low** gone although stock is 3.

**GSTK-15 Checks on reorder level (neg)**
Pre: after GPUR-01. Open **Reorder level** on Salt 1 kg (Pack) unless said.
1. Type 2.5. 2. Type abc. 3. Type 100001. 4. On Sugar loose type 0.7505. 5. Type -3.
Expected: each refused, dialog stays open, level unchanged: 1. "Pieces and packs are counted in whole numbers." 2. "Use numbers only, like 12 or 1.5." 3. "The quantity must be 0 or more, up to 1,00,000." 4. "Use at most 3 decimals for kg and litre." 5. "Use numbers only, like 12 or 1.5." Typing 0 is accepted (the product shows **Low** only when stock is 0 or below); 10.5 on Sugar loose is accepted and shows "10.500".

**GSTK-16 Nothing low on stock**
Pre: no product is at or under its reorder level (e.g. after GSTK-14 step 3).
1. Tick **Only low stock**.
Expected: "Nothing is low on stock right now." and no table.

**GSTK-17 Moves dialog**
Pre: GSTK-06 and GSTK-10 done.
1. Press **Moves** on Salt 1 kg. 2. Read the columns. 3. Press **Done**. 4. Press **Moves** on a product with no moves (e.g. Sugar loose before GSTK-08).
Expected: 1. Title **Moves of Salt 1 kg**. 2. Columns **When** (date and time), **What**, **Change**, **Note**, **By**; newest first: "Stock count" -2 "Shelf count"; "Sale" -3; "Supplier bill" +50. In-moves start with "+", out-moves in red with "-". Kinds read "Sale", "Supplier bill", "Stock count", "Damage". 3. Dialog closes. 4. "No stock moves yet." Only the latest 100 moves are listed.

**GSTK-18 Stock value uses the latest cost price**
Pre: Salt 1 kg at 45 Pack, cost 20 (value ₹900.00).
1. Enter supplier bill ST/1002 from Shree Traders: Salt 1 kg qty 10, cost 22 (see GPUR).
2. Open **Grocery stock**.
Expected: Salt 1 kg "55 Pack", **Value at cost** ₹1210.00 (all 55 valued at the new cost 22, not an average). Top total goes up by ₹310.00.

**GSTK-19 Manager can do all stock work**
Role: Manager. Pre: after GPUR-01.
1. Sign in as manager.kirana@test.local. Open **Menu & stock ▾ → Grocery stock**.
2. **Count** Detergent 1 kg as 9; **Damage** 1 with Reason "Leaking"; **Reorder level** 5.
3. Open **Moves** of Detergent 1 kg.
Expected: Screen opens with the same rows and value. Toasts "Detergent 1 kg: stock is now 9 Pack.", "Detergent 1 kg: 1 Pack taken out as damaged.", "Detergent 1 kg: reorder level saved." Row "8 Pack". Moves show "Stock count" -1 and "Damage" -1 with **By** the manager.

**GSTK-20 Cashier cannot see stock (neg)**
Role: Cashier.
1. Sign in as cashier.kirana@test.local. Look at the menu.
2. Type /retail/stock in the address bar.
Expected: No **Grocery stock** entry in the menu. The stock list, stock value and Count/Damage/Reorder level buttons do not show. The server refuses the cashier's stock reads, counts and damage (forbidden); stock unchanged.

**GSTK-21 Other business sees none of this stock (neg)**
Role: Owner of Other Kirana. Pre: after GPUR-01 in Test Kirana; Other Kirana has no grocery products.
1. Sign in as the Other Kirana owner, open **Grocery stock**.
2. Search 8901000000019.
Expected: 1. "No grocery products found."; no Test Kirana product, stock or value. 2. "No grocery products found." Test Kirana's stock unchanged.

**GSTK-22 Stock is per outlet**
Pre: Test Kirana has a second outlet "Outlet 2"; after GPUR-01 at Outlet 1.
1. Sign in as owner at Outlet 2, open **Grocery stock**.
2. Press **Moves** on Salt 1 kg.
3. **Count** Salt 1 kg as 5 at Outlet 2; switch back to Outlet 1.
Expected: 1. Same products, all "0 Pack"/"0.000 Kg", "Stock value at cost: ₹0.00". 2. "No stock moves yet." 3. Outlet 2 Salt "5 Pack"; Outlet 1 Salt still "50 Pack".

**GSTK-23 Grocery billing not switched on (neg)**
Role: Owner of a business without grocery billing (e.g. a restaurant).
1. Open /retail/stock.
Expected: Error message "Grocery billing is not switched on for this shop."; no table and no stock value.

---

## 9. Supplier bills (GPUR)

Role: Owner unless said. Screen: **Menu & stock ▾ → Supplier bills** (route /retail/purchases, owner and manager only). Pre for all: P1–P6 exist and are active; before GPUR-01 no product has a cost price or stock. "Error line" means the red message under **Save bill**; on any error the bill is not saved, the screen stays on **New supplier bill**, and stock, cost price and MRP do not change.

**GPUR-01 Enter the opening supplier bill by scanning**
Pre: no supplier bills yet.
1. Open **Menu & stock ▾ → Supplier bills**. Note the empty text.
2. Press **Enter supplier bill**. Check title **New supplier bill**, boxes **Supplier**, **Bill number**, **Bill date** (today filled in), **Note**, **Scan or type a product** (cursor already in it), **Add**, and hint "Barcode, short code or name. Each product goes on the bill once."
3. Supplier "Shree Traders", Bill number "ST/1001", Bill date yesterday, Note "Opening stock".
4. Scan 8901000000019 (scanner sends Enter).
5. On the Salt 1 kg line set **Quantity** 50, **Cost price (₹)** 20.
6. Scan 8901000000026: Quantity 24, Cost 48. Scan 8901000000057: Quantity 10, Cost 110. Scan 8901000000064: Quantity 5, Cost 380.
7. Press **Save bill**.
Expected: 1. "No supplier bills yet. Enter one when goods arrive." 4. Line Salt 1 kg (unit "Pack" under the name), Quantity "1", Cost price empty, MRP "28"; **Amount** blank; cursor back in the scan box. 5. Amount ₹1000.00; "Bill total: ₹1000.00". 6. Amounts ₹1152.00, ₹1100.00, ₹1900.00; MRP filled 58, 140, 450; "Bill total: ₹5152.00". 7. Toast "Bill ST/1001 from Shree Traders saved: ₹5152.00." Back on the list: one row, **Bill date** yesterday, **Supplier** Shree Traders, **Bill number** ST/1001, **Products** 4, **Total** ₹5152.00. **Grocery stock**: Salt 50, Butter 24, Detergent 10, Rice 5 Pack; each product's cost price is now 20, 48, 110, 380; each has a "Supplier bill" move.

**GPUR-02 Bill total as you type**
Pre: none. Start **Enter supplier bill**, add Salt 1 kg.
1. Quantity 50, Cost 20. 2. Change Quantity to 5. 3. Change Cost to abc. 4. Cost 20.50, Quantity 3. 5. Add Butter 100 g, Quantity 2, Cost 48.
Expected: 1. Amount ₹1000.00, "Bill total: ₹1000.00". 2. ₹100.00 / ₹100.00. 3. Amount blank, "Bill total: ₹0.00" (a line with a wrong number is left out of the total). 4. ₹61.50 / ₹61.50. 5. Butter ₹96.00; "Bill total: ₹157.50". Nothing is saved until **Save bill**.

**GPUR-03 Add by short code and by name; pick from several**
Pre: start **Enter supplier bill**.
1. Type P4's short code in **Scan or type a product**, press **Add**.
2. Type butter, press **Add**.
3. Type 1 kg, press **Add**.
4. Press **Salt 1 kg** among the buttons shown.
Expected: 1. Detergent 1 kg line added. 2. Butter 100 g line added directly (one match). 3. No line yet; a row of buttons (**Pick the product**) with at least **Salt 1 kg** and **Detergent 1 kg**. 4. Salt 1 kg line added, buttons gone, scan box cleared.

**GPUR-04 Same product twice is refused (neg)**
Pre: new bill with Salt 1 kg, Quantity 50.
1. Scan 8901000000019 again.
Expected: Message "Salt 1 kg is already on the bill. Change its quantity." Still one Salt line, Quantity 50.

**GPUR-05 Product not found (neg)**
Pre: new bill.
1. Type xyz, **Add**. 2. Scan 8901000009999.
Expected: "No product found for xyz. Add it under Grocery products first." then "No product found for 8901000009999. Add it under Grocery products first." No line added.

**GPUR-06 Remove a line**
Pre: new bill with Salt 1 kg 50 × 20 and Butter 100 g 24 × 48 ("Bill total: ₹2152.00").
1. Press **Remove** on the Butter 100 g line.
Expected: Butter line gone; "Bill total: ₹1000.00". Scanning Butter again adds it back (no "already on the bill" message).

**GPUR-07 Loose product in kg**
Pre: P5 Sugar loose, MRP 44, no cost price.
1. New bill: Supplier "Shree Traders", Bill number "ST/1003". Type sugar, **Add**.
2. Quantity 1.255, Cost 40. 3. Quantity 10.5, Cost 40. 4. **Save bill**.
5. Open **Grocery stock**.
Expected: 1. Line Sugar loose, unit "Kg", Quantity "1", MRP "44". 2. Amount ₹50.20. 3. Amount ₹420.00, "Bill total: ₹420.00". 4. Toast "Bill ST/1003 from Shree Traders saved: ₹420.00." 5. Sugar loose "10.500 Kg", **Value at cost** ₹420.00.

**GPUR-08 Lower MRP brings the selling price down**
Pre: after GPUR-01 (Butter MRP 58, sale 56, cost 48, stock 24).
1. New bill: Shree Traders, "ST/1004". Add Butter 100 g: Quantity 12, Cost 47, MRP 55.
2. **Save bill**. 3. Open Butter 100 g under Grocery products, then **Grocery stock**.
Expected: Amount ₹564.00; toast "Bill ST/1004 from Shree Traders saved: ₹564.00." Butter: MRP 55, selling price 55 (was 56), cost price 47. Stock "36 Piece", **Value at cost** ₹1692.00.

**GPUR-09 Higher MRP, and an empty MRP keeps the old one**
Pre: after GPUR-01.
1. New bill: Shree Traders, "ST/1005". Add Salt 1 kg: Quantity 10, Cost 22, MRP 30. Add Detergent 1 kg: Quantity 5, Cost 112, clear the MRP box.
2. **Save bill**. 3. Check both products and **Open** the bill.
Expected: "Bill total: ₹780.00"; saved. Salt: MRP 30, selling price stays 25, cost 22. Detergent: MRP stays 140, cost 112. In the bill, the Detergent line's **MRP (₹)** is blank.

**GPUR-10 Last cost price and MRP filled in**
Pre: GPUR-01 saved.
1. New bill, scan 8901000000019.
Expected: Salt 1 kg line: Quantity "1", Cost price "20", MRP "28" (after GPUR-09: "22" and "30"). Amount ₹20.00.

**GPUR-11 Checks on the bill header (neg)**
Pre: new bill with Salt 1 kg 1 × 20 unless said.
1. Supplier empty or spaces. 2. Bill number empty. 3. Bill date tomorrow (typed). 4. Supplier and bill number filled, no product lines. 5. Try to type 101 letters in **Supplier**, 41 in **Bill number**, 201 in **Note**.
Expected: Error line: 1. "Type the supplier's name." 2. "Type the supplier's bill number." 3. "The bill date can't be in the future." 4. "Add at least one product." 5. The boxes stop at 100, 40 and 200 characters. Nothing saved.

**GPUR-12 Checks on line quantity (neg)**
Pre: new bill, Shree Traders, "ST/1090", Salt 1 kg cost 20 as line 1.
1. Quantity empty. 2. ten. 3. 0. 4. -5. 5. 1.5. 6. 100001. 7. Add Sugar loose as line 2 (cost 40), Quantity 1.2345.
Expected: Error line: 1. "Line 1: Type the quantity." 2. "Line 1: Use numbers only, like 12 or 1.5." 3. "Line 1: The quantity must be more than 0, up to 1,00,000." 4. "Line 1: Use numbers only, like 12 or 1.5." 5. "Line 1: Pieces and packs are counted in whole numbers." 6. "Line 1: The quantity must be more than 0, up to 1,00,000." 7. "Line 2: Use at most 3 decimals for kg and litre." Nothing saved.

**GPUR-13 Checks on cost price and MRP (neg)**
Pre: new bill, Shree Traders, "ST/1091", Salt 1 kg Quantity 1 as line 1.
1. Cost empty. 2. Cost abc. 3. Cost 0. 4. Cost 20.555. 5. Cost 20, MRP abc. 6. Cost 20, MRP 1000001. 7. Cost 20.50, MRP 28.00.
Expected: Error line: 1. "Line 1: Type the cost price." 2. "Line 1: Use numbers only in prices, like 45 or 45.50." 3. "Line 1: Prices must be more than 0, up to 10,00,000." 4. "Line 1: Use at most 2 decimals in prices." 5. "Line 1: Use numbers only in prices, like 45 or 45.50." 6. "Line 1: Prices must be more than 0, up to 10,00,000." 7. Accepted; amount ₹20.50.

**GPUR-14 Cost price above MRP (neg)**
Pre: Detergent 1 kg MRP 140. New bill, Shree Traders, "ST/1006".
1. Detergent Quantity 1, Cost 150, MRP 140, **Save bill**.
2. Clear the MRP box (Cost 150), **Save bill**.
3. Cost 136, MRP 135, **Save bill**.
4. Cost 140, MRP 140, **Save bill**.
Expected: 1. "Line 1: The cost price is more than the MRP. Check the bill." (checked on screen, nothing sent). 2. Refused by the server against the product's MRP 140: "Line 1: the cost price is more than the MRP. Check the bill." 3. As step 1. 4. Saved (cost equal to MRP is allowed): "Bill ST/1006 from Shree Traders saved: ₹140.00." Stock rises by 1 only once.

**GPUR-15 Same supplier bill entered twice (neg)**
Pre: GPUR-01 saved (Salt 50).
1. New bill: Supplier " shree traders ", Bill number "ST/1001", Salt 1 kg 1 × 20, **Save bill**.
2. Change Supplier to "SHREE TRADERS", **Save bill**.
3. **Back to the list**; open **Grocery stock**.
Expected: 1 and 2. Error line "This supplier's bill is already entered. Open it from the purchase list." 3. List still has one ST/1001; Salt still "50 Pack"; no new move.

**GPUR-16 Same bill number from another supplier is allowed**
Pre: GPUR-01 saved.
1. New bill: Supplier "Patel Distributors", Bill number "ST/1001", Salt 1 kg 5 × 20, **Save bill**.
Expected: Toast "Bill ST/1001 from Patel Distributors saved: ₹100.00." List shows two ST/1001 rows (two suppliers). Salt stock +5.

**GPUR-17 Two people save the same bill at once (neg)**
Role: Owner and Manager on two devices.
1. Both fill Shree Traders, "ST/1100", Salt 1 kg 2 × 20.
2. Press **Save bill** on both at the same moment.
Expected: One saves ("Bill ST/1100 from Shree Traders saved: ₹40.00."); the other shows "This supplier's bill is already entered. Open it from the purchase list." One ST/1100 in the list; Salt stock +2 only.

**GPUR-18 Product switched off while the bill is open (neg)**
Pre: new bill, Shree Traders, "ST/1101", Biscuits 250 g as line 1 (1 × 20).
1. In another tab switch P3 off under Grocery products.
2. Press **Save bill**.
Expected: Error line "Line 1: this product is not in your list." Nothing saved.

**GPUR-19 List and search**
Pre: GPUR-01, GPUR-07, GPUR-08, GPUR-16 saved (bill dates: ST/1001 yesterday, others today).
1. Open **Supplier bills**. 2. Type shree in **Supplier or bill number**, **Search**. 3. Search st/100. 4. Search PATEL. 5. Search zzz. 6. Clear and **Search**.
Expected: 1. Columns **Bill date**, **Supplier**, **Bill number**, **Products**, **Total**; newest bill date first (same date: last entered first). 2. Only Shree Traders bills. 3. Bills whose number contains "ST/100" (case ignored). 4. Only Patel Distributors. 5. "No supplier bill matches." 6. All bills. At most 100 latest bills are listed.

**GPUR-20 Open a saved bill**
Pre: GPUR-01 saved.
1. Press **Open** on ST/1001 (button "Open bill ST/1001 from Shree Traders").
2. Press **Done**.
Expected: Dialog **Bill ST/1001 from Shree Traders**; line under the title: the bill date and " · Opening stock". Columns **Product**, **Quantity**, **Cost price (₹)**, **MRP (₹)**, **Amount**: Salt 1 kg "50 Pack" ₹20.00 ₹28.00 ₹1000.00; Butter 100 g "24 Piece" ₹48.00 ₹58.00 ₹1152.00; Detergent 1 kg "10 Pack" ₹110.00 ₹140.00 ₹1100.00; Rice 5 kg "5 Pack" ₹380.00 ₹450.00 ₹1900.00; "Bill total: ₹5152.00". No edit or delete. **Done** closes it.

**GPUR-21 Back to the list without saving**
Pre: new bill with Supplier, Bill number and two lines.
1. Press **Back to the list**. 2. Press **Enter supplier bill** again.
Expected: 1. List shown with no new bill; stock unchanged. 2. Empty form, no lines, Bill date today.

**GPUR-22 Manager enters a bill; cashier cannot (neg)**
1. As manager.kirana@test.local open **Menu & stock ▾ → Supplier bills**; enter Shree Traders "ST/1007", Rice 5 kg 2 × 380, **Save bill**.
2. As cashier.kirana@test.local look at the menu, then type /retail/purchases.
Expected: 1. "Bill ST/1007 from Shree Traders saved: ₹760.00."; Rice stock +2; the owner sees the bill in the list. 2. No **Supplier bills** entry; the list and **Enter supplier bill** do not show; the server refuses the cashier's list and save (forbidden); stock unchanged.

**GPUR-23 Other business: no access to Test Kirana bills (neg)**
Role: Owner of Other Kirana. Pre: GPUR-01 saved in Test Kirana; Other Kirana has its own product with barcode 8901000000019 (or any product).
1. Open **Supplier bills**. 2. Search ST/1001. 3. Enter Shree Traders "ST/1001" with its own product, **Save bill**.
Expected: 1. "No supplier bills yet. Enter one when goods arrive." 2. "No supplier bill matches." 3. Saved (bill numbers are unique per business, not across businesses). Test Kirana's list and stock unchanged.

**GPUR-24 Second outlet**
Pre: Test Kirana has "Outlet 2"; GPUR-01 saved at Outlet 1.
1. As owner at Outlet 2, open **Supplier bills**.
2. Enter Shree Traders "ST/1001", Salt 1 kg 1 × 20, **Save bill**.
3. Enter Shree Traders "ST/2001", Salt 1 kg 3 × 20, **Save bill**.
Expected: 1. "No supplier bills yet. Enter one when goods arrive." 2. "This supplier's bill is already entered. Open it from the purchase list." (the check covers the whole business). 3. Saved; Outlet 2 Salt "3 Pack"; Outlet 1 Salt unchanged and ST/2001 not in Outlet 1's list.

**GPUR-25 Grocery billing not switched on (neg)**
Role: Owner of a business without grocery billing.
1. Open /retail/purchases.
Expected: Error message "Grocery billing is not switched on for this shop."; no **Enter supplier bill** button.

---

## 10. Grocery returns (GRET)

Role: Owner unless said. Returns is under **Menu & stock** ▾ → **Returns** (owner and manager only).

Bills used here (make them at **Grocery billing** as Cashier, note each bill number from the top of the receipt, "Bill no. N"):

| Bill | Lines (in this order) | Discount | Total | Paid |
| --- | --- | --- | --- | --- |
| R1 | P1 Salt 1 kg ×4, P2 Butter 100 g ×2, P3 Biscuits 250 g ×3 | none | ₹302.00 | Cash 302 |
| R2 | P4 Detergent 1 kg ×1, P3 Biscuits 250 g ×3 | Shop discount "Staff (10% off)" | ₹198.00 | Cash 198 |
| R3 | P5 Sugar loose 2.5 kg | none | ₹110.00 | Cash 110 |
| R4 | P6 Rice 5 kg ×1, P2 Butter 100 g ×1 | none | ₹476.00 | Cash 276, UPI 200 |
| R5 | P1 Salt 1 kg ×2, P3 Biscuits 250 g ×1 | none | ₹80.00 | Cash 50, UPI 30 |
| R6 | P4 Detergent 1 kg ×2, P3 Biscuits 250 g ×2 | none | ₹320.00 | Cash 120, **On khata** 200 for Ramesh Patel |

"Staff" is made by the owner at **Menu & stock** ▾ → **Grocery discounts** → **Add discount**, **Discount name** Staff, **Discount** 10.

**GRET-01 Returns screen with nothing returned yet**
Role: Owner. Pre: no returns taken in Test Kirana.
1. Menu & stock ▾ → **Returns**.
Expected: title **Returns**, hint "Goods a customer brought back from a paid bill. Stock comes back in.", the message "No returns yet." and a **Take a return** button.

**GRET-02 Find a paid cash bill by its number**
Pre: bill R1.
1. **Take a return**. The view title is **Take a return** with a **Back to returns** button and the hint "The bill number is printed at the top of the receipt."
2. **Bill number** = R1's number. **Find bill**.
Expected: the line "Bill N, <date and time>, total ₹302.00". Table columns **Product**, **Sold**, **Already back**, **Came back now**. Rows: Salt 1 kg sold 4, Butter 100 g sold 2, Biscuits 250 g sold 3; **Already back** 0 on each; an empty box on each row. Under **Money back by** only **Cash** (no **UPI**, no **Off the khata**). Bottom: "About ₹0.00 back" and **Save return**.

**GRET-03 Bill number checks (neg)**
1. **Bill number** "abc". 2. Empty. 3. "12a". 4. "1234567890" (10 digits). Press **Find bill** each time.
5. A number no paid bill has, e.g. 99999. **Find bill**.
Expected: 1-4 show "Type the bill number in digits." and nothing is looked up. 5 shows "No paid grocery bill has this number at this shop." No product table and no **Save return**.

**GRET-04 Take part of a cash bill back; stock comes back in**
Pre: bill R1. At Menu & stock ▾ → **Grocery stock** note **In stock** for Salt 1 kg (S) and Biscuits 250 g (B).
1. **Take a return**, find R1.
2. **Quantity of Salt 1 kg that came back** = 1. **Quantity of Biscuits 250 g that came back** = 2.
3. **Reason** = " Damaged pack " (with spaces). **Money back by** = **Cash**. **Save return**.
4. Go to **Grocery stock**, open **Moves** of Salt 1 kg.
Expected: before saving the bottom reads "About ₹85.00 back". After saving: toast "Bill N: give ₹85.00 back in cash." and the list view. New top row: **When** = now, **Bill** "Bill N (2 lines)", **Reason** "Damaged pack" (spaces trimmed), **Money back by** "Cash", **Amount** ₹85.00. Stock: Salt S+1, Biscuits B+2. Salt moves show a "Return" move of +1 with note "Bill N: Damaged pack".

**GRET-05 Already back, and All back when a line is done**
Pre: GRET-04 done.
1. **Take a return**, find R1 again.
2. Biscuits = 1, **Reason** "Wrong item", **Cash**, **Save return**.
3. Find R1 again.
Expected: at step 1 **Already back** shows Salt 1, Butter 0, Biscuits 2. Step 2 toast "Bill N: give ₹30.00 back in cash." At step 3 Biscuits shows **Already back** 3 and "All back" instead of a box; Salt and Butter still have boxes.

**GRET-06 Nothing comes back twice (neg)**
Pre: GRET-04 done (3 salts left on R1).
1. Find R1. Salt = 4, **Reason** "Damaged", **Save return**.
2. Open Returns in two browser tabs, find R1 in both. Tab A: Salt 3, reason "Damaged", **Save return**. Tab B (not refreshed): Salt 1, reason "Damaged", **Save return**.
Expected: 1 shows "Salt 1 kg: only 3 can still come back." and nothing is sent. 2: tab A saves "Bill N: give ₹75.00 back in cash."; tab B shows the server message "Line 1: only 0 of Salt 1 kg can still be returned." Salt stock rose by 3 only, one new row in the list.

**GRET-07 Quantity checks on a pack line (neg)**
Pre: bill R4 found (Butter still on the bill).
1. Butter = 1.5. 2. Butter = "abc". 3. Butter = "-1". 4. Butter = 100001. 5. All boxes empty. 6. All boxes 0. Each with **Reason** "Damaged", **Cash**, **Save return**.
Expected: 1 "Butter 100 g: Pieces and packs are counted in whole numbers." 2 and 3 "Butter 100 g: Use numbers only, like 12 or 1.5." 4 "Butter 100 g: The quantity must be 0 or more, up to 1,00,000." 5 and 6 "Type what came back on at least one line." Nothing saved, stock unchanged.

**GRET-08 Reason checks (neg)**
1. Find R4, Butter = 1, **Reason** empty, **Save return**. 2. **Reason** only spaces. 3. Try to type 90 letters in **Reason**.
Expected: 1 and 2 show "Say why the goods came back." and nothing is saved. 3: the box stops at 80 letters. The placeholder reads "For example damaged or wrong item".

**GRET-09 Money back is the price paid after the bill discount (GST included)**
Pre: bill R2 (₹220 less 10% = ₹198.00).
1. Find R2. Check the line "Bill N, <date>, total ₹198.00".
2. Biscuits = 1, **Reason** "Stale", **Cash**, **Save return**.
3. Find R2. Detergent = 1, **Reason** "Leaking", **Cash**, **Save return**.
Expected: Biscuits paid 90 − 9 share of discount = 81, so 1 biscuit = "About ₹27.00 back" and toast "Bill N: give ₹27.00 back in cash." Detergent paid 130 − 13 = 117: toast "Bill N: give ₹117.00 back in cash." The amount includes GST; there is no separate GST line on the return. Not the shelf price ₹30 or ₹130.

**GRET-10 Loose goods, and the last of a line gives back exactly what is left**
Pre: bill R3 (Sugar loose 2.5 kg × 44 = ₹110.00).
1. Find R3. **Sold** shows 2.500.
2. Sugar = 1.111, reason "Insects", **Cash**, **Save return**.
3. Find R3. Sugar = 1.111, same reason, **Save return**.
4. Find R3. Sugar = 0.278, same reason. Read the bottom line, then **Save return**.
Expected: 2 and 3 each "About ₹48.88 back" and toast "Bill N: give ₹48.88 back in cash." 4: the screen estimate reads "About ₹12.23 back" but the toast says "Bill N: give ₹12.24 back in cash." (the last of a line gives back the rest). Total back 48.88 + 48.88 + 12.24 = ₹110.00. Sugar stock up by 2.500 kg; the line then shows "All back".

**GRET-11 Loose quantity checks (neg)**
Pre: a fresh bill like R3.
1. Sugar = 1.2345. 2. Sugar = 3 (more than 2.5 sold).
Expected: 1 "Sugar loose: Use at most 3 decimals for kg and litre." 2 "Sugar loose: only 2.500 can still come back." Nothing saved.

**GRET-12 Money back by UPI, up to what was paid by UPI**
Pre: bill R4 (Cash 276, UPI 200).
1. Find R4.
2. Butter = 1, **Reason** "Wrong item", **Money back by** = **UPI**, **Save return**.
3. Find R4 again.
Expected: at 1 **Money back by** shows **Cash** and **UPI**, with "Up to ₹200.00 can go back by UPI." Step 2 toast "Bill N: send ₹56.00 back by UPI."; list row **Money back by** "UPI", ₹56.00. Step 3 shows "Up to ₹144.00 can go back by UPI."

**GRET-13 UPI refund more than the UPI left (neg)**
Pre: GRET-12 done.
1. Find R4. Rice = 1, reason "Wrong item", **UPI**, **Save return**.
2. Change to **Cash**, **Save return**.
Expected: 1 shows "Only ₹144.00 of this bill was paid by UPI and not yet given back. Give the rest in cash." Nothing saved, Rice stock unchanged. 2 toast "Bill N: give ₹420.00 back in cash."; Rice stock +1.

**GRET-14 UPI choice goes when the UPI is all given back**
Pre: bill R5 (Cash 50, UPI 30).
1. Find R5. Biscuits = 1, reason "Damaged", **UPI**, **Save return**.
2. Find R5 again.
3. Salt = 2, reason "Damaged", **Cash**, **Save return**.
Expected: 1 toast "Bill N: send ₹30.00 back by UPI." 2: only **Cash** under **Money back by**, no "Up to … can go back by UPI." line. 3 toast "Bill N: give ₹50.00 back in cash." Every line then shows "All back".

**GRET-15 Money back off the khata**
Pre: bill R6 on Ramesh Patel's khata (₹200 on khata); Ramesh owes ₹200.00 (Grocery billing ▾ → **Khata**).
1. Find R6.
2. Detergent = 1, reason "Leaking", **Money back by** = **Off the khata**, **Save return**.
3. Grocery billing ▾ → **Khata**, **Open** Ramesh Patel.
Expected: at 1 **Money back by** shows **Cash** and **Off the khata** (no **UPI**) and "Up to ₹200.00 can come off the khata." Step 2 toast "Bill N: ₹130.00 taken off the khata."; list row "Off the khata", ₹130.00. Ramesh now owes ₹70.00. The khata shows "Return on bill N" −₹130.00 at the top.

**GRET-16 Off the khata more than allowed (neg)**
Pre: GRET-15 done (₹70 of R6 still on khata, Ramesh owes ₹70).
1. Find R6 ("Up to ₹70.00 can come off the khata."). Detergent = 1, **Off the khata**, reason "Leaking", **Save return**.
2. On Khata, **Take payment** from Ramesh ₹50.00 cash (owes ₹20.00).
3. Find R6. Biscuits = 1 (₹30), **Off the khata**, reason "Stale", **Save return**.
4. Change to **Cash**, **Save return**.
Expected: 1 "Only ₹70.00 of this bill is on khata and not yet taken off. Give the rest in cash." 3 "The customer owes only ₹20.00 on khata now. Give the rest in cash." Nothing saved at 1 and 3. 4 toast "Bill N: give ₹30.00 back in cash."; Ramesh still owes ₹20.00.

**GRET-17 Wrong refund or lines sent straight to the server (API, neg)**
Role: Owner, using an API client on `POST /api/retail/returns/bill/{number}` for bill R1 (cash only).
1. refund "card". 2. refund "upi". 3. refund "khata". 4. line position 9. 5. position 1 listed twice. 6. position 1 with no quantity. 7. reason " ". 8. reason of 81 letters. 9. no lines.
Expected: each refused (400) with: 1 "Choose how the money goes back: cash, UPI or khata." 2 "This bill was not paid by UPI, so give the money back in cash." 3 "This bill was not on khata, so give the money back in cash." 4 "Line 9: this line is not on the bill." 5 "Line 1: this line is listed twice." 6 "Line 1: type the quantity that came back." 7 "Say why the goods came back, for example damaged or wrong item." 8 "Keep the reason to 80 letters." 9 "Pick at least one product to return." Nothing saved, stock unchanged.

**GRET-18 Back to returns saves nothing**
1. **Take a return**, find R4, type Butter 1 and a reason.
2. **Back to returns**.
Expected: the list shows no new row; stock unchanged.

**GRET-19 Manager can take a return**
Role: Manager. Pre: a paid cash bill with P2 Butter ×1.
1. Menu & stock ▾ → **Returns** → **Take a return**, find the bill, Butter 1, reason "Damaged", **Cash**, **Save return**.
Expected: toast "Bill N: give ₹56.00 back in cash."; row in the list.

**GRET-20 Cashier cannot take returns (neg)**
Role: Cashier.
1. Look under Menu & stock ▾. 2. Open `/retail/returns` by address. 3. API: `GET /api/retail/returns` and `POST /api/retail/returns/bill/{R1}`.
Expected: no **Returns** item for the cashier; the page does not open for the cashier; both API calls answer 403. Nothing saved.

**GRET-21 Other business and other outlet (neg)**
Pre: Other Kirana has paid bills; note one number that exists only there (or a number Test Kirana has not reached yet).
1. Test Kirana owner: find that number.
2. Other Kirana owner: open **Returns**.
3. If Test Kirana has a second outlet: sign in there and find R1's number.
Expected: 1 "No paid grocery bill has this number at this shop." (and if both shops have bill N, only Test Kirana's bill shows). 2 Other Kirana's list has none of Test Kirana's returns. 3 "No paid grocery bill has this number at this shop."

---

## 11. Khata, customer credit (GKHT)

Role: Cashier unless said. Khata is under **Grocery billing** ▾ → **Khata**. Counter bill used here: P6 Rice 5 kg ×1 + P2 Butter 100 g ×1 = ₹476.00.

**GKHT-01 Khata is off until a customer is added**
Pre: Test Kirana has no khata customers.
1. Owner: Grocery billing ▾ → **Khata**.
2. Cashier: same page.
3. Cashier: **Grocery billing**, scan Rice and Butter, **Take payment**.
Expected: 1 title **Khata**, hint "Credit for regular customers. Only customers added here can buy on khata, up to their limit.", message "No khata customers yet. Khata stays off until you add one." and **Add customer**. 2 "No khata customers yet. Ask the owner to add them." and no **Add customer**. 3 the dialog "Take ₹476.00" has only **Cash** and **UPI**; no **Khata customer**.

**GKHT-02 Owner adds a credit customer with a limit**
Role: Owner.
1. **Add customer**. Dialog **Add khata customer**.
2. **Name** "Ramesh Patel", **Mobile (optional)** "+91 98765 00001", **Credit limit** 2000 (hint "Most they can owe at one time, up to ₹1,00,000."), **Note (optional)** empty. **Save customer**.
Expected: no **Can buy on khata** box when adding. Toast "Ramesh Patel added to the khata." Row: Ramesh Patel, 9876500001 under the name, **Credit limit** ₹2,000.00, **Owes** ₹0.00, **Can still take** ₹2,000.00; **Take payment** greyed out; **Open** and **Edit** shown. Line above the table "Customers on this list owe ₹0.00 in all."

**GKHT-03 Add more customers; mobile is optional**
Role: Owner.
1. Add "Sita Shah", mobile "98765-00002", limit 500.
2. Add "Mohan Lal", mobile empty, limit 100000.
Expected: both saved. Sita shows 9876500002. Mohan has no mobile, limit ₹1,00,000.00. List sorted by name: Mohan Lal, Ramesh Patel, Sita Shah.

**GKHT-04 Customer field checks (neg)**
Role: Owner. **Add customer**:
1. **Name** empty, limit 500. 2. Mobile "12345". 3. **Credit limit** empty. 4. Limit 0. 5. Limit 100001. 6. Limit "abc". 7. Limit 500.555. 8. Type 70 letters in **Name**, 120 in **Note (optional)**.
Expected: 1 "Type the customer's name." 2 "Type a 10-digit mobile number, or leave it empty." 3 "Type the credit limit." 4-7 "The credit limit must be more than ₹0, up to ₹1,00,000, with at most 2 decimals." 8 the boxes stop at 60 and 100 letters. The dialog stays open; nothing saved.

**GKHT-05 Same mobile twice (neg)**
Role: Owner.
1. Add "Suresh Shah", mobile 9876500001, limit 500.
2. Mobile "919876500001".
Expected: both show "Another customer has this mobile number." Nothing saved.

**GKHT-06 Cashier and manager on the Khata page**
1. Cashier opens **Khata**. 2. Manager opens **Khata**. 3. Cashier API: `POST /api/retail/khata/customers`, `GET /api/retail/khata/customers/{Ramesh id}`.
Expected: 1 the list with **Take payment** only: no **Add customer**, **Open**, **Edit** or **Show stopped customers**. 2 the manager sees **Add customer**, **Open**, **Edit** and **Show stopped customers** and can add a customer. 3 both 403.

**GKHT-07 Search by name or mobile**
1. **Name or mobile** "ramesh", **Search**. 2. "00002". 3. "987". 4. Clear and **Search**.
Expected: 1 Ramesh Patel only. 2 Sita Shah only (4 or more digits match the mobile). 3 "No customer matches this search." 4 all active customers again. The "owe … in all" line counts only the rows shown.

**GKHT-08 Put the rest of a bill on khata at the counter**
Pre: Ramesh owes 0.
1. **Grocery billing**, scan Rice and Butter (₹476.00), **Take payment**.
2. **Khata customer**: options "No khata" (chosen), "Mohan Lal (can take ₹1,00,000.00)", "Ramesh Patel (can take ₹2,000.00)", "Sita Shah (can take ₹500.00)". Pick Ramesh.
3. **Cash** 176. Press **Rest on khata**.
4. **Save bill**.
5. Open **Khata**.
Expected: after picking, an **On khata** box and **Rest on khata** appear. Step 3 fills **On khata** = 300 and the check line reads "Give back ₹0.00". Receipt shows Cash ₹176.00 and **On khata** ₹300.00. Khata: Ramesh **Owes** ₹300.00, **Can still take** ₹1,700.00.

**GKHT-09 Credit limit refusal at the counter (neg)**
Pre: Sita owes 0.
1. Scan Rice ×2 (₹840.00), **Take payment**, **Khata customer** = Sita Shah.
2. **On khata** 840.
3. **Save bill**.
Expected: the check line reads "This customer can take only ₹500.00 more on khata."; **Save bill** shows the same message in red. No bill saved, stock unchanged.

**GKHT-10 Rest on khata never passes the limit**
Pre: GKHT-09 dialog still open.
1. Clear **On khata**, leave **Cash** empty, press **Rest on khata**.
2. **Cash** 340. **Save bill**.
Expected: 1 fills 500 and the check line reads "₹340.00 more is needed." 2 "Give back ₹0.00"; bill saved; receipt **On khata** ₹500.00. Sita owes ₹500.00, can still take ₹0.00; at the counter she shows "Sita Shah (can take ₹0.00)".

**GKHT-11 Khata amount checks in the pay dialog (neg)**
Bill ₹476.00, **Khata customer** = Ramesh Patel.
1. **UPI** 200, **On khata** 300. 2. **On khata** "-5". 3. "10.555". 4. "abc". 5. **Cash** 100, **On khata** 300. 6. Pick "No khata".
Expected: 1 "The khata part can't be more than the bill after UPI." 2-4 "Type amounts in numbers." 5 "₹76.00 more is needed." Pressing **Save bill** in 1-5 shows the same message; nothing saved. 6 the **On khata** box goes away and the typed khata is dropped.

**GKHT-12 Server refuses a stale khata bill (neg)**
Role: Cashier and Owner in two browsers.
1. Cashier: bill ₹476.00, **Take payment**, pick Ramesh (owes 300). **On khata** 476.
2. Owner: **Edit** Ramesh, **Credit limit** 300, **Save customer**.
3. Cashier: **Save bill**.
4. Owner: restore limit 2000. Cashier: pick Mohan Lal in an open dialog; Owner stops Mohan (untick **Can buy on khata**); Cashier **Save bill** with **On khata** 100 and Cash 376.
Expected: 3 "Ramesh Patel can take ₹0.00 more on khata. Take the rest in cash or UPI." 4 "This customer can't buy on khata. Ask the owner." No bill saved in either; stock unchanged.

**GKHT-13 Take a khata payment in cash**
Pre: Ramesh owes ₹300.00.
1. **Take payment** on Ramesh's row. Dialog "Payment from Ramesh Patel (owes ₹300.00)".
2. **Amount paid** (pre-filled 300) = 100, **Paid by** **Cash** (default), **Note (optional)** "Part". **Save payment**.
Expected: toast "Ramesh Patel paid ₹100.00 in cash. Still owes ₹200.00." Row: **Owes** ₹200.00, **Can still take** ₹1,800.00.

**GKHT-14 Payment by UPI clears the khata**
1. **Take payment** on Ramesh, 200, **Paid by** **UPI**, **Save payment**.
Expected: toast "Ramesh Patel paid ₹200.00 by UPI. Still owes ₹0.00." **Owes** ₹0.00, **Take payment** greyed out. Payment modes offered are only **Cash** and **UPI**.

**GKHT-15 Payment checks (neg)**
Pre: Sita owes ₹500.00. **Take payment** on Sita.
1. **Amount paid** empty. 2. "abc". 3. 0. 4. 10.555. 5. 600.
6. Two tabs: tab A takes 300 cash; tab B (not refreshed) saves 300.
7. API: `POST /api/retail/khata/customers/{id}/payments` with mode "card".
Expected: 1 "Type the amount." 2 "Use numbers only, like 250 or 99.50." 3 "The amount must be more than ₹0." 4 "Use at most 2 decimals." 5 "Sita Shah owes ₹500.00. Take at most that." 6 tab B "Sita Shah owes ₹200.00. Take at most that." 7 "Choose how the money came: cash or UPI." Nothing saved except tab A's payment; Sita now owes ₹200.00.

**GKHT-16 Open a customer's khata**
Role: Owner. Pre: GKHT-08, 13, 14 done.
1. **Open** on Ramesh Patel.
2. **Done**.
3. **Open** on Mohan Lal.
Expected: dialog "Khata of Ramesh Patel", line "Owes ₹0.00. Credit limit ₹2,000.00.", newest first: "Paid by UPI" −₹200.00; "Paid in cash" with note "Part" −₹100.00; "Bill N" +₹300.00, each with date and time. **Done** closes it. 3 "Nothing on this khata yet."

**GKHT-17 A return off the khata shows on the khata**
Role: Owner. Pre: GRET-15 done.
1. **Open** on Ramesh Patel.
Expected: a line "Return on bill N" −₹130.00 (newer than "Bill N" +₹200.00 for R6); **Owes** dropped by ₹130.00; **Can still take** rose by ₹130.00.

**GKHT-18 Lower the limit below what is owed**
Role: Owner. Pre: GKHT-15 done, Sita owes ₹200.00.
1. **Edit** on Sita. Dialog "Edit Sita Shah". **Credit limit** 100. **Save customer**.
Expected: toast "Sita Shah saved." Row: **Credit limit** ₹100.00, **Owes** ₹200.00 (not wiped), **Can still take** ₹0.00. At the counter "Sita Shah (can take ₹0.00)"; any **On khata** amount is refused with "This customer can take only ₹0.00 more on khata."

**GKHT-19 Stop a customer's khata**
Role: Owner.
1. **Edit** Sita, untick **Can buy on khata**, **Save customer**.
2. Tick **Show stopped customers**.
3. Cashier: open **Khata**, then the counter pay dialog.
4. Owner: **Take payment** on Sita 100 cash.
5. Owner: **Edit** Sita, tick **Can buy on khata**, save.
Expected: 1 Sita leaves the list. 2 Sita shows with a **Stopped** badge and still owes ₹200.00. 3 Sita is in neither the cashier's list nor **Khata customer**. 4 toast "Sita Shah paid ₹100.00 in cash. Still owes ₹100.00." 5 Sita is back for the cashier and at the counter.

**GKHT-20 Whole bill on khata; receipt shows On khata**
1. Bill ₹476.00, **Take payment**, pick Ramesh, **Rest on khata** with Cash and UPI empty, **Save bill**.
Expected: **On khata** fills 476, "Give back ₹0.00". Receipt shows **On khata** ₹476.00. Ramesh owes ₹476.00 more than before.

**GKHT-21 Extra cash with a khata part gives no change (neg)**
Rule (Mahesh, 15 Dec 2026): a bill with a khata part gives no change. Cash can't be more than the part not on khata.
1. Bill ₹476.00, pick Ramesh, **Cash** 300, **On khata** 200, **Save bill**. 2. Change **Cash** to 276, **Save bill**.
Expected: 1: check line and message "Part of this bill is on khata, so there is no change: take at most ₹276.00 in cash."; nothing is saved and Ramesh owes nothing new. The API refuses the same bill with the same message. 2: "Give back ₹0.00"; the bill saves with ₹200.00 on khata and Ramesh owes ₹200.00.

**GKHT-22 Khata sale sent without a customer (API, neg)**
Role: Cashier, `POST /api/retail/sales` for one Rice.
1. khata 100, cash 320, no customerId. 2. khata 100, cash 320, customerId 999999. 3. Ramesh's customerId, khata 99.999, cash 330. 4. Ramesh's customerId, khata 420, upi 100.
Expected: 1 "Pick the customer whose khata this bill goes on." 2 "This customer can't buy on khata. Ask the owner." 3 "Use at most 2 decimals in the khata amount." 4 "The khata amount can't be more than what is left of the bill after UPI." No bill saved.

**GKHT-23 Other business sees nothing (neg)**
Role: Owner of Other Kirana.
1. Open **Khata**. 2. Counter pay dialog. 3. **Add customer** "Ramesh P", mobile 9876500001, limit 500.
Expected: 1 "No khata customers yet. Khata stays off until you add one." (none of Test Kirana's customers). 2 no **Khata customer**. 3 saved: the mobile is unique only within a business.

---

## 12. Grocery reports (GRPT)

Role: Owner unless said.

Worked day used in GRPT-03 to GRPT-09 (prices include GST; no offer and no shop discount on these products):

| Bill | Lines | Paid | Bill total |
|---|---|---|---|
| A | Detergent 1 kg x 2 = 260.00, Butter 100 g x 1 = 56.00 | Cash 500, give back 184 | 316.00 |
| B | Rice 5 kg x 1 = 420.00, Sugar loose 1.5 kg = 66.00 | UPI 486 | 486.00 |
| C | Butter 100 g x 2 = 112.00 | On khata (Ramesh Patel) | 112.00 |
| Held | Butter 100 g x 1 | not paid | not a sale |

Then: khata payment from Ramesh Patel ₹50 in cash; return of 1 Detergent 1 kg from Bill A, money back in cash: 260.00 x 1/2 = ₹130.00.

**GRPT-01 Open the reports screen**
Role: Owner. Pre: Test Kirana has the grocery module on.
1. Open **Reports > Grocery reports** (route /retail/reports).
2. Look at the top of the page.
Expected: Heading **Grocery reports**. Date boxes **From** and **To** both hold today's business day (yyyy-mm-dd). Buttons **Show**, **Today**, **Last 7 days**, **This month**. Below: **Sales**, **Money in**, **GST** with the link **Download GST (CSV)**, and **Stock value now**. **Best sellers** shows only when something was sold; **Day by day** shows only when more than one day is picked.

**GRPT-02 Days with nothing sold**
Pre: Test Kirana made no grocery bills on 1 and 2 Nov 2026.
1. Set **From** 2026-11-01 and **To** 2026-11-02, press **Show**.
Expected: Under **Sales**: "No bills or returns on these days." Under **Money in**: only **Cash in hand** ₹0.00 and **UPI in** ₹0.00 (no other rows). Under **GST**: "No GST on these days." **Best sellers** is not shown. **Day by day** shows 2 rows, 2026-11-01 and 2026-11-02, each Bills 0, Billed ₹0.00, Returned ₹0.00. The CSV link points to /api/retail/reports/gst.csv?from=2026-11-01&to=2026-11-02.

**GRPT-03 Sales of the day add up**
Role: Cashier for bills, Owner for the return and the report. Pre: a business day with no other grocery bills, returns or khata payments at Test Kirana yet (run this block first thing; otherwise note every figure before step 1 and check the change). Khata customer Ramesh Patel (credit limit ₹2,000) exists. No offer is on for P2, P4, P5, P6.
1. As Cashier on **Grocery billing**, scan Detergent 1 kg twice and Butter 100 g once. Press **Take payment**, type **Cash** 500, press **Save bill**. Note the bill number (Bill A).
2. Scan Rice 5 kg, then type Sugar loose and set **Quantity of Sugar loose** to 1.5. **Take payment**, **All UPI**, **Save bill** (Bill B).
3. Scan Butter 100 g twice. **Take payment**, pick **Khata customer** Ramesh Patel, put 112 **On khata**, **Save bill** (Bill C).
4. Scan Butter 100 g once and press **Hold bill**.
5. On **Khata**, **Take payment from Ramesh Patel**, **Amount paid** 50, **Paid by** cash, **Save payment**.
6. As Owner on **Returns**, **Take a return**, type Bill A's number in **Bill number**, **Find bill**, type 1 in **Quantity of Detergent 1 kg that came back**, **Money back by** cash, **Reason** "Torn pack", **Save return**.
7. Open **Grocery reports** (today).
Expected: Step 1 shows "Give back ₹184.00". Step 6 shows ₹130.00 back. **Sales**: **Bills** 3, **Billed** ₹914.00, no **Discount given** row, **Customers saved on MRP** ₹56.00 (22 + 30 + 4), **Returns (1)** ₹130.00, **Net sales** ₹784.00. The held bill is not counted.

**GRPT-04 Money in: cash and UPI**
Pre: GRPT-03 done.
1. On **Grocery reports** (today), read **Money in**.
Expected: **Cash in hand** ₹236.00 (316 kept on bills - 130 given back + 50 khata paid in cash). **UPI in** ₹486.00. **Put on khata** ₹112.00. **Khata paid back in cash** ₹50.00. **Returns paid in cash** ₹130.00. Rows that are ₹0 are not shown: no **Khata paid back by UPI**, **Returns paid by UPI**, **Returns taken off khata**. Hint under the table: "Cash in hand is cash kept on bills, less cash given back, plus khata paid in cash." No card payment row anywhere.

**GRPT-05 GST by rate and by HSN, return taken off**
Pre: GRPT-03 done.
1. Read the **GST** table (by rate), then **By HSN**.
Expected: By rate (columns **Rate**, **Taxable**, **CGST**, **SGST**, **Total**):
- 5%: 462.86, 11.57, 11.57, 486.00
- 12%: 150.00, 9.00, 9.00, 168.00
- 18%: 110.17, 9.92, 9.91, 130.00

By HSN (sorted by HSN):
- 0405, 12%: 150.00, 9.00, 9.00, 168.00 (Butter: 50.00 + 100.00 taxable)
- 1006, 5%: 400.00, 10.00, 10.00, 420.00
- 1701, 5%: 62.86, 1.57, 1.57, 66.00
- 3402, 18%: 110.17, 9.92, 9.91, 130.00 (sold 220.34 + 39.66 GST; return took off 110.17 + 19.83)

Hint: "Returns are taken off on the day they were made." All amounts shown with ₹.

**GRPT-06 Download GST (CSV)**
Pre: GRPT-03 done.
1. Press **Download GST (CSV)**.
2. Open the file in a text editor or Excel.
Expected: File grocery-gst-<today>-to-<today>.csv downloads. Content, line by line:
```
HSN,GST rate,Taxable value,CGST,SGST,Total tax,Total
0405,12.00,150.00,9.00,9.00,18.00,168.00
1006,5.00,400.00,10.00,10.00,20.00,420.00
1701,5.00,62.86,1.57,1.57,3.14,66.00
3402,18.00,110.17,9.92,9.91,19.83,130.00
Total,,723.03,30.49,30.48,60.97,784.00
```
A product with no HSN would show "No HSN" in the first column.

**GRPT-07 Best sellers**
Pre: GRPT-03 done.
1. Read **Best sellers** (columns **Product**, **Quantity**, **Amount**).
Expected: In this order: Rice 5 kg, 1, ₹420.00; Butter 100 g, 3, ₹168.00; Detergent 1 kg, 1, ₹130.00 (2 sold less 1 back); Sugar loose, 1.500, ₹66.00. At most 10 rows; a product whose amount is 0 or less after returns is left out.

**GRPT-08 Returns by UPI and khata, khata paid by UPI**
Pre: GRPT-03 to -07 done.
1. **Returns > Take a return**, Bill B, 0.5 kg Sugar loose back, **Money back by** UPI, **Save return**.
2. **Take a return**, Bill C, 1 Butter 100 g back, money back to khata, **Save return**.
3. On **Khata**, take ₹20 from Ramesh Patel, **Paid by** UPI.
4. Refresh **Grocery reports** (today).
Expected: Step 1 gives back ₹22.00 (66.00 x 0.5/1.5); step 2 ₹56.00. **Returns (3)** ₹208.00, **Net sales** ₹706.00. **Money in**: **Cash in hand** ₹236.00, **UPI in** ₹484.00 (486 - 22 + 20), new rows **Khata paid back by UPI** ₹20.00, **Returns paid by UPI** ₹22.00, **Returns taken off khata** ₹56.00. **By HSN**: 0405 now 100.00, 6.00, 6.00, 112.00; 1701 now 41.91, 1.05, 1.04, 44.00 (return took off 20.95 + 1.05). Best sellers: Rice ₹420.00, Detergent ₹130.00, Butter 2 ₹112.00, Sugar 1.000 ₹44.00.

**GRPT-09 Quick ranges and day by day**
Pre: GRPT-03 done today (2026-12-15 used as example).
1. Press **Last 7 days**. 2. Press **This month**. 3. Press **Today**.
Expected: 1: **From** 2026-12-09, **To** 2026-12-15; **Day by day** shows 7 rows (columns **Day**, **Bills**, **Billed**, **Returned**), today's row 3, ₹914.00, ₹130.00 (₹208.00 after GRPT-08). 2: **From** 2026-12-01, **To** 2026-12-15, 15 rows. 3: both dates back to today, **Day by day** hidden. Quick ranges count from the shop's business day, not the PC's date.

**GRPT-10 Date checks on the screen (neg)**
1. **From** 2026-12-20, **To** 2026-12-15, **Show**. 2. Clear **From**, **Show**. 3. **From** 2026-01-01, **To** 2026-04-30 (120 days), **Show**. 4. **From** 2026-01-01, **To** 2026-04-02 (92 days), **Show**.
Expected: 1: error "The end date is before the start date." 2: "Pick both dates." 3: "Pick at most 92 days." No request goes to the server for 1 to 3 and the error has a retry button. 4 is allowed and shows the report.

**GRPT-11 Date checks by the server (neg)**
Role: Owner, browser address bar or API tool.
1. /api/retail/reports/sales?from=15-12-2026 2. /api/retail/reports/sales?from=2026-11-02&to=2026-11-01 3. /api/retail/reports/sales?from=2026-01-01&to=2026-04-30 4. /api/retail/reports/gst.csv?to=yesterday 5. /api/retail/reports/sales?from=2026-11-01 (no to) 6. /api/retail/reports/sales (no dates)
Expected: 1 to 4 refused (400) with "Use dates like 2026-12-15.", "The end date is before the start date.", "Pick at most 92 days.", "Use dates like 2026-12-15." 5 gives the single day 2026-11-01. 6 gives today's business day.

**GRPT-12 Business day follows the outlet clock**
Pre: outlet time zone Asia/Kolkata. Note the outlet's business day start hour; change it for the test, then put it back.
1. Set the outlet's business day start hour to a time later than now (e.g. now 11:00, set 12).
2. As Cashier, make a cash bill of Butter 100 g x 1 (₹56).
3. Open **Grocery reports** (**Today**), then pick yesterday's date in **From** and **To**.
4. Put the day start hour back.
Expected: The first load's **From**/**To** show yesterday's date (the business day has not yet started). The ₹56 bill counts in yesterday's business day, not in the calendar date. With the day start hour back, new bills count on today.

**GRPT-13 Stock value now**
Role: Owner, then Manager. Pre: Butter 100 g has a cost price (e.g. ₹48) and **In stock** 0 or more on **Grocery stock**; Sugar loose has stock and no cost price.
1. Note **At cost price**, **At selling price**, **At MRP** and "Products with stock: N".
2. On **Grocery stock**, **Count** Butter 100 g to its current stock + 5.
3. Reload **Grocery reports**. 4. Sign in as Manager and open it.
Expected: Each value = sum over products with stock above 0 of stock x cost / selling / MRP. After step 2: **At cost price** +₹240.00, **At selling price** +₹280.00, **At MRP** +₹290.00 (N grows by 1 only if Butter was at 0). A product with stock below 0 adds nothing. "Products with stock but no cost price: {n}. The cost value leaves them out." shows while Sugar loose has no cost price. Manager sees the same figures.

**GRPT-14 Discount given shows only when there was one**
Pre: GOFR-14 bill (discount ₹9.30) made today, or any bill with **Shop discount**.
1. Open **Grocery reports** (today).
Expected: **Discount given** row appears with the day's total discount (includes ₹9.30). On a day with no discount the row is not shown.

**GRPT-15 Role access (neg)**
1. Manager opens **Reports > Grocery reports**. 2. Cashier looks for the menu item. 3. Cashier opens /retail/reports directly. 4. Cashier calls /api/retail/reports/sales, /api/retail/reports/gst.csv and /api/retail/reports/stock-value.
Expected: 1 works, all sections shown. 2: no **Grocery reports** item. 3: the page does not open for a cashier. 4: each refused with 403 Forbidden; no figures returned.

**GRPT-16 Each business and outlet sees only its own (neg)**
Pre: Other Kirana (and, if present, a second Test Kirana outlet) has its own bills today.
1. Owner of Other Kirana opens **Grocery reports** for today. 2. Test Kirana owner opens it.
Expected: Other Kirana sees none of Test Kirana's bills, returns, khata, GST rows or best sellers, and the reverse. Reports are per outlet: a bill in outlet 2 is not in outlet 1's report. Stock value counts only the business's own products.

**GRPT-17 Return of an older bill counts on the return day**
Pre: a paid bill from an earlier day (e.g. yesterday's GRPT-12 bill of Butter 100 g, ₹56).
1. Return 1 Butter 100 g from it today, cash back. 2. Open today's report, then yesterday's.
Expected: Today: **Returns** +₹56.00, **Cash in hand** -₹56.00, HSN 0405 taxable -50.00, CGST -3.00, SGST -3.00, but **Bills** and **Billed** unchanged. Yesterday's report unchanged (bill still counted, no return).

**GRPT-18 Reports match the day's bills from all tests**
Pre: end of the test day; all bills, returns and khata payments of the other sections are done.
1. List every paid grocery bill of today (bill numbers and totals from the printed bills), every return and every khata payment.
2. Open **Grocery reports** (today) and download the CSV.
Expected: **Bills** = number of paid bills (held and deleted held bills not counted). **Billed** = sum of bill totals. **Returns (n)** = number and sum of returns. **Net sales** = Billed - Returns. **Cash in hand** = cash kept on bills - cash refunds + khata paid in cash, and matches the drawer. **UPI in** = UPI on bills - UPI refunds + khata paid by UPI. The CSV **Total** equals **Net sales** less the day's round-offs (e.g. GOFR-14's bill adds 177.00 to Net sales but 176.70 to the CSV). Offer bills count at the offer price.

---

## 13. Shelf price labels (GLBL)

Role: Owner unless said.

Label figures for the shared products:

| Product | Big price | MRP line | Saving | Foot |
|---|---|---|---|---|
| Salt 1 kg | ₹25.00 | MRP ₹28.00 (struck) | Save ₹3.00 | bars 8901000000019 |
| Butter 100 g | ₹56.00 | MRP ₹58.00 (struck) | Save ₹2.00 | bars 8901000000026 |
| Biscuits 250 g | ₹30.00 | MRP ₹30.00 (not struck) | none | bars 8901000000033 |
| Detergent 1 kg | ₹130.00 | MRP ₹140.00 (struck) | Save ₹10.00 | bars 8901000000057 |
| Sugar loose | ₹44.00 per kg | MRP ₹44.00 (not struck) | none | short code SUG1 as text |
| Rice 5 kg | ₹420.00 | MRP ₹450.00 (struck) | Save ₹30.00 | bars 8901000000064 |

**GLBL-01 Open the labels screen**
1. Open **Menu & stock ▾ → Shelf labels** (route /retail/labels).
Expected: Heading **Shelf price labels**, hint "Find products, say how many labels each needs, pick a size and print. Prices come from the product list." Search box **Product name or code** with **Find**. Under **Labels to print**: "Add products to print their labels." **Label size** shows **Small (38 × 25 mm)**. **Print labels** is disabled.

**GLBL-02 Find and add one product**
1. Type "Salt" in **Product name or code**, press **Find**.
2. Press **Add** beside Salt 1 kg.
Expected: Result row "Salt 1 kg ₹25.00" with **Add**. After Add: table row Salt 1 kg, **Labels** 1, **Remove**. One label in the preview: name Salt 1 kg, ₹25.00 in large bold, "MRP ₹28.00" struck through, boxed "Save ₹3.00", and a barcode picture (name "Barcode 8901000000019") with the 13 digits under the bars. **Print labels** is enabled.

**GLBL-03 More copies**
1. Press **Add** beside Salt 1 kg again. 2. Type 5 in **Labels for Salt 1 kg**.
Expected: 1: **Labels** shows 2, preview shows 2 identical labels. 2: preview shows 5 labels. The sheet still has one row for Salt 1 kg.

**GLBL-04 Price, MRP and saving for each product**
1. Find and add Salt, Butter, Biscuits, Detergent, Rice, one label each.
Expected: Each label matches the table above. Biscuits 250 g (MRP = price) shows "MRP ₹30.00" not struck and no **Save** box. Labels appear in the order the products were added.

**GLBL-05 Loose goods show per kg**
Pre: Sugar loose sold by kg, short code SUG1, no barcode.
1. Find "Sugar", **Add**.
Expected: Label shows ₹44.00 with small "per kg" beside it, "MRP ₹44.00" not struck, no **Save**, and "SUG1" printed as text at the foot (no bars). A product sold by litre would show "per litre".

**GLBL-06 Barcode only for a valid EAN-13**
Pre: a product whose barcode is not a valid 13-digit EAN (e.g. an in-house code such as KIR-1001; a 13-digit code with a wrong last digit can't be saved).
1. Find and add it.
Expected: No bars are drawn; the code is printed as plain text at the foot of the label. A product with neither barcode nor short code shows no code line.

**GLBL-07 Two label sizes**
1. Add Salt 1 kg (2 labels). 2. Open **Label size**.
3. Pick **Shelf strip (60 × 30 mm)**. 4. Pick **Small (38 × 25 mm)** again.
Expected: 2: only two sizes listed. 3: preview labels become larger (60 x 30 mm, bigger text). 4: back to 38 x 25 mm. Sheet rows and counts are kept.

**GLBL-08 Print the labels**
Pre: Salt 1 kg x 2 and Rice 5 kg x 1 on the sheet, size **Shelf strip (60 × 30 mm)**. Plain or sticker paper in the printer.
1. Press **Print labels**. 2. Look at print preview, print. 3. Close the print dialog.
Expected: The browser print dialog opens. Only the 3 labels print (no menu, search box or table), starting at the top left, labels not split across pages, borders light grey. After closing the dialog the screen looks as before.

**GLBL-09 Printed barcode scans at the counter**
Pre: GLBL-08 printed labels.
1. As Cashier on **Grocery billing**, scan the barcode on the printed Salt 1 kg label with the counter scanner.
Expected: Salt 1 kg is added to the bill at ₹25.00, same as scanning the pack.

**GLBL-10 Label count checks (neg)**
Pre: Salt 1 kg on the sheet.
1. **Labels for Salt 1 kg** = 0. 2. = 51. 3. = 2.5. 4. = abc. 5. Empty. 6. Back to 50.
Expected: 1 to 5: red message "Type how many labels Salt 1 kg needs, from 1 to 50.", the preview disappears, **Print labels** disabled. 6: message goes, 50 labels shown, **Print labels** enabled.

**GLBL-11 At most 200 labels at a time (neg)**
1. Add Salt, Butter, Biscuits, Detergent, each 50 labels (200). 2. Add Rice 5 kg (1 label, 201).
Expected: 1: 200 labels shown, printing allowed. 2: "At most 200 labels at a time. Print some, then the rest." shown, preview gone, **Print labels** disabled. Removing Rice brings the 200 back.

**GLBL-12 Remove a product**
1. With Salt and Sugar on the sheet, press **Remove** for Sugar loose (button name "Remove Sugar loose"). 2. Remove Salt 1 kg.
Expected: 1: Sugar's row and labels go; Salt stays. 2: "Add products to print their labels." returns, no red message, **Print labels** disabled.

**GLBL-13 Search finds nothing**
1. Search "Ghee" (no such product). 2. Clear the box, press **Find**.
Expected: 1: "No product found." 2: nothing happens (no search, no message).

**GLBL-14 Relabel after a price change**
Pre: note Detergent 1 kg's price; put it back after the test.
1. Add Detergent 1 kg to the sheet. 2. In the product list change its selling price to ₹125. 3. On **Shelf price labels**, remove Detergent, search again and **Add**.
Expected: Step 1 label: ₹130.00, Save ₹10.00. Step 3 label: ₹125.00, "MRP ₹140.00" struck, "Save ₹15.00". A row added before the change keeps the old price until it is removed and added again.

**GLBL-15 Role access (neg)**
1. Manager opens **Menu & stock ▾ → Shelf labels** and prints Salt 1 kg. 2. Cashier looks for **Shelf labels** in the menu. 3. Cashier opens /retail/labels directly.
Expected: 1 works as for the owner. 2: no **Shelf labels** item. 3: the page does not open for a cashier.

**GLBL-16 Other business's products not found (neg)**
1. Owner of Other Kirana opens **Shelf labels**, searches "Salt 1 kg" and "8901000000019".
Expected: Only Other Kirana's own products are listed; Test Kirana's Salt 1 kg (and its price) never shows. If Other Kirana has no such product: "No product found."

---

## 14. Grocery offers (GOFR)

Role: Owner unless said.

Offer maths (only whole pieces count; the offer comes off the line, then any shop discount is shared over what is left):
- Buy 2 get 1 free on Biscuits 250 g (₹30): every 3 pieces, 1 is free. Saving = floor(qty / 3) x 30.
- 3 for ₹70 on Salt 1 kg (₹25): 3 cost 75 now, so each set of 3 saves 75 - 70 = 5. Saving = floor(qty / 3) x 5.

**GOFR-01 Add a buy-and-get-free offer**
Pre: no offer on Biscuits 250 g.
1. Open **Menu & stock ▾ → Offers** (route /retail/offers).
2. Press **Add offer**. Dialog **Add an offer**.
3. **Offer name** "Buy 2 get 1 free".
4. **Find the product (name or code)** "Biscuits", press **Find**, press **Pick** beside Biscuits 250 g.
5. **Kind of offer** = **Buy some, get some free**; **Customer buys (pieces)** 2; **Gets free (pieces)** 1; **Offer is on** ticked. Press **Save offer**.
Expected: Page heading **Product offers** with the hint about "buy 2 get 1 free". Step 4 shows "Biscuits 250 g · ₹30.00" and after **Pick**: "Product: Biscuits 250 g (₹30.00 each)". Step 5: toast "Buy 2 get 1 free saved.", dialog closes, list row: **Offer** Buy 2 get 1 free, **Product** Biscuits 250 g, **Deal** "Buy 2 get 1 free", **State** On.

**GOFR-02 Add a price-for-many offer (price must be below today's)**
1. **Add offer**, name "3 for ₹70", pick Salt 1 kg, **Kind of offer** = **A price for many**.
2. **Pieces together** 3, **Price for them (₹)** 75, **Save offer**.
3. Change the price to 70, **Save offer**.
Expected: Choosing the kind swaps the fields to **Pieces together** and **Price for them (₹)**. Step 2: "The price for 3 must be below ₹75.00, what 3 cost now." Nothing saved. Step 3: toast "3 for ₹70 saved.", row Deal "3 for ₹70.00", State On.

**GOFR-03 Offer form checks (neg)**
Pre: **Add offer** dialog open.
1. Blank **Offer name**, product picked, **Save offer**. 2. Name filled, no product picked. 3. Buy-get, **Gets free (pieces)** 0. 4. **Customer buys (pieces)** 100. 5. Buys 1.5. 6. Buys "two". 7. Price for many, **Pieces together** 1. 8. **Pieces together** 100. 9. Price blank. 10. Price 0. 11. Price 69.999. 12. Try to type a 61-character name.
Expected: 1: "Enter an offer name of at most 60 characters." 2: "Find and pick the product first." (with "No product picked yet." under the search). 3 to 6: "Buy and free must each be 1 to 99 pieces." 7 and 8: "A price for many needs 2 to 99 pieces." 9 to 11: "Enter the offer price (more than ₹0, at most 2 decimals)." 12: the box stops at 60 characters. Nothing is sent or saved for 1 to 11; the dialog stays open.

**GOFR-04 Product search in the dialog**
1. Search "Sugar". 2. Search "zzz". 3. Search by barcode 8901000000033. 4. Search "a" (many matches).
Expected: 1: "No product sold by the piece or pack was found." (loose goods are left out). 2: same message. 3: Biscuits 250 g with **Pick**. 4: at most 8 results, each "Name · ₹price" with **Pick** (button name "Pick {name}"). Pressing Enter in the box also searches.

**GOFR-05 One offer on per product (neg)**
Pre: GOFR-01 offer on.
1. **Add offer** "3 for ₹80" on Biscuits 250 g, price for many, 3 pieces, ₹80, **Offer is on** ticked, **Save offer**.
2. Untick **Offer is on**, **Save offer**.
Expected: 1: "Biscuits 250 g already has an offer on. Switch that one off first." Nothing saved. 2: saved; new row with Deal "3 for ₹80.00", State Off. The counter still uses only Buy 2 get 1 free.

**GOFR-06 Change an offer**
1. Press **Change** on "3 for ₹70" (button name "Change 3 for ₹70").
2. Change **Price for them (₹)** to 72, **Save offer**.
3. Change it back to 70, **Save offer**.
Expected: Dialog **Change the offer** opens with the fields filled: name, "Product: Salt 1 kg (₹25.00 each)", **A price for many**, 3, 70, **Offer is on** ticked. Step 2: toast "3 for ₹70 saved.", Deal "3 for ₹72.00". Step 3: back to "3 for ₹70.00". No new row is added.

**GOFR-07 Switch an offer off and on**
1. **Change** Buy 2 get 1 free, untick **Offer is on**, **Save offer**.
2. At the counter (reload **Grocery billing**), scan Biscuits 250 g x 3.
3. **Change** the GOFR-05 "3 for ₹80" offer, tick **Offer is on**, **Save offer**.
4. Switch "3 for ₹80" off again and Buy 2 get 1 free on again.
Expected: 1: row State Off, row stays in the list (no delete). 2: no offer tag, line ₹90.00. 3: allowed now that no other Biscuits offer is on; Deal "3 for ₹80.00" On. 4: each saves; switching on Buy 2 get 1 free while "3 for ₹80" is still on would show "Biscuits 250 g already has an offer on. Switch that one off first."

**GOFR-08 Offer that no longer beats today's price (neg)**
Pre: "3 for ₹70" on Salt 1 kg. Put Salt's price back after.
1. In the product list change Salt 1 kg's selling price to ₹23 (3 now cost 69).
2. At the counter scan Salt 1 kg x 3.
3. **Change** "3 for ₹70", leave it on, **Save offer**.
4. Untick **Offer is on**, **Save offer**.
Expected: 2: no offer tag, line ₹69.00 (an offer at or above today's price saves nothing). 3: "The price for 3 must be below ₹69.00, what 3 cost now." 4: saved, State Off (switching off is always allowed).

**GOFR-09 Server checks match the screen (neg)**
Role: Owner via API tool (POST /api/retail/offers), body fields name, kind, productId, buy, free, price, isActive.
1. Name " ". 2. kind "percent". 3. productId 999999. 4. Sugar loose, buy-get 2/1. 5. buy 2, free 0. 6. buy 100, free 1. 7. multi, buy 1, price 30. 8. multi, buy 3, price 0. 9. multi, buy 3, price 69.999. 10. Salt multi, buy 3, price 75. 11. PUT /api/retail/offers/999999. 12. Cashier POSTs a valid offer.
Expected: 400 with 1 "Enter an offer name of at most 60 characters." 2 "Choose the kind of offer: buy and get free, or a price for many." 3 "Choose a product that is on sale." 4 "Offers work only for products sold by the piece or pack." 5, 6 "Buy and free must each be 1 to 99 pieces." 7 "A price for many needs 2 to 99 pieces." 8 "Enter the offer price (more than ₹0)." 9 "The offer price can have at most 2 decimals." 10 "The price for 3 must be below ₹75.00, what 3 cost now." 11: 404. 12: 403. Nothing saved.

**GOFR-10 Who can see and change offers**
1. Manager opens **Menu & stock ▾ → Offers**, adds and changes an offer. 2. Cashier looks for **Offers** in the menu and opens /retail/offers directly. 3. Cashier calls GET /api/retail/offers and /api/retail/offers?all=true. 4. Owner calls /api/retail/offers?all=true.
Expected: 1 works as for the owner. 2: no menu item; the page does not open for a cashier. 3: both return only the offers that are on (switched-off ones hidden). 4: all offers, on ones first. There is no delete anywhere.

**GOFR-11 Empty list and other business (neg)**
1. Owner of Other Kirana opens **Offers**. 2. Other Kirana's cashier scans its own biscuits x 3.
Expected: 1: "No offers yet." (none of Test Kirana's offers). 2: full price; Test Kirana's offers never apply in Other Kirana. Offers belong to the whole business, so all Test Kirana outlets share them.

**GOFR-12 Buy 2 get 1 free at the counter, maths**
Role: Cashier. Pre: only Buy 2 get 1 free on Biscuits 250 g; reload **Grocery billing**. Press **Clear bill** between rows.
1. Scan Biscuits 250 g and set **Quantity of Biscuits 250 g** to each value below.
Expected:

| Qty | Offer tag | Line |
|---|---|---|
| 1 | none | ₹30.00 |
| 2 | none | ₹60.00 |
| 3 | "Buy 2 get 1 free: you save ₹30.00" | ₹60.00 |
| 4 | save ₹30.00 | ₹90.00 |
| 5 | save ₹30.00 | ₹120.00 |
| 6 | save ₹60.00 | ₹120.00 |
| 7 | save ₹60.00 | ₹150.00 |

Bill total equals the line. A part piece (2.5) is refused: "Biscuits 250 g is sold in whole packs."

**GOFR-13 Price for many at the counter, maths**
Role: Cashier. Pre: only "3 for ₹70" on Salt 1 kg. Reload **Grocery billing**.
1. Scan Salt 1 kg and set the quantity to each value below.
Expected:

| Qty | Offer tag | Line |
|---|---|---|
| 2 | none | ₹50.00 |
| 3 | "3 for ₹70: you save ₹5.00" | ₹70.00 |
| 4 | save ₹5.00 | ₹95.00 |
| 6 | save ₹10.00 | ₹140.00 |
| 7 | save ₹10.00 | ₹165.00 |

**GOFR-14 Offer comes off the line before the bill discount**
Role: Cashier. Pre: both offers on; shop discount "Senior citizen" 5% (max ₹50) exists. Reload **Grocery billing**.
1. Scan in this order: Biscuits 250 g x 3, Salt 1 kg x 3, Butter 100 g x 1.
2. In **Shop discount** pick "Senior citizen (5% off)".
3. **Take payment**, **Cash** 200, **Save bill**. Note the bill number.
Expected: Lines: Biscuits ₹60.00 with "Buy 2 get 1 free: you save ₹30.00", Salt ₹70.00 with "3 for ₹70: you save ₹5.00", Butter ₹56.00. Gross 186.00, discount ₹9.30 (5% of 186, shared 3.00 / 3.50 / 2.80), round off ₹0.30, total ₹177.00, "Customer saves ₹55.00" (MRP 232 - 177). Dialog title "Take ₹177.00", "Give back ₹23.00". Without offers the same bill would be ₹210.00.

**GOFR-15 Printed bill shows the offer under its line**
Pre: GOFR-14 bill.
1. Look at the receipt (**Print bill** to print it).
Expected: Under Biscuits 250 g: "Offer Buy 2 get 1 free: -30.00"; under Salt 1 kg: "Offer 3 for ₹70: -5.00" (small italic); none under Butter. Discount Senior citizen 9.30, **Round off** 0.30, **Total** 177.00, cash 200.00, change 23.00, "You saved" 55.00 on MRP 232.00. **GST by HSN code**: 2501 5% taxable 63.33, CGST 1.59, SGST 1.58; 0405 12% taxable 47.50, CGST 2.85, SGST 2.85; 1905 18% taxable 48.31, CGST 4.35, SGST 4.34.

**GOFR-16 Offer appears live as pieces are scanned**
Role: Cashier. Pre: Buy 2 get 1 free on.
1. Type "2*8901000000033" in **Scan barcode or type code or name**, Enter. 2. Scan Biscuits 250 g once more. 3. Lower **Quantity of Biscuits 250 g** to 2.
Expected: 1: line ₹60.00, bill total ₹60.00, no tag. 2: quantity 3, tag "Buy 2 get 1 free: you save ₹30.00", total still ₹60.00. 3: tag disappears, ₹60.00. The saved bill sends only product and quantity; the server works the offer out again.

**GOFR-17 Paid bill keeps its offer after the offer is switched off**
Pre: GOFR-14 bill paid.
1. Switch Buy 2 get 1 free off. 2. Open the GOFR-14 bill again (**Last bill**, or GET /api/retail/sales/{id}). 3. Make a new bill of Biscuits 250 g x 3.
Expected: 2: still Biscuits ₹60.00 with "Offer Buy 2 get 1 free: -30.00", total ₹177.00. 3: ₹90.00, no tag. Switch the offer back on after.

**GOFR-18 Held bill takes the offers that are on when it is paid**
Role: Cashier, Owner for the offer.
1. With Buy 2 get 1 free on, scan Biscuits 250 g x 3 (₹60.00), **Hold bill**.
2. Owner switches the offer off.
3. Cashier reloads **Grocery billing**, opens the held bill (**Held bills (1)**, **Open**), pays cash.
Expected: After reload no tag, line ₹90.00, receipt total ₹90.00 with no offer line. (Switch the offer back on after.)

**GOFR-19 Return from an offer line gives back the line total divided by the pieces**
Rule (Mahesh, 15 Dec 2026): one piece back refunds what the customer paid for the line (after the offer and its share of the bill discount) divided by the pieces, rounded to paise; the last piece gives back the rest.
Pre: GOFR-14 bill (Biscuits line paid 57.00 after its 3.00 discount share).
1. **Returns > Take a return**, the GOFR-14 bill number, 1 Biscuits 250 g back, cash, reason "Damaged", **Save return**.
2. Return the other 2.
Expected: 1: ₹19.00 back (57.00 x 1/3), not ₹30. 2: ₹38.00 (the rest of 57.00). A 4th piece is refused (only 0 can still be returned).

**GOFR-20 Reports use the offer price**
Pre: note **Grocery reports** (today) figures; then make a new bill of Biscuits 250 g x 3 with Buy 2 get 1 free on, cash 60.
1. Refresh **Grocery reports**.
Expected: **Billed** +₹60.00, **Customers saved on MRP** +₹30.00, **Cash in hand** +₹60.00. By HSN 1905 (18%): taxable +50.85, tax +9.15 (CGST 4.58, SGST 4.57 for this bill), total +60.00. **Best sellers**: Biscuits 250 g quantity +3, amount +₹60.00 (not ₹90).

---

## 14a. Cashier shifts (GSHF)

Role: Cashier unless said. Products as in section 0 (Rice 5 kg ₹420, Salt 1 kg ₹25). Route /retail/shifts (**Grocery billing ▾ → Shifts**).

**GSHF-01 Open, bill, X report, close matching**
1. As the cashier open **Shifts**. Expected: "You have no open shift."
2. **Cash in the drawer now (₹)** 1000, press **Open shift**. Expected: toast "Shift opened."; the **X report (shift open)** shows Opening cash ₹1000.00.
3. On **Grocery billing** the bar reads "Your shift is open since ...". Bill Rice 5 kg, cash 500 (change 80). Bill Salt 1 kg x 2 by UPI 50.
4. Back on **Shifts**. Expected: **Bills** 2, **Cash expected** ₹1420.00, **Taken by UPI** ₹50.00.
5. Press **Close shift**; type ₹500 2, ₹100 4, ₹20 1. Expected line: "Counted ₹1420.00 · Expected ₹1420.00 · Matches". Press **Close shift**.
Expected: "Your shift is closed. Here is its Z report."; **Z report (shift closed)** with Cash counted ₹1420.00 and Matches ₹0.00. **Print Z report** prints one receipt-width page.

**GSHF-02 Shift needed before payment (owner setting)**
1. As owner on **Shifts** tick **Cashiers must open a shift before taking payment**. Expected toast "Cashiers now open a shift before billing."
2. As a cashier with no open shift open **Grocery billing**. Expected warning "Open your shift before taking payment." with link **Open shift**.
3. Try to save a paid bill. Expected: refused "Open your shift before taking payment." **Hold** still works.
4. Open a shift, pay the bill. Expected: saved; the X report counts it.
Negative: the cashier doesn't see the tick box; another shop of the same business is not affected.

**GSHF-03 Short drawer needs a note**
1. Open a shift with 500, no bills. **Close shift**, type ₹100 4, ₹50 1, ₹20 2. Expected: "Counted ₹490.00 · Expected ₹500.00 · Short ₹10.00".
2. Press **Close shift** with no note. Expected: "The cash does not match. Write a note for the manager."
3. Type 1.5 in ₹10. Expected line: "Type a whole number of ₹10 pieces (0 to 10000)." Clear it.
4. **Note for the manager** "Gave ₹10 extra change", **Close shift**. Expected: Z report shows Short ₹10.00 and the note.
5. As owner, **All shifts** row shows Short ₹10.00 in red; **Report** opens the Z report.

**GSHF-04 Manager closes a shift left open**
1. Cashier opens a shift with 200 and bills Salt x 4 cash 100, then signs out without closing.
2. As manager, the row shows **Open**. Press **Close**, type ₹100 3. Expected: "Counted ₹300.00 · Expected ₹300.00 · Matches"; after **Close shift** toast "Shift of ... closed." and the row shows Matches ₹0.00.
3. Cashier signs in: no open shift.

**GSHF-05 Money in and out of the drawer**
As manager: open with 300, bill Salt x 4 cash 100, return 1 Salt for cash, bill Salt x 2 on Ramesh Patel's khata, take ₹20 cash khata payment from Ramesh. Expected X report: Cash given back ₹25.00, Khata paid in cash ₹20.00, Put on khata ₹50.00, Cash expected ₹395.00.

**GSHF-06 Negatives**
- Opening cash empty, -1, 10.555 or 100001: refused with a message; nothing opens.
- Open a second shift while one is open: "Your shift is already open."
- A cashier can't see other cashiers' shifts or reports ("You can see only your own shifts.").
- Close a shift that is already closed: "This shift is already closed."

## 14b. Manager PIN for taking things off (GVOD)

Role: Cashier unless said. A manager with PIN 1234 exists (**Staff**). Route /retail/billing and /retail/shifts.

**GVOD-01 Rule on: a cashier needs the PIN to take an item off**
1. As owner on **Shifts** tick **A cashier needs a manager PIN to take an item off, clear a bill or remove a held bill**. Expected toast "Cashiers now need a manager PIN to take things off a bill."
2. As the cashier scan Salt 1 kg and Butter 100 g. Press **×** on Butter. Expected window "Manager PIN to take off Butter 100 g".
3. Type 9999, press **Allow**. Expected: "Wrong manager PIN."; Butter stays on the bill.
4. Type 1234 and reason "Customer changed mind", **Allow**. Expected: toast "Done. Allowed by <manager name>."; Butter is gone, Salt stays.

**GVOD-02 Clear bill and held bills**
1. Scan Salt, press **Clear bill**. Expected window "Manager PIN to clear this bill"; 1234 clears it.
2. Hold a bill as "Aunty". Open **Held bills**, press **Delete**. Expected window "Manager PIN to remove held bill Aunty" (no reason box); 1234 gives "Held bill removed."

**GVOD-03 Rule off, and managers**
1. With the rule off, a cashier's **×** takes the item off at once; nothing shows in the report list.
2. With the rule on, a manager signed in at the counter takes an item off with no window; the report list shows it with the manager as **Allowed by**.

**GVOD-04 Reports**
As owner open **Grocery reports** for today. Expected: **By cashier** has one row per cashier with bills, billed amount, discounts, returns and **Taken off** like "1 · ₹56.00"; **Taken off at the counter** lists each removal with time, cashier, "Butter 100 g × 1", amount, allowed by and reason. Bills from before this change show as "Not known (older bills)".

**GVOD-05 Negatives**
- Five wrong PINs in a row: the sixth try, even with 1234, says "Too many wrong PINs. Wait 15 minutes and try again." (every counter of the business).
- PIN of 3 digits or with letters: "Type the 4 to 6 digit PIN." and nothing is sent.
- A cashier doesn't see the tick box and can't open the removal list or the by-cashier report (403).
- Lowering a quantity from 3 to 2 asks no PIN.

---

## 14c. Customer screen and e-bill (GDSP)

Role: Cashier. Use Chrome or Edge. Route /retail/billing and /retail/display. The owner has saved UPI ID testkirana@okaxis under **Billing settings**.

**GDSP-01 The screen follows the bill**
1. Press **Customer screen**. Expected: a new window with "Welcome" and the shop name, no menu bar.
2. Scan Salt 1 kg. Expected on the screen: Salt 1 kg ₹25.00 highlighted, total ₹25.00, "You save ₹3.00 on MRP".
3. Press **Take payment**, type 25 in **UPI**. Expected: "Amount to pay" ₹25.00 and a QR code; scanning it in a UPI app shows the shop's UPI name and ₹25.00 (do not pay).
4. Press **Save bill**. Expected: "Thank you!" and "Paid ₹25.00 · Bill INV/26-27/..."; after 20 seconds "Welcome" again.

**GDSP-02 Late screen and cash**
1. Scan Salt twice, then open the customer screen. Expected: it shows the two items and ₹50.00 straight away.
2. Pay ₹100 cash. Expected: no QR code; after **Save bill** "Your change: ₹50.00".

**GDSP-03 E-bill**
1. After a bill, type 12345 in **Customer mobile for the e-bill**. Expected: "Type a 10-digit mobile number." and no send links.
2. Type 98250 11111. Expected: **Send on WhatsApp** opens WhatsApp to +91 98250 11111 with the shop name, bill number, total, "Paid: Cash ₹25.00" and "See your bill:" with a link. Open the link on a phone that is not signed in: the whole bill shows. (On a shop PC or http address the message has the items and no link.)
3. A khata bill for Ramesh Patel fills in 9876500001.

**GDSP-04 Negatives**
- With no UPI ID saved, the screen shows the amount to pay and no QR code; /api/retail/store/upi-qr.svg says "Add your UPI ID under Billing settings first."
- An amount of 0 or 2.555 for the QR is refused with a message.
- In a browser with no BroadcastChannel, the screen says "This browser can't follow the counter. Open the customer screen in Chrome or Edge on the counter computer."

---

## 14d. PLU codes and weighing scale labels (GSCL)

Role: Owner, then Cashier. Route /retail/products and /retail/billing. Sugar loose is sold by kg at ₹44.

**GSCL-01 PLU and weight labels**
1. As owner edit Sugar loose, type 101 in **PLU (scale code)**, **Save product**. Expected: the row shows "SUG1 · PLU 101".
2. Open **Weighing scale labels**, tick **Read barcodes printed by the weighing scale**, start 21, **Weight in grams**. Expected example "Example: 2100101007507 is PLU 101 with 750 g." **Save scale settings** shows "Scale label settings saved."
3. As cashier scan (or type) 2100101007507. Expected: Sugar loose 0.75 kg, total ₹33.00. Scan a 1250 g label of PLU 101: quantity 2. Type 101: quantity 3, total ₹132.00.

**GSCL-02 Price labels**
Set start 26 and **Price in paise**. A label for PLU 101 with 03300 gives 0.75 kg and ₹33.00. Expected note on the settings: the bill can differ from the label by a paisa or two.

**GSCL-03 Negatives**
- With labels off, a label shows "Nothing found for ...".
- Unknown PLU: "No product has PLU 404. Add the PLU to the product under Grocery products."
- A PLU on a piece product (Butter): "Butter 100 g is sold by piece, not by kg, so it can't come from a scale label."
- Change the last digit of a label: "This scale label's barcode is damaged. Check the last digit, or type the PLU and the weight."
- The same PLU on two products: "PLU 101 is already used by Sugar loose."; PLU 0 or 123456 is refused.
- A cashier can't change the scale settings (403); starts outside 20 to 29 are refused.

---

## 14e. Owner price rules (GPRC)

Role: Owner, then Cashier. Route /retail/price-rules, /retail/products and /retail/billing. Salt 1 kg (MRP ₹28, sells at
₹25) and Rice 5 kg (MRP ₹450, sells at ₹420) have category Staples; Salt is brand Tata, Rice is brand India Gate.

**GPRC-01 Category rule on screen**
1. As owner open **Price rules**, **Add price rule**: name Staples week, **A whole category**, Staples, 10 percent off the
   MRP, **Save rule**. Expected toast "Staples week saved."; the row shows "Category: Staples", "2 products now", "10% off
   MRP", "Running today".
2. **Grocery products**: Rice shows "Today ₹405.00 (Staples week)"; Salt shows nothing (₹25.20 is not lower than ₹25).
3. As cashier scan Rice then Salt. Expected total ₹405.00 then ₹430.00; pay cash ₹500, change ₹70.

**GPRC-02 Fixed price for one product**
Add a rule for Butter 100 g, **A fixed price** ₹52, first day the day after tomorrow. Expected "Starts later" and the
counter still sells Butter at ₹56. Change the first day to today: Butter sells at ₹52. Untick **Rule is on**: back to ₹56.

**GPRC-03 Lowest wins**
Staples 5% off and India Gate 8% off together: Rice sells at ₹414 (8% rule), Salt stays at ₹25. Bill of one each ₹439.

**GPRC-04 Negatives**
- A cashier gets 403 on /api/retail/price-rules and can't open **Price rules**.
- Fixed ₹27 for Salt: "The rule price must be below the selling price of ₹25.00. Rules only lower prices."
- Fixed ₹30 for Salt: "The rule price can't be more than the MRP of ₹28.00."
- Fixed price for a category: "A fixed price works for one product only. For a category or a brand, take a percent off the MRP."
- 95% off: "Take more than 0% and at most 90% off the MRP."; last day before first day: "The last day can't be before the first day."

## 14f. Starter products and price sheet (GSTR)

Role: Owner, then Cashier; platform owner for GSTR-05. Route /retail/products. A new grocery store with no products.

**GSTR-01 Add a group on screen**
Open **Starter products**, tick **Dal and pulses**, **Add products**. Expected toast "Added 16 products (0 already in your
store). They are not on sale until you check the prices." and "16 products, 16 in your store". Toor dal loose is Off, MRP
₹160, unit kg, HSN 0713, Gujarati name તુવેર દાળ છૂટી. Add the group again: "Your store already has every product of these
groups. Nothing was added." The cashier's search for Toor finds nothing.

**GSTR-02 Price sheet**
**Download products not on sale**; the file opens in Excel with Gujarati names. Set Toor dal loose to selling ₹150, cost
₹138, On sale yes; Moong dal loose to ₹115, yes. Upload. Expected "Prices saved for 2 products. 2 rows of the sheet are on
sale."; a bill of 2 kg Toor and 1 kg Moong is ₹415.

**GSTR-03 Bad sheet**
A row with selling price above the MRP and a row with Id 99999. Expected "Nothing was changed. Fix these rows and upload
the sheet again." with "Row 3: The selling price cannot be more than the MRP." and "Row 4: No product of this store has Id
99999."; no product changes. An empty file: "The file is empty. Download the price sheet, fill it in Excel and upload it
again."

**GSTR-04 Negatives**
- A cashier gets 403 on /api/retail/starter, /api/retail/starter/import and the price sheet, and doesn't see the panel.
- **Add products** with no group ticked: "Pick at least one group of products."

**GSTR-05 Grocery demo data**
On **Businesses**, **Demo data** for an empty grocery store explains the starter products. Expected 269 products on sale;
Tata Salt 1 kg MRP ₹28 sells at ₹26. Again: "This store already has products or bills. Demo data is only for an empty
store." The menu demo on a grocery store: "This is a grocery store. Use the grocery demo data, which adds the starter
products at sample prices."

**GSTR-06 Open Food Facts import (platform owner)**
Run `node scripts/catalog/off-india.mjs --pages 1 --out off.json`, then upload it to a test site. Expected "Added N,
updated 0, kept 0, rejected 0." In a shop's product form, scan one of the imported barcodes: the form fills and the note
ends "Product data from Open Food Facts (openfoodfacts.org), ODbL licence." Upload the same file again: every row is
updated, none added. A shop owner gets 403 on POST /api/catalog/import.

## 14g. Purchase orders (GPO)

Role: Owner, then Manager and Cashier. Route /retail/purchase-orders. Test Kirana after GPUR-01; Salt reorder level 60.

**GPO-01 Order from low stock and share it**
**New order**, supplier Shree Traders, mobile 98250 12345, **Add low-stock products**. Expected "1 low-stock products
added." and Salt 1 kg quantity 70 at cost ₹20. **Save draft**: heading "PO-1 · Shree Traders", status Draft. **Send to
supplier**: status Sent, order text starts "Purchase order PO-1", To: Shree Traders, "1. Salt 1 kg: 70 pack", and
**Open in WhatsApp** opens a chat with 919825012345. A new suggestion no longer lists Salt.

**GPO-02 Two deliveries**
Order Rice 5 kg x 10 at ₹380. **Goods received**, bill ST/2001, Rice 6: status Part received, Rice stock 11, the order's
Deliveries list ST/2001. **Goods received** again, bill ST/2002, Rice 4 at ₹390: status Received, stock 15, Rice cost
₹390. The same bill number twice is refused.

**GPO-03 Negatives**
- A draft with no lines: "Add at least one product." A mobile of 9 digits: "Type the supplier's 10-digit mobile number,
  or leave it empty." A delivery date yesterday: "The delivery date can't be in the past."
- The same product twice on an order: "Line 2: this product is already on the order. Change the quantity on its first
  line."
- Receiving a product that is not on the order is refused: "Line 1: this product is not on the order. Enter it as a
  separate supplier bill."
- A sent order can't be changed: "Only a draft order can be changed. Close this one and make a new order for anything
  more."
- A cashier gets 403 on /api/retail/purchase-orders and doesn't see **Purchase orders** in the menu. Other Kirana sees
  none of Test Kirana's orders.

**GPO-04 Close and cancel**
An order with 3 of 10 received: **Close order** says "What came stays in stock. The rest won't be expected any more."; status Closed. An order with nothing received:
**Close order** says "Nothing came on this order, so it will be cancelled."; status Cancelled. Closed orders can't be sent, changed or received:
"This order is closed. Enter more goods as a new supplier bill."

## 14h. Stock take (GTK)

Role: Owner, Manager and Cashier, on a computer with a USB or Bluetooth handheld scanner and on a phone. Route
/retail/stock-take. Test Kirana after GPUR-01 (Salt 50, Butter 24, Detergent 10, Rice 5).

**GTK-01 Full stock take**
**Start stock take** with no category: heading "Stock take 1", the cursor in the scan box. Scan Detergent three times
with the handheld scanner: "Detergent 1 kg: +1, counted 3" after the third, without touching the screen. **Undo**:
counted 2. Type 48, scan Salt; **Change** Salt to 49. The owner sees Salt stock 50, difference -1, value at cost. Stock
is still 50 before posting. **Post stock take**: "Stock take 1 posted: 2 products, short ..."; Salt 49, Detergent 2,
Butter and Rice unchanged; Salt's stock history shows a count of -1 with the note "Stock take 1".

**GTK-02 Blind count and many devices**
The manager starts a take. The cashier on a phone and the manager on the computer both scan Butter (10 each): counted 20.
The cashier sees "20 piece" but no stock, difference or value columns and no Post or Cancel buttons. After a bill for 1
Butter, the manager posts: Butter 19 (counted 20 minus the 1 sold after counting).

**GTK-03 Category and uncounted products**
Put Salt and Rice in category Staples. Start a take for "staples": the heading shows Staples and 2 not counted. Scanning
Butter: "Butter 100 g is not in Staples, so it is not part of this stock take." Count Rice 5, post with **Set the 1
products nobody counted to 0** ticked: Salt 0, Rice 5, Butter 24.

**GTK-04 Negatives**
- A second take while one is open: "Stock take 1 is still open. Post it or cancel it before starting another."
- Post with nothing counted: "Count at least one product before posting."
- Scan Sugar loose with no quantity: "Type the kg of Sugar loose you counted, for example 0.750." A quantity of 1.5 for
  a pack: "Pieces and packs are counted in whole numbers."
- An unknown barcode: "No product has this barcode or short code."
- After **Cancel stock take**, scanning: "Stock take 1 was cancelled. Start a new one to count again."; stock unchanged.
- A cashier gets 403 on start, post, cancel and the list; Other Kirana gets 404 on Test Kirana's take.

## 14i. Wastage (GWST)

Role: Owner and Manager; Cashier for the negatives. Routes /retail/wastage and /retail/stock. Test Kirana after GPUR-01
(Salt 50 at cost 20, Butter 24 at 48, Detergent 10 at 110, Rice 5 at 380).

**GWST-01 Write off by barcode and see it by kind**
On **Wastage**: "Nothing was written off on these days." **Write off goods**, type DET1, **Find**: Detergent 1 kg. Type 2
and Reason "Leaking": Kind of loss turns to Damaged. **Save**: "Detergent 1 kg: 2 Pack written off (Damaged)."; stock 8.
On **Grocery stock**, **Damage** Butter 3, pick Kind of loss Expired, leave Reason empty, **Save**. Back on Wastage:
"Written off at cost: ₹364.00, entries: 2"; Damaged ₹220.00 (60%), Expired ₹144.00 (40%); each row shows the kind,
reason and who. Pick **Expired** and **Show**: ₹144.00, 1 entry. **Download CSV** opens in Excel with a Total row.

**GWST-02 Cost of the day**
Write off 1 Rice as Lost or stolen (value ₹380.00). Change Rice's cost price to 400 on Grocery products. Wastage still
shows ₹380.00. Rice's **Moves** show the damage of -1.

**GWST-03 Negatives**
- Kind of loss Other with no reason: "Say why, for example expired or broken pack." (the server says "Say what happened
  when the reason is Other."); nothing saved.
- **Write off goods** with no product found: "Find the product first."; an unknown code: "No product has this barcode or
  short code."; 1.5 Pack: "Pieces and packs are counted in whole numbers."
- To before From: "The end date is before the start date."; more than 92 days: "Pick at most 92 days."
- The API refuses an unknown kind: "Pick a reason: expired, damaged, lost, own use or other."
- A cashier has no Wastage menu and gets 403 on /api/retail/wastage and on a damage; the manager can do it all.

## 14j. Batch and expiry (GBAT)

Role: Owner and Manager; Cashier for the negatives. Routes /retail/purchases, /retail/purchase-orders and /retail/expiry.
Test Kirana after GPUR-01 (Salt 50 at cost 20, Butter 24 at 48, Detergent 10 at 110, Rice 5 at 380).

**GBAT-01 A bill brings a batch and the Expiry screen lists it**
**Enter supplier bill** from Shree Dairy: Butter 10 at 48, Batch number BT-1, Expiry date 4 days from today. **Save
bill**. **Open** the bill: Butter shows "Batch BT-1, expiry ...". On **Expiry**: Butter BT-1 "Expiring soon, 4 days
left", 10 Piece, ₹480.00, Shree Dairy; top line "Expiring within 30 days: 1 batches, ₹480.00 at cost". On a purchase
order, **Goods received** shows Batch number and Expiry date on each line too, and they come on the saved bill.

**GBAT-02 Batch for stock on the shelf and write off**
**Add batch for stock on shelf**, type DET1, **Find**: "Not in a batch: 10 Pack". Batch D-OLD, Expiry 3 days ago,
quantity 4, **Save batch**: the row says Expired, "Typed in the shop"; top line "Expired: 1 batches, ₹440.00 at cost".
**Write off**: Kind of loss is Expired, quantity 4. **Write off**: "Detergent 1 kg: 4 Pack written off (Expired).";
stock 6; Wastage shows ₹440.00 with the note "Batch D-OLD, expiry ...". Add another batch by mistake and **Remove** it.

**GBAT-03 Oldest expiry first**
Two bills for Salt: 10 with expiry in 10 days (S-OLD), 20 with expiry in 200 days (S-NEW). Count Salt to 25 on Grocery
stock. Tick **Show all batches with stock** on Expiry and search Salt: S-NEW 20 left, S-OLD 5 left.

**GBAT-04 Negatives**
- A batch number with no expiry: "Line 1: Type the expiry date of this batch."; an expiry before the bill date: "Line 1:
  The expiry date is before the bill date. Check the pack."; more than 10 years away is refused; nothing saved.
- Write off more than is left: "Only 4 Pack are left in this batch."
- A batch for more than the stock not in a batch: "Only 5 of Rice 5 kg are not in a batch yet. Enter new stock with its
  supplier bill."
- **Remove** on a batch from a supplier bill: there is no Remove button; the API says "This batch came on a supplier bill,
  so it stays. Write it off if it is not in the shop."
- A cashier has no Expiry menu and gets 403 on /api/retail/batches.

## 14k. Credit notes (GCN)

Role: Owner and Manager; Cashier for the negatives. Route /retail/returns.
Test Kirana with stock. Bill CN1: Salt 1 kg x 2 (₹25, 5% GST) and Butter 100 g x 1 (₹56, 12% GST), cash.

**GCN-01 A return is a credit note**
Take a return on bill CN1: Salt 1 and Butter 1, reason Damaged pack, Cash. The new row on the list shows a credit note
number like CN/26-27/1. Press it: "Credit note no. CN/26-27/1", "Against bill INV/26-27/...", the shop's GSTIN, both
products, total ₹81.00, GST taken back by rate with two rows (5% and 12%: taxable 50.00, CGST 3.00, SGST 3.00), "Reason:
Damaged pack". **Print credit note** prints only the credit note. **Back to returns**. A second return on the same bill
gets CN/26-27/2. A different outlet starts its own series at 1.

**GCN-02 Credit notes CSV**
Pick today under **Credit notes from** and **Up to** and press **Download credit notes (CSV)**. The file has the header
"Credit note,Date,Bill,Bill date,Customer,Refund,GST rate,Taxable,CGST,SGST,Total,Reason", one row for 5% and one for
12% for CN/26-27/1, and a Total row with 81.00 (plus any other returns of the day). Check the GST against the GST report:
returns come off there on the same day.

**GCN-03 Negatives**
- **Up to** before **Credit notes from**: "The end date is before the start date." and the download button is greyed
  out; more than 92 days: "Pick at most 92 days." (the API says the same).
- A cashier has no Returns menu and gets 403 "Only the owner or manager can take returns." on
  /api/retail/returns/{id}/credit-note and the CSV.
- A return number that is not at this outlet: 404 "No return has this number at this shop."
- A return taken before this version shows "None (older return)" and has no credit note button.

## 14f2. Import own products from Excel or CSV (GIMP)

Role: Owner, then Cashier. Route /retail/products.

**GIMP-01 Excel list**
Open **Import products from Excel or CSV**, download the sample, open it in Excel, add 3 products of your own (one with a
barcode and stock 10), save as **.xlsx** and choose the file. Expected: "... 5 new products", the columns used and the
first products; the product list has not changed yet. **Add 5 products**: toast "5 products added."; they are in the list
and on Grocery stock with their stock, and the barcode scans at the counter.

**GIMP-02 Same file again**
Expected "5 are already in your shop and stay as they are." and no Add button. Prices changed in the file change nothing.

**GIMP-03 Wrong files (neg)**
A row with MRP "ten", a row with selling price above the MRP, a file without headings, an old .xls file, a photo. Expected:
nothing is added; the message names the rows ("Row 3: The MRP must be a number.") or says what to do.

**GIMP-04 Cashier (neg)**
Expected: no Grocery products page and 403 on /api/retail/products/import.

---

## 15. Grocery smoke checklist (quick pre-release pass, about 30 minutes)

Tick each on the release candidate, desktop and phone:

- [ ] GTYP-03, GTYP-04 owner, manager and cashier of Test Kirana land on Grocery billing; GTYP-05 a restaurant still opens the POS
- [ ] GTYP-09, GTYP-10 pay later and advance orders are off for a new grocery shop
- [ ] GTYP-11 grocery store is on the full plan (Rs 500 a month or Rs 5,000 a year)
- [ ] GPRD-02 add a product; GPRD-04 two barcodes on one product; GPRD-19 a barcode used twice is refused
- [ ] GPRD-12 and GBIL-06 selling price above MRP is refused
- [ ] GCAT-12 scanning a maker barcode fills the product form from the shared list
- [ ] GCTR-02, GCTR-03 scan adds a line, scanning again adds to it
- [ ] GCTR-06 star quantity 2*code; GCTR-07 0.750 kg of a loose item
- [ ] GCTR-10 unknown barcode shows a clear message
- [ ] GCTR-17 cash with change; GCTR-19 split cash and UPI; no card option
- [ ] GCTR-23, GCTR-24 hold, serve the next customer, open the held bill and pay
- [ ] GBIL-01 bill E1 totals ₹196; GBIL-02 bill E2 totals ₹554 with Senior citizen
- [ ] GBIL-09 bill numbers never skip or repeat
- [ ] GPRT-04 "You saved" against MRP; GPRT-05 GST by HSN table on the print
- [ ] GDSC-09 cashier picks a discount; GDSC-11 cashier cannot type one
- [ ] GSTK-03 a paid bill takes stock out; GSTK-06 stock count; GSTK-10 damage with reason
- [ ] GSTK-13 low-stock badge at the reorder level
- [ ] GPUR-01 supplier bill brings stock in and sets the cost price; GPUR-15 same bill twice is refused
- [ ] GPO-01 an order from low stock opens in WhatsApp; GPO-02 two deliveries bring stock in and close the order
- [ ] GTK-01 a handheld scanner counts without touching the screen and posting sets the stock; GTK-02 cashier counts blind
- [ ] GWST-01 write off by barcode, the kind follows the reason, totals by kind match; GWST-02 value stays at the day's cost
- [ ] GBAT-01 a bill line's batch shows on Expiry with its value; GBAT-02 an expired batch is written off; GBAT-03 oldest first
- [ ] GRET-04 part return brings stock back; GRET-06 nothing comes back twice; GRET-12 UPI refund up to the UPI paid
- [ ] GCN-01 a return gets credit note CN/26-27/1, opens with GST by rate and prints; GCN-02 the credit notes CSV has a total
- [ ] GKHT-08 rest of a bill on khata; GKHT-09 credit limit refusal; GKHT-13 khata payment in cash
- [ ] GRPT-03 to GRPT-06 the day's sales, money in, GST by HSN and the CSV match the bills
- [ ] GLBL-02, GLBL-09 a printed shelf label scans at the counter
- [ ] GOFR-12 Buy 2 get 1 free; GOFR-14 offer comes off before the bill discount (₹177)
- [ ] GSHF-01 open a shift, bill, close with a matching count; GSHF-03 a short drawer needs a note
- [ ] GVOD-01 rule on: a wrong PIN keeps the item, 1234 takes it off and the report shows who allowed it
- [ ] GDSP-01 customer screen follows the bill, shows the UPI QR and says thank you; GDSP-03 e-bill WhatsApp link
- [ ] GSCL-01 a scale label for PLU 101 puts 0.75 kg of Sugar loose on the bill
- [ ] GPRC-01 a 10% Staples rule sells Rice at ₹405 and leaves Salt at ₹25
- [ ] GSTR-01 Dal and pulses adds 16 products switched off; GSTR-02 the price sheet puts Toor dal on sale at ₹150
- [ ] GBIL-24, GPRD-21 Other Kirana sees none of Test Kirana's products or bills
- [ ] GCTR-31 counter works on a phone

---

## Appendix A: gaps and contradictions found in the task files (15 Dec 2026)

These came up while writing the tests. Decide each one, then fix the task file or this plan. Tests that depend on one say "(see spec gaps)" or "(gap check)".

### Money and maths

- RTL03 and RTL04b: the counter keeps the prices, discount percent and offers it loaded, but the server charges today's figures. After a price, discount or offer change (or when a held bill is opened later), the screen's **Take ₹X** and **Give back** can be wrong, and the server answers "₹X more is needed to pay this bill." (GBIL-14, GBIL-17, GCTR-30, GOFR-18). Fixed by GAP01b.
- RTL04b user guide says a held bill opens "at today's prices", but the screen shows the old held prices. Fixed by GAP01b.
- RTL03: a held bill does not keep its discount. The held list shows the discounted total, but on opening it is back to **No discount** (GBIL-16, GDSC-13). Fixed by GAP01a.
- RTL03: rounding up can make the bill more than MRP (0.375 kg sugar is ₹16.50, the bill is ₹17), and rounding down is counted in "You saved". Fixed by GAP03a and GAP03b (rounding up never passes the MRP total, so ₹16.50 is ₹16; rounding down still counts in "You saved", which is now true).
- RTL08a: a refund is the line's share after the discount. The bill's round-off is never given back. Not stated whether that is intended.
- RTL08c: the amount shown before saving a return can differ by 1 paisa from what is given back on the last of a line (GRET-10: ₹12.23 shown, ₹12.24 given).
- RTL09a: the GST CSV total leaves out the bill round-off, so it differs from Net sales (by ₹0.30 for the GOFR-14 bill).
- RTL07a and RTL07b: stock is valued at the latest cost price for all units, not an average, so one new supplier bill revalues all old stock. A product with no cost price shows ₹0.00 with no warning.
- RTL01: prices round half to even (28.125 becomes 28.12) while bills round half up. Fixed by GAP03a (half up).

### Bills, numbers and printing

- RTL03: bill numbers run 1, 2, 3 for the whole business. They don't restart each financial year and there is no series per outlet. Fixed by GAP02a and GAP02b (per outlet, from 1 each April, printed as INV/26-27/5).
- RTL03: held-bill names are "Held bill" plus the count of held bills, so two held bills can get the same name after a delete. The counter can't name a held bill, though the server accepts a name. The RTL04b unit test expects "Bill 1". Fixed by GAP01a.
- RTL04a: the bill always says "Tax invoice", even with no GSTIN or for a Composition business. No place of supply, no total-tax line, no totals row on the HSN table.
- RTL03: prices always include GST. No setting for prices without GST, no IGST, no check of the GST type.
- RTL04a: the bill is fixed at 72 mm; there is no 58 or 80 mm choice.
- RTL04a and RTL04b: a bill can be reprinted only until **Next customer** is pressed. There is no reprint screen.
- RTL08a and RTL08c: a return prints nothing (no credit note) and shows no GST.

### Screens and messages

- RTL01 and RTL02: the server sends 50 products per page, but the screen has no paging (GPRD-26). RTL07a and RTL07b: moves and supplier bills show only the latest 100, with no paging.
- RTL05b: the platform owner's review list for the shared catalog has no screen, so GCAT approve and reject tests use the API.
- RTL05b: the review list returned only the oldest 100 suggestions, so new ones were never listed once 100 were waiting. Fixed by FIX02 (newest 100 first).
- RTL04b and later screens: a shop without grocery billing saw "This feature is not in your plan..." on /retail pages instead of "Grocery billing is not switched on for this shop." Fixed by FIX01.
- RTL07a and RTL07c: the stock moves list showed the user id in **By**. Fixed by FIX03 (name, or email when there is no name).
- RTL05b: shop-code barcodes starting 20 to 29 pass the EAN-13 check and get sent to the shared catalog. A rejection only applies to one shop; another can suggest the same barcode again.
- RTL01: an MRP above ₹10,00,000 shows "Enter the MRP (more than 0).", which is misleading. RTL01 and RTL05b word the same rules differently. Fixed by GAP03a ("The MRP can be at most ₹10,00,000.").
- RTL01: `all=true` isn't limited by role, so a cashier can list switched-off products through the API. Fixed by GAP03a (owner and manager only).
- RTL04b: a scan of the same item again only checks the quantity added, so a line can pass 9999 on screen and only the server refuses it. Fixed by GAP03b.
- RTL04b: removing a line, clearing the bill and deleting a held bill happen with no confirmation. No shortcut keys for Pay, Hold or Held bills.
- RTL04b: deleting a held bill shows a general error, not the server's message. The message "{name} is sold in whole pieces." also shows for packs. Fixed by GAP03b (server message; "whole packs" for packs).
- RTL07b: the duplicate supplier-bill check covers the whole business, but the list is per outlet, so "Open it from the purchase list" can point to a bill not in that outlet's list. The bill number match is case-sensitive ("st/1001" and "ST/1001" both save). Fixed by GAP03a (any case and spaces; at another outlet the message says so).
- RTL07b and RTL07d: the screen refuses tomorrow's date by the device clock; the server allows one day ahead in UTC. Some messages differ in capitals between screen and server.
- RTL07a: damage can be more than the stock, so stock goes below 0 with no warning. A count equal to the stock saves no move. A switched-off product drops out of the stock list even with stock left. Fixed by GAP03b for the warning; a count equal to the stock and switched-off products with stock are unchanged.
- RTL08a and RTL08b: the message "Choose how the money goes back: cash or UPI." doesn't mention khata. Fixed by GAP03a.
- RTL08c: a cashier on a return gets a plain 403, but the unit test expects "Only the owner or manager can take returns." Fixed by GAP03a.
- RTL08e: if the khata customer list fails to load, khata quietly disappears from the pay dialog for that bill. Fixed by GAP03b (the pay window says so).
- RTL11b: three offer messages on the screen differ from the server's.
- RTL10: a label row keeps the price it had when added; after a price change it must be removed and added again. The user guide puts Shelf labels under Menu & stock, but the router puts it next to Returns.
- RTL11a: offers belong to the whole business, but the Postgres test inserts an outlet id.
- RTL09b, RTL10, RTL11b, RTL07c, RTL07d, RTL05a: what a cashier sees on a direct link to an owner-only screen isn't defined.
- RTL06: the add-business form and the subscription page have no labels in the task files. The manager's landing page after sign-in is assumed (only owner and cashier are unit tested).

---

## Appendix A2: decided (15 Dec 2026)

- Khata and change (GKHT-21): no change when part of a bill is on khata. Cash can't be more than the part not on khata; more is refused on the screen and by the server. Fixed by FIX04.
- Return from an offer line (GOFR-19): the line total (what was paid for the line) divided by the pieces, rounded to paise; the last piece gives back the rest. The queued RTL08a code already works this way.

---

## Appendix B: sources checked

- Queue task files in `pos-queue/`: v2.5-6RTL01 to v2.5-6RTL11c and v2.5-6RTL06 (code, unit tests, e2e tests, `en.json` labels, routes and user guide pages inside each file).
- `pos-queue/launch-and-grocery-status-lines.md` for the order of the tasks.
- `docs/manual-test-plan.md` for the layout of this file.
