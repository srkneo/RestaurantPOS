# 3. Taking orders and billing (cashier and waiter)

Open **POS**. The left side shows the menu (categories, search, dishes); the right side is the current order. **Favourites come first**: dishes starred on the Menu page appear first under **All** and search, and a **★ Favourites** category chip appears when at least one favourite exists.

**Short codes**: when dishes have a short code (set on the Menu page), a **Short code** box appears next to the search. Type the code and press **Enter**: the dish is added at once, exactly as a tap on its tile, and the box is ready for the next code. **3*12** adds 3 of the dish with code 12 (1 to 99). A dish with sizes or extras, or sold by weight, opens the same window a tap opens. An unknown code shows *No dish with code ...* and adds nothing. Codes work in small or capital letters, the search box also finds a dish by its exact code (shown first), every tile shows its code in the corner, and it works offline too.

Tables are a feature of the business type (a restaurant has them; a takeaway counter, bakery or dairy may not). Without it the POS opens without a table grid and takes takeaway and counter orders as usual, Move table is refused with **"Tables is not in your plan. Ask your provider to switch it on."**, and Admin → Tables shows that message with no Add table or QR codes button. Your tables and old orders are kept and come back when the provider switches the feature on again.

![The POS screen with a takeaway order](img/pos.jpg)

## Work without a mouse (keyboard shortcuts)

On a PC or laptop the POS works fully from the keyboard. Letters, **+**, **-** and **Delete** do nothing while the cursor is in a box (search, short code, customer name, note), so typing is never taken as a key. Every key does exactly what its button does: a waiter gets no bill keys, and a feature that is off has no key.

| Key | Does |
|---|---|
| **F2** or **/** | go to the Short code box (type the code, **Enter**; **3*code** adds 3) |
| **F3** or **Ctrl+F** | go to the menu search |
| **Down arrow** (in search or short code) | move into the dish tiles: arrow keys move, **Enter** adds the dish, **Esc** (or Up from the top row) goes back |
| **Alt+1** ... **Alt+9** | category 1 to 9 (**Alt+0** = All) |
| **F4** | switch Dine-in / Takeaway |
| **F6** | choose table: type the table number and press **Enter** (an unknown number shows *No table ...*) |
| **Ctrl+Up** / **Ctrl+Down** | pick a line of the order (it gets a green outline) |
| **+** / **-** | one more / one less of the picked line |
| **Delete** | remove the picked line |
| **N** | note on the picked line |
| **F8** or **Ctrl+Enter** | Place order (KOT) |
| **F9** or **Ctrl+Shift+Enter** | Place order and print the bill (not for waiters) |
| **Shift+F9** | Bill only: place the order and print just the bill, no KOT (not for waiters) |
| **F10** or **Ctrl+B** | bill / pay window of the table's open order or of the order just placed (not for waiters) |
| **F1** or **?** | the list of these keys |

On a laptop the F-keys may need the **Fn** key; the Ctrl keys do the same. Buttons and boxes show their key in small text (for example *Place order F8*). Turn this on or off for each device with **Show shortcut hints on this device** in the F1 window: it is on by default on a PC with a mouse and off on phones and tablets. The keys work in the Chrome browser, the shop PC edition and the Android app with a keyboard.

Every key for every screen (windows, bill window, Orders page, Alt+P / O / K / R) and a printable cheat sheet: [Keyboard shortcuts](keyboard-shortcuts.md).

## Choosing the menu

If your business has two or more menus (for example Lunch and Bar), pick one with the **Menu** buttons above the categories. Only that menu's dishes show. This till remembers your choice.

## Taking a dine-in order

1. Order type: **Dine-in**.
2. Tap the **Table** button. The table grid opens:
    - **Free** – nobody there.
    - **Token 12 · 20 min** – occupied, order open for 20 minutes.
    - **Bill printed** – bill printed, not paid yet.
    - **Paid · 15 min** with a **Customer left** button – paid, guests still sitting.
    - **Reserved 20:30 · Patel** – booked in the next two hours.
3. Tap a table. Tap dishes to add them; use + / − for quantity. A line can have a note such as "Jain" or "less spicy". Dishes with sizes/extras open a small chooser.
   Dishes with add-on groups (e.g. Crust, Toppings) show each group with its rule (**Choose 1**, **Up to 3**): **Add** stays off until every Choose group is filled, a full group takes no more ticks, and the choice prices follow the chosen size. The kitchen ticket and the bill show the choices, e.g. "Crust: Thin, Toppings: Olives & Corn". The guests' QR menu works the same way.
4. **Guests** (only when the owner turned it on in Settings): tap **1** to **8**, or type the number (up to 99). When the owner made it needed, **Place order** says "Enter the number of guests." until you choose. More items for the same table later do not ask again. The bill prints **Guests 4**.
5. Tap **Place order**. You get a **token number**; the kitchen screen shows it at once. Tap **Print KOT** for a kitchen slip.

**One tap for KOT and bill:** next to **Place order** there is a second button, **KOT & bill** (it says **KOT & print bill** when this device has a direct printer set up). It places the order exactly like **Place order** (the KOT goes to the kitchen and prints by itself when auto-print KOT is on), then makes the bill with no discount and prints it at once: on the direct printer, otherwise the print window opens. In the print window (for example a USB printer on Windows) the KOT and the bill come out in one print: the KOT first, then the bill on its own page; for a running table the KOT shows only the new items. The bill stays unpaid; take the payment later with **Bill & pay** as usual. For a table that already has a running order, the new items join it and the updated bill is printed. Without a connection the order is saved on the till as usual and a message asks you to make the bill from **Orders** when you are back online. Waiters do not see this button.

**Bill only, no KOT:** when nothing needs a kitchen slip, tap **Bill only (no KOT)** (it says **Print bill only (no KOT)** when this device has a direct printer) or press **Shift+F9**. It places the order and prints only the bill: no KOT prints, even when auto-print KOT is on, but the kitchen screen still shows the order and **Print KOT** still works later. The bill stays unpaid like **KOT & bill**. Waiters do not see this button.

**Paid exactly in one tap:** in the bill window **Paid in cash** and **Paid by UPI** (or **Shift+C** / **Shift+U**) record the whole amount due at once, with nothing to give back. Use **Record payment** for a part payment or when the guest hands over more cash.

**58 mm paper:** the bill keeps a small gap before the Qty, Rate and Amount columns and 2 mm of room at both edges, so the numbers never run together and no number (bill no, date, amounts, taxes, total) is cut off at the edge. If the right edge is still cut, set the paper size in the print window to 58 mm and the margins to None.

![The table grid: free, with a token, bill printed, paid and reserved](img/table-grid.jpg)

## Table view: all tables at a glance

**Table view** in the top menu (only when your business has Tables) shows every table, grouped by floor or section (set under **Menu & stock ▾ → Tables**, page 2). Tables with no section are under **Other tables**.

- Colours: **Free** (light green with a green edge), **Running** (amber, order open), **Bill printed** (red) and **Paid** (blue). A running table shows how many minutes it has been open and its amount so far (before tax; once the bill is printed, the bill total).
- Tap a table to open the POS with that table chosen, then add dishes as usual. On a running table the new items join its order.
- The small icons under a table: **eye** sees the order, **print** opens the bill window (press **Make bill**, then **Print bill**), **cash register** takes the payment once the bill is printed, and on a paid table **Customer left** frees it. Waiters get only the eye.
- **Settle** (tick icon, once the bill is printed) opens a small window: the amount due, **Cash** or **UPI**, **Cash received** with the change to give back, a tip when your business has tips, and **Pay later (due)** when the owner turned it on. **Settle** stays off while the cash received is less than the amount due. When the guest pays the bill exactly, tap **Paid in cash** or **Paid by UPI** (with the amount) instead: no typing. Type only the extra money in **Tip**, never the bill amount: a tip of more than half the bill asks you to confirm. The table turns **Paid**.
- Delivery: on the **Orders** page a delivery order has **Settle** next to **Bill**. Use it when the rider is back with the money. If the bill is not printed yet, the window says so.
- **Refresh** loads the tables again (they also change by themselves when an order changes). **Pick up** opens the POS for a takeaway order. The owner and manager also get **Add table**.

## More items for the same table (running tab)

Choose the same table: the screen says "Table 5 has token 12 open. New items are added to it." Add dishes and place – they go to the kitchen as the next round on the **same token**.

For any open order (Takeaway, Delivery, or Dine-In) — or an unpaid bill with no payment received yet — you can also tap **Add items** in the Bill window, search dishes, tap to add, and save right on the spot without closing the bill.

If the bill was already printed but not paid, the new items still join the **same token and the same bill**; the bill total is worked out again. **Print the bill again** before taking payment. Once any money is received the bill is fixed and more items need a new order. Guests ordering from the table QR are asked to call staff in this case.

## Takeaway

Order type **Takeaway**, enter the customer name (and phone if your settings ask), add dishes, place. Tell the customer the token number; it appears on the token screen when ready.

**Regular guest: history and reorder (cashier, manager, owner; needs Loyalty).** Type the mobile number of a loyalty guest on a takeaway or delivery order: their name shows under it, with a star for a favourite guest and their customer group. Tap **History** to see their visits, average bill, guest-since date, most ordered dishes and their orders of the last 30 days. Tap **Reorder** on an order: its dishes go into the cart at **today's prices**. Dishes that are sold out or no longer on the menu are left out and the POS says how many. Change the cart as usual before **Place order**.

**Takeaway / token counter (pay first):** For takeaway counters, juice bars, food trucks and cloud kitchens, **Open the bill right after Place order (pay first)** is switched on by default in **Admin ▾ → Settings**. Tapping **Place order** opens the bill window straight away so the customer pays first and gets a bill with a big **TOKEN** number (when **Tokens** is enabled). Because the kitchen screen stays on, paying the bill leaves the order open for the kitchen until they mark it Ready and Done.

## Delivery

The owner turns on **Delivery orders** in **Admin ▾ → Settings** (off until then). On the POS choose **Delivery** (or press **F4** until it is chosen), type the customer's **Mobile (10 digits)**, name and **Delivery address**, add dishes and place. When the mobile has ordered delivery before, its last address fills in by itself; change it if the customer moved. The KOT and the bill show the address, and the bill shows the mobile. Delivery orders have no table, so Move, Merge and Split are not offered; on the Orders page mark them **Sent out** when they leave.

## Advance order (for a later date and time)

When the owner has turned on **Advance orders** (Billing settings), the POS shows **Advance order** next to Clear for takeaway and delivery.

1. Add the items, type the customer's name and 10-digit mobile (and the address for delivery).
2. Tap **Advance order**, choose the date and time (at least 30 minutes ahead, up to 60 days), type the advance if the customer pays now and choose **Cash** or **UPI**.
3. Tap **Book advance order**. Nothing goes to the kitchen yet; the order goes there by itself a little before the time.

Open items can't be booked ahead. To change a booked order, cancel it on the Orders page and book again. When the bill is made, the advance is already on it as a payment.

## Hold an order

A customer is still choosing and the next one is waiting? Press **Hold** (or **F7**). The order is put aside on this till and the POS is cleared. **Held (N)** lists the held orders with the time, type, table or name, item count and amount; **Resume** puts one back (an order already on the POS is held first), **Remove** deletes it. Up to 20 orders can be held on one till; they stay on that device only (they are not sent anywhere), and they work without internet. On resume the prices come from today's menu; a dish that is gone or not available is left out and named in a message. Orders already sent to the kitchen, and new rounds on a running table, cannot be held.

## Open item (something not on the menu)

A customer asks for something that is not on the menu, like a birthday cake decoration? Press **Open item**, type its name, price and quantity, and press **Add**. It goes to the kitchen and prints on the bill with the name you typed. A cashier types a manager PIN the first time in each order; the owner and a manager do not. Waiters do not see the button. The owner sets the highest price of one open item in Settings (₹2000 at first).

## Packing and delivery charges

If the owner has set them, a takeaway bill gets the packing charge and a delivery bill gets the packing and delivery charges. Before you press **Make bill** you can type a different amount for this one bill, or 0 to remove it; leave the box empty for the usual amount. A discount never reduces these charges. Dine-in bills never have them.

## Bakery, sweet shop or dairy counter

When the shop has the **Bakery**, **Dairy**, **Sweet and farsan shop**, **Ice-cream parlour**, **Tea and coffee stall**, **Pan shop** or **Fruit and vegetable shop** outlet type (Simple counter):

1. Tap the items. Choose Dine-in or Takeaway (only the bakery also offers dine-in). No table and no customer name are asked.
2. Tap **Place order**. The bill opens straight away: take payment and print. When the shop has no **Kitchen screen** or **Tokens**, paying in full marks the order **Completed** at once and takes its stock.
3. The POS is ready for the next customer.

**Items sold by weight or volume** (paneer, sweets, chaas): tapping the item asks **How much?** Tap one of the quick buttons set by the owner (by default **250 g / 500 g / 1 kg** or **250 ml / 500 ml / 1 L**), or type the amount and tap **Add**. The bill line shows the amount, e.g. "Chaas (500 ml)", and its price. The question opens as a window over the POS, also on a phone; **Cancel** or **Esc** closes it without adding anything.

## Making the bill

1. From the POS or the Orders page open the order and tap **Bill**.
2. Discount (optional): amount or %. Above the cashier limit a manager enters their **PIN**.
3. Tap **Make bill** – you get a numbered GST bill. **Print bill** it (on Android with **Open ESC/POS Print Service** chosen under **Orders ▾ → Printer**, it prints directly to your Bluetooth thermal printer without opening the print window).

## Pay later (due) for a regular guest

When the owner has turned on **Pay later (due)** (Billing settings), the bill window shows **Pay later (due)** under an unpaid bill.

1. Type the guest's mobile number and tap **Find**. Pick the guest, or add a new guest: name, and tick that the guest agrees to be saved in the guest list.
2. Tap **Put on due**. The window says **On due** with the amount, and the bill stays unpaid. Tap **Customer left (free the table)** or **Order handed over**, or **Close**. Tap **The guest pays now** only when the guest pays after all.
3. If the guest would owe more than the owner's limit, the screen says so and asks for a **Manager PIN** (managers and the owner need none).

The guest pays later on the **Dues** page (Orders ▾ → Dues).

## Coupon code or customer group discount

If the owner has turned on **Offers**, the bill window has a **Coupon code** box. Type the guest's code and press **Apply**: the window shows the discount, or the reason the code cannot be used (for example it ended or has no uses left). Press **×** on the coupon to remove it.

If the order has the mobile number of a loyalty guest who is in a customer group, the group discount (for example Staff group: 15% off) is already on. Press **×** to remove it for this bill.

A bill has one discount, so while a coupon or group discount is on, your own discount is hidden. The printed bill shows **Discount (coupon SAVE10)** or **Discount (Staff 15%)**. A coupon's use is counted when the bill is paid and given back if the bill is voided.

## Discount on one category (for example 10% off drinks)

In the bill window choose **Percent off** or **Rupees off** and type the discount. Under **Discount on** pick a category of the dishes on this order instead of **Whole bill**, and write a reason (3 to 100 characters, for example Happy hour). Only that category's dishes get the discount, before GST. The printed bill shows **Discount (Drinks 10%)**. Your cashier discount limit counts on that category's value, so a manager PIN may be needed.

## Buy 1 Get 1

When the order has a dish the owner marked **Buy 1 Get 1**, the POS cart shows the free piece and lower total right away, and direct **KOT & bill** / **Bill only** apply the offer automatically. In the bill window, **Buy 1 Get 1 (N free)** starts selected (green) before **Make bill**. Press it once before **Make bill** only if you want to leave the offer out for that bill. The bill, the print and the WhatsApp bill show "Buy 1 Get 1: -₹X". Half of each marked dish of the same size, rounded down, is free; extras stay charged. A discount you give as well comes off what is left. The offer is the owner's, so it needs no manager PIN. More items added to the same unpaid bill apply the offer too.

## Complimentary (free) dishes

To give a dish free, open the bill window (**Bill & pay**) and press **Complimentary**. Tick the dishes, or **Whole order**, type a reason (for example "Birthday guest") and press **Make complimentary**. A cashier also types a manager PIN. Free dishes print at 0 with "(Free)", with no tax, and the bill shows "Complimentary: ₹X (reason)". A whole free order gives a bill of 0 that is already paid, with no packing or delivery charge (COMP2); when only some dishes are free, the charge stays. The printed bill shows the free value as a note above the Sub total ("Given free (reason): X"), not as an amount. You can do this before the bill is made, or on an unpaid bill before any payment; after a payment it is refused. Mark dishes free last: changing the order's dishes afterwards takes the free mark off, so mark them again. The kitchen, stock and item counts still count free dishes, and the day report shows the complimentary value apart from sales.

## Service charge

AllInOne POS never adds a service charge to a bill, and no setting can switch one on. The bill total is the items, minus any discount, plus GST and the small round-off - nothing else. Indian rules (CCPA guidelines of 4 July 2022, upheld by the Delhi High Court on 28 March 2025) say a restaurant must not add a service charge by default or under another name. A guest who wants to give more can leave a tip, which is kept apart from the bill (only when your plan has Tips).

## Taking payment

1. Choose **Cash** or **UPI**.
2. **Cash**: leave **Cash received** empty for the exact amount (Give back ₹0.00) and tap **Record payment** at once, or tap **Exact** or one of the next note buttons underneath (**₹110**, **₹200**, …), or type what the guest handed over to see the change to give back. If cash received is below the amount, **Record payment** stays disabled.
3. **UPI**: the guest scans the QR, which already has the exact amount. Optionally type the UPI reference.
4. A bill can be paid in parts (e.g. part cash, part UPI). It becomes **Paid** when the parts reach the total.
6. A **tip** can be recorded separately (it is not part of the bill or GST). The tip part shows only when your business has the **Tips** feature (set by your provider); without it the till does not show it and the server refuses tips.
7. **Send on WhatsApp**: if the order already has the guest's mobile number, tapping **Send on WhatsApp** opens their WhatsApp chat directly with the bill summary and a link (`View bill: ...`) that opens the full printed bill with no sign-in needed; otherwise a small window asks for their 10-digit mobile number and saves it on that bill.
8. To close the bill window, tap the **X** in its top-right corner (it stays at the top while you scroll), **Close** at the bottom, or press **Esc**. Closing never changes the bill. Every other pop-up has the same **X**.

9. **Customer GST details**: for a business customer, tap **Customer GST details** on an unpaid bill, type their GSTIN, name and address, and tap **Save GST details**. The printed bill and the WhatsApp bill then show **Billed to** with the name, address, customer GSTIN and SAC 996331. A GST bill of ₹50,000 or more opens this form by itself: the name and address are needed before you can take payment (GST rule). A bill with No GST takes a name and address but no GSTIN. A paid bill cannot be changed; make a credit note instead.
10. **GST on the bill**: with Regular GST the printed bill is a **TAX INVOICE** with your name, address, GSTIN and FSSAI number, bill number, date, items, discount, taxable value, CGST and SGST for each rate, round off and *Computer-generated bill. No signature needed.* at the bottom. With Composition it is a **BILL OF SUPPLY** with the composition line and no tax. The WhatsApp message carries the same: *Tax invoice* or *Bill of supply*, your GSTIN and FSSAI, the date, the items, taxable value, CGST and SGST per rate and round off. A No GST bill has none of these lines.
11. **What the printed bill shows**: under the date the bill prints **Cashier** (who made the bill) and, for a dine-in table, **Waiter** (who took the order); the names are saved with the bill, so a reprint shows the same names. Sizes and add-ons print under the dish in small text (for example *+ Extra cheese* or *Crust: Thin*) and the dish line keeps its total; a long dish name wraps under itself while Qty, Rate and Amount stay on its first line. **Total qty** above the Sub total counts the pieces (a dish sold by weight counts as one). Each payment prints on its own line, for example **Paid by UPI ₹120.00** and **Paid by Cash ₹100.00** for a split bill; an unpaid bill shows **Due** instead. When you gave a discount the bill says **You saved ₹50.00** under the total. The browser print, a direct printer and the WhatsApp bill link all print the same bill. When the guest is a loyalty guest (their mobile number is on the order and loyalty is on), the paid bill also prints **Points earned: 5, balance: 25**: the points this bill earned and the guest's points right after it; a reprint shows the same numbers. A bill without a loyalty guest prints no points line. When the owner turned them on (Admin ▾ → Store and Admin ▾ → Billing), the bill also prints the shop **logo** at the top, the owner's **bill header** lines under the address (for example opening hours or Instagram) and a QR with **Scan to get this bill on your phone**: the customer scans it and opens this bill on the phone. A bill keeps the header it was made with, so a reprint matches.

![The bill window with the UPI QR for the exact amount](img/bill-window.jpg)

**Paid by UPI but saved as Cash (or the other way round)?** Open the bill → next to the payment press **Change to UPI** (or
**Change to Cash**) → a cashier types the manager PIN. Only on the same business day. The amount stays the same, the drawer follows by
itself, and the activity log keeps what it was before.

## Split the bill between guests

In the bill window tap **Split bill**. Choose **Equally** and type the number of people (2 to 20), or **By percent** and type percents like 60,40 (they must add up to 100). Tap **Show shares**: each share is in whole rupees and together they make the amount due (if something is already paid, only what is left is split). Tap **Paid in cash** or **Paid by UPI** on each share as the guest pays. The print button gives the guest a small slip for their share; it is not a tax invoice, the bill stays one invoice. When every share is paid the bill is Paid.

## Guest a few rupees short? (waive small change)

Example: bill ₹398, guest has ₹395 and you have no coins. Record **Cash ₹395**. A button **Waive ₹3.00 small change** appears; tap it and the bill is Paid. The printed bill and GST do not change; the ₹3 shows as "Small change waived" in reports. The owner sets the limit (default ₹5) in Admin ▾ → Billing.

## Void or reprint

- **Void**: a wrong bill. Give a reason; a cashier needs a manager PIN. Void bills keep their number and show as void – nothing is ever deleted.
- **Reprint**: the second print says DUPLICATE. Depending on settings it needs a PIN.

## After the food: Food delivered / Handed over

- Dine-in: when the food reaches the table tap **Food delivered**. The table stays busy until the bill is paid.
- Takeaway: tap **Handed over** when the customer collects. The cashier, the manager and the owner can tap both.
- Counter shops without **Kitchen screen** or **Tokens** (dairy, bakery, sweet shop, pan shop, tea stall, ice-cream parlour, fruit and vegetable shop): no **Handed over** or **KOT** button is shown; full payment completes the order automatically.

## Guests leave: Customer left

After payment the table shows **Paid**, also when the kitchen has not marked the food served yet. Guests often stay and chat or order again. When they leave, open the table grid and tap **Customer left** – the table is free again and its paid order is closed.

You can also do it from the bill window, without printing the bill: once the bill is **Paid in full**, tap **Customer left (free the table)** for a dine-in table, or **Order handed over** for a takeaway, delivery or counter order. The order is closed (it leaves the kitchen and token screens) and a table is free again. Waiters and the kitchen do not get these buttons.

## Other actions (Orders page or order menu)

- **Edit or cancel** an order before the kitchen starts cooking (cancel needs a reason).
- **Move table**: guests changed tables.
- **Move items**: some guests moved, or a dish went to the wrong table. Choose a running table on the POS and tap **Move items**, or tap the arrows icon under the table in **Table view**. Pick one KOT round, or **Some items** with how many of each, then the table. A running table gets them as its next round; a free table gets a new token. The kitchen screen changes by itself and nothing is printed again. Tables whose bill is printed or paid are not offered. If everything moves, the old token closes with "Moved to table …".
- **Merge**: two tables become one bill. **Split**: some items move to a new token billed separately.

**An old bill, of any day:** Orders page → **Find an old bill** → type the bill number (like 5) or the guest's mobile number (the last 4
digits are enough) → **Find** → **Open**. The search box of the Orders page itself looks only at the chosen day.

## Waiters

On a phone the top of the page is one line: tap **Menu** to see the pages, the language and **Sign out**.

Waiters sign in on their phone, open **POS**, pick the table and place orders exactly as above. They cannot make bills or take payment, so they see only **Place order** (no **KOT & bill** and no **Bill only**).
