# 14. Grocery billing (kirana and supermarket)

Grocery billing is for a shop that sells packed and loose goods with barcodes, like a kirana store or a D-Mart style
supermarket. It is switched on per business (the **Grocery billing** feature) and keeps its own products, separate from
a restaurant menu.

## Set up a grocery store

When your provider adds your business, they can choose the outlet type **Grocery store or supermarket**. That type
switches on grocery billing and leaves the restaurant parts (tables, kitchen screen, tokens) off. After you sign in,
the app opens the grocery counter. Pay later and advance orders stay off until you switch them on.

The grocery type is on the full plan: Rs 500 a month or Rs 5,000 a year (a launch offer, when you have one, is shown on
your subscription page).

## Products

Open **Menu & stock > Grocery products** (owner or manager).

![Grocery products](img/grocery-products.jpg)

- **Add product**: type the product name, and the name in Gujarati or Hindi if you like (the counter can search by it).
- **Barcodes**: click the box and scan each barcode on the pack. One product can have several barcodes, for example the
  maker's barcode and your own sticker code. A barcode can be on one product only.
- **Short code**: a few letters for loose items without a barcode, for example `SUG1` for loose sugar. The cashier types it.
- **MRP** and **Selling price**: the selling price can never be more than the MRP. The bill shows the customer how much
  they save.
- **GST rate** and **HSN code**: the GST rate is included in the price, as on every pack.
- **Cost price**: what you paid. Only owners and managers see it.
- **Sold by**: piece, pack, kg or litre (kg and litre are for loose goods weighed at the counter).
- **On sale**: untick it to stop selling a product without losing it.

Search by name, Gujarati name, short code or barcode: scan a pack into the search box to find it at once.

A store that only sells groceries sees only grocery pages: no menu, food orders, kitchen or table settings. A bakery or cafe
that also has grocery billing keeps both.

In a store that sells groceries only, the menu group **Menu & stock** is called **Products & stock**, and the menu, the
settings and the set-up show nothing of the restaurant part (menu, orders, tables, kitchen).

## Billing at the counter

Open **Grocery billing** at the top (cashier, manager or owner). The cursor waits in the scan box.

![The grocery counter: scan, and the bill fills by itself](img/grocery-counter.jpg)

- **Scan** a pack: it goes on the bill. Scan the same pack again and its quantity goes up by one.
- **Type** a short code or a barcode and press Enter.
- **Type a name** (English, Gujarati or Hindi), for example `amul`: every matching product opens in a list under the box,
  with its price and MRP. **Up** and **Down** mark one, **Enter** puts it on the bill, **Esc** closes the list; or click it.
  `2*amul` adds two of the one you pick.
- **Quantity**: type `3*code` for 3 packs, or `0.750*SUG` for 750 grams of loose sugar. You can also change the quantity
  on the line. Packs and pieces take whole numbers only; kg and litre take up to 3 decimals. A line can have at most
  9999; a scan that would take it higher is refused and the line stays as it was.
- The right side shows the MRP total, the amount to pay (rounded to the rupee) and how much the customer saves on MRP.
  Half a rupee rounds up, except when that would make the bill more than the MRP total: then it rounds down.
- **Shop discount**: pick one of the discounts the owner has set up. Cashiers cannot type their own discount.

### Barcode scanner

A USB or Bluetooth scanner needs no setup in the app: it types the number and presses Enter by itself. Put the cable or the
small USB receiver in the computer, or pair the Bluetooth scanner like any other Bluetooth device ("Keyboard" mode).

**Expenses & printer ▾ → Barcode scanner** (route /retail/scanner; under **Orders ▾** in a shop with tables too) tests it: click in
the box and scan any pack. The page says **Your scanner works** and names the product, or says what to change: no Enter at the end,
Tab instead of Enter, a keyboard in another language, extra signs in front, or a number that was not read completely.

### Scanning with the phone's camera

A shop without a scanner uses the camera of a phone or tablet. Tap the **camera button** next to the scan box and hold the barcode on
the yellow line: a beep, and the item is on the bill. The window stays open for the next pack; to add the same pack once more,
move it out of the picture and back. **Light** switches on the phone's lamp, when it has one. **Done** goes back to the bill.

The same button is in **Stock take**, and in **Add product** and **Edit product**, where it reads one barcode and closes. The browser asks once
whether the POS may use the camera: allow it. The Android app asks the same (get the newest version of the app first). The camera needs an address that starts with https, so it does not work on a shop PC's
own address in the shop. For a busy counter a handheld scanner is faster.

### Keys at the counter

On a computer the counter fills the screen like a till, with these keys along the bottom. Each one is also a button.

| Key | What it does |
|---|---|
| F2 | Take payment |
| F3 | Change the quantity of the marked line; press Enter to go back to the scan box |
| F4 | Hold bill |
| F7 | Pick a shop discount |
| F8 | Held bills |
| F9 | Print the last bill again |
| Shift+F9 | Send the last bill: goes to the customer's mobile number; type it and press Enter for WhatsApp |
| Esc, right after a paid bill | Next customer |
| F10, twice | Clear the whole bill |
| Up and Down | Mark another line (the last scanned item is marked) |
| Right and Left, or + and - on the number pad | One more or one less of the marked line, when the scan box is empty (loose items go by 250 g or 250 ml) |
| In the product list: Right and Left | How many of the marked product Enter puts on the bill |
| In the pay window: Shift+C or Shift+U | The whole bill in cash or by UPI, and saved |
| In the pay window: Shift+1 to Shift+4 | The amount the customer gives (₹50, ₹100 ...). The change shows; Enter saves the bill |
| In the held bills: Up, Down and Enter | Mark a bill and open it |
| Delete | Take the marked line off the bill, when the scan box is empty |
| Esc | Go back to the scan box |

A phone shows the simple one-column counter without the keys.

**Your own sizes:** drag the small grey line between the items and the amount to make the right side wider or narrower. When a
paid bill and the next bill are both open on the right, the line between them moves up and down. Double-click a line for the usual
size. The sizes stay on this computer.

**After payment** the right side shows the paid bill: the change, **Print bill**, **Next customer** and the mobile number for
WhatsApp. When you scan the next customer's first item it becomes one line; **Send bill** opens it again.

### Scan from anywhere

A scan goes on the bill even when the cursor is in a quantity box or nowhere. While the payment window or another window is open, the scan is not added and the counter says so. Finish or close the window, then scan the item once more, and it goes on the bill.

In the payment window, tap the note the customer gives (for ₹592: ₹600 or ₹1000) and the change shows at once.

## Hold a bill

A customer forgot something? Press **Hold bill** and serve the next customer. Press **Held bills** to open it again
or delete it. Up to 20 bills can be on hold.

- To find it easily, type a name in **Name for held bill (optional)** before you press **Hold bill**, like "Blue bag".
  Two held bills can't have the same name. With no name, the bill is called "Held bill 1", "Held bill 2" and so on.
- A held bill opens with the shop discount it had. If the owner switched that discount off meanwhile, the bill opens
  without it and the screen says so.
- A held bill opens at today's prices. If a price changed while it was held, the screen says so.

## Payment and the printed bill

Press **Take payment**, type the cash and/or UPI amounts (or press **All cash** or **All UPI**) and press **Save bill**.
The screen shows the change to give back. UPI cannot be more than the bill. Card payment is not offered.

![Take payment: cash, UPI or khata](img/grocery-payment.jpg)

When you press **Take payment**, the counter first checks today's prices, offers and discounts. If the owner changed a
price or a discount after you scanned, the bill shows the new amount and the payment window says so. If a product or the
discount was switched off, the window does not open: the message says what to change.

The printed bill (**Print bill**) has your shop name, address and GSTIN (from **Admin > Store**), MRP and rate for each
item, "You saved" on MRP and the GST for each HSN code (CGST and SGST).

Each bill has a number like INV/26-27/5: your bill prefix, the financial year (April to March) and the count. Each shop
counts its own bills, and the count starts again at 1 on 1 April, as GST asks. The prefix is the one set for the outlet
(INV if none is set).

**Paid by UPI but saved as cash (or the other way round)?** The last bill at the counter shows how it was paid: press **Change to UPI**
(or **Change to Cash**); a cashier types the manager PIN. Only today, while the shift of that bill is open and nothing of it came back.

## Fill a product from the shared list

In **Add product**, scan the maker's barcode into **Scan the maker's barcode** (or type it and press **Fill**).

- If the product is in the shared product list, the name, Gujarati name, HSN, GST, unit and last known MRP fill in. Check the MRP on the pack, then type your selling price and save.
- If it is not there yet, the barcode is added to the form. Type the details and save; the product then goes for review, and after approval every shop can fill it the same way.
- Prices you sell at are never shared with other shops.

## Shop discounts

Open **Menu & stock > Grocery discounts** (owner or manager) and press **Add discount**.

- Give it a name the cashier understands, like "Senior citizen" or "Damaged pack", and the discount in percent (up to 90%).
- **Largest discount (₹)**: the most it can take off one bill. Leave it empty for no limit.
- Untick **Cashiers can use it** to stop a discount without deleting it.

At the counter the cashier picks one of these under **Shop discount**. The bill shows its name. Cashiers can never type a
discount of their own.

## Product offers

Open **Menu & stock > Offers** (owner or manager) and press **Add offer**.

1. Give the offer the name to print on the bill, like "Buy 2 get 1".
2. Find the product by name or code and press **Pick**. Offers are only for products sold by the piece or pack, not for
   loose goods by the kg or litre.
3. Pick the kind of offer:
   - **Buy some, get some free**: for example the customer buys 2 and gets 1 free, so 3 soaps cost the price of 2.
   - **A price for many**: for example 3 packets for ₹75. The price must be below what that many cost today.
4. Press **Save offer**.

A product can have one offer on at a time. To end an offer, press **Change** and untick **Offer is on**; old bills keep
the offer's name. At the counter the offer comes off the bill by itself, before any shop discount, and only whole
pieces count: with "buy 2 get 1", the customer must take 3 to get one free. The counter shows the offer under the product as soon as
there are enough pieces, and the printed bill shows the offer and its saving under that line.

## Grocery stock

Open **Menu & stock > Grocery stock** (owner or manager). Every paid grocery bill takes its items out of stock, and every
supplier bill brings them in. The top shows what your stock is worth at cost price.

![Grocery stock](img/grocery-stock.jpg)

- **Count**: type what you counted on the shelf. The stock becomes that number, and the difference is kept as a stock count.
- **Damage**: type how many are damaged or expired and say why. Pick the **Kind of loss** (Expired, Damaged, Lost or
  stolen, Own use, Other); it is picked from the reason you type, and with a picked kind the reason can stay empty (Other
  always needs a reason). They leave the stock. If you type more than the stock, the window warns that stock will go
  below 0; save only if the stock count was wrong.
- **Reorder level**: the product shows **Low** at or below this number. Leave it empty for no alert. Tick **Only low stock**
  to see what to order.
- **Moves**: every sale, supplier bill, count and damage behind the stock, newest first, and who made it.

Kg and litre take up to 3 decimals; pieces and packs are whole numbers. Stock below 0 shows in red: count that product.

## Stock take

Count the whole shop, or one category, in one go. Open **Grocery billing > Stock take**. The owner or manager types a
category (or leaves it empty for every product) and presses **Start stock take**. Only one stock take is open at a time.

Everyone can then count, on a computer with a handheld scanner or on a phone:
1. Scan the pack. The scanner presses Enter for you, and each scan adds 1.
2. For many of the same, type the quantity first, then scan. For a loose item, type the kg (for example 0.750), or scan
   its weighing scale label.
3. **Undo** takes your last scan back. **Change** on a line types the full count, which replaces what was scanned.

Cashiers see only what they counted. The owner or manager also sees the stock, the difference and its value at cost, and
**Show products not counted**. Press **Refresh** to see what others have scanned.

Nothing changes stock until **Post stock take**. Posting makes each counted product's stock what you counted; sales made
after a shelf was counted still come off. Tick **Set the products nobody counted to 0** only when you counted every
shelf. **Cancel stock take** throws the counts away. Earlier stock takes are listed with the value short and extra.

## Wastage

Open **Menu & stock > Wastage** (owner or manager) to see what left the shop without a sale. Pick the days (today first)
and, if you want, one kind of loss, then **Show**. You see the total at cost price, each kind of loss with its share,
the products written off most, and every write-off with its reason and who made it. **Download CSV** opens in Excel.

**Write off goods** takes goods out here: scan the barcode or type the short code, **Find**, type the quantity and the
reason, check the kind of loss, and **Save**. The value is the cost price of that day, so a later change in cost price
does not change old wastage.

## Batches and expiry

For goods that expire, type the **Batch number** and **Expiry date** from the pack on each line of a supplier bill, or
when goods come against a purchase order. The batch number can stay empty; the expiry date is enough. The expiry can't be
before the bill date or more than 10 years away.

Open **Menu & stock > Expiry** (owner or manager) to see batches that are past their date or expire within 30 days
(pick 7 to 90 days, search by product or batch, or tick **Show all batches with stock**). The top line shows how many
batches are expired and expiring soon, with their value at cost price. Each row shows what is left, its value and the
supplier. Sales don't pick a batch: the app takes it that the oldest expiry is sold first, so what is left of each batch
comes from the stock in hand (the newest batches keep their stock first).

Press **Write off** on a row to take what is left (or part of it) out of stock as wastage; the kind of loss is Expired
once the date has passed. **Add batch for stock on shelf** types a batch for stock you had before you used batches (up to
the stock not in a batch yet). **Remove** takes out a batch typed by mistake; a batch from a supplier bill stays.

## Supplier bills

When goods arrive, open **Menu & stock > Supplier bills** (owner or manager) and press **Enter supplier bill**.

![Supplier bills](img/grocery-supplier-bill.jpg)

1. Type the supplier's name, their bill number and the bill date.
2. Scan each product, or type its short code or name, and press **Add**. The last cost price and the MRP are filled in.
3. Change the quantity, cost price and MRP to match the paper bill. For goods that expire, type the batch number and
   expiry date from the pack (see Batches and expiry). The bill total shows at the bottom.
4. Press **Save bill**.

**From a photo:** press **Choose photos** and take 1 to 4 photos of the paper bill, from straight above, in good light. The
supplier, bill number, date and products are filled in. A name on the bill that fits none of your products for sure is listed
under **Which product is this?**: press the right product, search for it, or press **Skip**. Your answer is remembered for the
next bill. Check every line with the paper bill and correct it; nothing is saved until you press **Save bill**. The photos are
sent to Google's Gemini service to be read and are not kept by us. You can read up to 30 bills a day.

The stock comes in, and each product takes the new cost price and MRP. If the new MRP is lower than the selling price,
the selling price comes down to the MRP. The same bill number from the same supplier can't be saved twice; press
**Open** in the list to see a bill you saved.

**A bill typed wrong?** Press **Open** on it → **This bill is wrong** → write what is wrong → **Cancel it and type it again**. Its goods leave the
stock again, the cost price goes back to the bill before, and the same bill opens filled in: correct it → **Save bill**. The wrong bill
stays in the list as Cancelled. A bill received on a purchase order can't be cancelled here: put the stock right with a stock count.

## Purchase orders

Order goods before they come. Open **Menu & stock > Purchase orders** (owner or manager) and press **New order**.

1. Type the supplier's name and, if you like, their mobile number, the delivery date and a note.
2. Press **Add low-stock products** to fill the order from products at or below their reorder level. The quantity
   brings each one to twice its reorder level, less what is in stock and what is already on order. Scan or type more
   products and press **Add**.
3. Press **Save draft**. The order gets a number, for example PO-1. You can still change a draft.
4. Press **Send to supplier**. The order text appears, with **Open in WhatsApp**, **Send as SMS** and **Copy text**. The
   app sends nothing by itself; your phone shares the text. After this the order can't be changed.

When goods come, open the order and press **Goods received**. Type the supplier's bill number and date and the
quantity that came of each product, then **Save supplier bill**. It is saved as a normal supplier bill, so stock, cost
price and MRP come in the same way. If only part came, the order stays **Part received** until the rest comes. Press
**Close order** when nothing more will come: a part order is closed, and an order with nothing received is cancelled.

## Returns

When a customer brings goods back, open **Menu & stock > Returns** (owner or manager) and press **Take a return**.

1. Type the bill number from the top of the receipt and press **Find bill**. For this year's bill the last part is enough
   (5 for INV/26-27/5). For a bill from last year, type the year too, like 25-26/5.
2. Type how much of each product came back. A line that has all come back already shows **All back**.
3. Write the reason, for example damaged or wrong item, and choose how the money goes back: **Cash**, **UPI** (only
   when the bill was paid by UPI) or **Off the khata** (only for a khata bill).
4. Press **Save return**. The screen tells you how much to give back.

The stock comes back in. The money is what the customer paid for those items after any bill discount, so it can be a
little less than the price on the pack. The same goods can't come back twice.

Every return is a credit note against its bill, with its own number for the year, like CN/26-27/1 (a series apart from
the bills). On the list of returns, press the credit note number to see it: the shop's details, the bill it is against,
what came back, the GST taken back by rate and how the money went back. Press **Print credit note** to give the customer
a copy. Returns taken before credit notes came show **None (older return)**.

For your accountant, pick the dates under **Credit notes from** and **Up to** (at most 92 days) and press **Download
credit notes (CSV)**: one row for each credit note and GST rate, with taxable value, CGST, SGST and a total at the end.

## Khata

Khata is credit for regular customers you trust. It stays off until you add a customer: open **Grocery billing >
Khata** and press **Add customer** (owner or manager). Type the name, the mobile number if you like, and the credit
limit, the most the customer can owe at one time (up to ₹1,00,000).

![Khata: who owes how much](img/grocery-khata.jpg)

- Only customers on this list can buy on khata, and never past their limit.
- When a customer pays some back, press **Take payment** on their row, type the amount and choose cash or UPI. A
  cashier can do this too.
- Press **Open** to see every bill, payment and return on a customer's khata.
- A payment typed wrong: **Open** → **Take back** on its line → write the reason → **Yes, take it back**, then enter the right payment.
  Both lines stay on the khata. Cash comes out of the drawer it went into while that shift is open.
- Press **Remind** (owner or manager) to send a polite reminder. A message opens with the amount and a link; change it if you like and
  press **Send on WhatsApp** or **Send by SMS**. It goes from your own WhatsApp or phone, nothing is sent by itself. The window also
  says when you reminded this customer last. The link shows the customer only the own khata as it is now, with **Pay by UPI**
  when your UPI ID is saved in Billing settings. When the money is there, press **Take payment** and choose UPI, as always.
- To stop someone buying on khata, press **Edit** and untick **Can buy on khata**. What they owe stays on the list.

At the counter, after **Take payment**, pick the customer under **Khata customer** (shown only once you have khata
customers). Type what they pay now in cash or UPI and press **Rest on khata**; the rest of the bill goes on their khata,
never past what they can still take. The printed bill shows the amount on khata. When part of a bill is on khata there is
no change: take at most the part not on khata in cash.

## Reports

Open **Reports > Grocery reports** (owner or manager). It shows today first; pick other days with **From** and **To**
and press **Show**, or press **Last 7 days** or **This month**.

![Grocery reports](img/grocery-reports.jpg)

- **Sales**: the number of bills, what was billed, the discount given, what customers saved on MRP, returns and net
  sales.
- **Money in**: the cash that should be in the drawer and the UPI that came in, with khata given, khata paid back and
  money given back for returns.
- **GST**: GST by rate and by HSN, with returns taken off on the day they were made. Press **Download GST (CSV)** to
  give the HSN summary to your accountant.
- **Best sellers** and, for more than one day, **Day by day**.
- **Stock value now**: what the stock on hand is worth at cost price, selling price and MRP. Products without a cost
  price are left out of the cost value; add the cost price when you enter a purchase.

## Shelf labels

Open **Menu & stock > Shelf labels** (owner or manager) to print price labels for the shelf.

1. Type a product name or code and press **Find**, then press **Add** for each product. Press **Add** again for one
   more label of the same product, or type the number of labels (1 to 50).
2. Pick **Small (38 × 25 mm)** or **Shelf strip (60 × 30 mm)** under **Label size**.
3. Press **Print labels**. Up to 200 labels print at a time.

Each label shows the selling price in large letters, the MRP and what the customer saves, "per kg" or "per litre" for
loose goods, and the product's barcode so it can be scanned off the shelf. After you change a price, print its label
again.

## Cashier shifts

A shift is one cashier's time at the counter, from opening the drawer to counting it at the end. Open
**Grocery billing > Shifts**.

1. At the start, type the cash in the drawer under **Cash in the drawer now (₹)** (0 if none) and press **Open shift**.
   The counter then shows "Your shift is open since ..." above the bill.
2. During the shift, **Shifts** shows the **X report**: bills, sales, cash, UPI, khata, returns and the **Cash expected**
   in the drawer. Press **Print X report** to print it.
3. Money put into the drawer or taken out (change from the bank, tea, money to the owner): press **Cash in or out**, choose
   **Cash in** or **Cash out**, type the amount and the reason → **Save**. An expense paid from the **Till** on the Expenses page
   comes out of your open shift by itself. Both show on the X and Z report.
4. At the end, press **Close shift** and type how many of each note and coin are in the drawer (₹500 down to ₹1; a ₹20 or
   ₹10 note and coin go in the same box). The line under the boxes shows the cash counted, the cash expected and whether
   it **Matches**, is **Short** or has **Extra**. When it doesn't match, write a **Note for the manager**. Press
   **Close shift** and the **Z report** shows; press **Print Z report** to print it.

Cash expected = opening cash + cash from bills (less change given) + khata paid in cash − cash given back on returns
+ cash in − cash out.
UPI and khata amounts are shown but are not in the drawer.

The owner or manager sees **All shifts at this shop (last 7 days)** with each shift's difference, can open any shift's
**Report**, and can **Close** a shift a cashier left open by counting the drawer. Tick **Cashiers must open a shift
before taking payment** to stop bills being paid without an open shift (holding a bill still works). The setting is per
shop.

## Manager PIN for taking things off a bill

On **Grocery billing > Shifts** the owner or manager can tick **A cashier needs a manager PIN to take an item off, clear a
bill or remove a held bill**. It is off at first and is set per shop.

With it ticked, when a cashier presses **×** on an item, **Clear bill**, or **Delete** on a held bill, a window asks for
the **Manager PIN**. The manager types their 4 to 6 digit PIN (set under **Staff**) and can add a reason, then presses
**Allow**. The counter shows "Done. Allowed by ..." with the manager's name. A wrong PIN shows "Wrong manager PIN." and
nothing is taken off. After 5 wrong PINs, PINs are locked for 15 minutes for the whole business.

Changing a quantity to a smaller number needs no PIN. A manager or the owner working the counter is never asked; what they
take off is still written down.

**Grocery reports** then shows two more parts for the days picked:

- **By cashier**: bills, amount billed, discounts, returns and items taken off for each person. Bills from before this
  feature show as "Not known (older bills)".
- **Taken off at the counter**: the time, the cashier, what was taken off, the amount, who allowed it and the reason.

## Customer screen and e-bill

A second screen facing the customer can show the bill as you scan. Plug a second monitor or a TV into the counter
computer, press **Customer screen** at the top of **Grocery billing**, and drag the new window onto that screen. Press
**Full screen** on it. The same button (or **Esc**) goes back to a normal window. It works in Chrome or Edge on the same computer as the counter; no setup and no internet needed.

The screen shows "Welcome" when no bill is open. As you scan, it shows each item with its amount (the newest one
highlighted), the total and "You save ₹... on MRP". When you press **Take payment** it shows the amount to pay. If you
have saved your UPI ID under **Billing settings** and type an amount in **UPI**, it also shows a QR code for exactly that
amount, which the customer scans with any UPI app. After **Save bill** it says "Thank you!" with the bill number and, for
cash, the change. After 20 seconds it goes back to "Welcome".

Under the printed bill there is a box **Customer mobile for the e-bill**. Type a 10-digit mobile number and press
**Send on WhatsApp** or **Send by SMS**: WhatsApp or the SMS app on the counter computer or phone opens with the message,
and you press send there. For a khata bill the customer's number is filled in. The number is not saved.

The message has the shop, the bill number, the total and a **link to the bill**. The customer taps it and sees the whole
bill, with GST, without signing in, and can print it or save it as PDF. The link opens only that one bill. On a shop PC
without internet the message has the items written out instead, because a phone outside the shop could not open the link.

## PLU codes and weighing scale labels

Loose items such as vegetables, sugar or dal can carry a **PLU (scale code)**, a number from 1 to 99999. Type it in the
product form on **Grocery products** (each PLU once per business). At the counter the cashier can type the PLU like a
short code.

If your weighing scale prints barcode labels, open **Weighing scale labels** on **Grocery products**, tick **Read barcodes
printed by the weighing scale**, pick what the labels start with (20 to 29, as set on the scale) and what comes after the
PLU (**Weight in grams** or **Price in paise**), and press **Save scale settings**. The example line shows a label for PLU
101 so you can compare it with one printed by your scale.

The cashier then scans the label: the item comes on the bill with the kg on the label, and two labels of the same item add
up. Only products sold by kg can come from a label. With price labels the bill uses today's price per kg, so it can differ
from the label by a paisa or two. A label with a wrong last digit, an unknown PLU or a product not sold by kg shows the
reason and adds nothing.

## Owner price rules

Under **Price rules** (owner and manager only) you can lower prices without changing each product. Press **Add price
rule**, give it a name such as "Soap week", and pick what it is for:
- **One product**: find it by name or code and press **Pick**. Its new price can be **A fixed price** or **A percent off
  the MRP**.
- **A whole category** or **A whole brand**: type it as it is written on the products (fill **Category** and **Brand** in
  the product form). These take a percent off the MRP.

Leave **First day** and **Last day** empty for every day, or set them for a sale. The list shows each rule with how many
products it lowers now and whether it is **Running today**, **Starts later**, **Ended** or **Off**. To stop a rule, change
it and untick **Rule is on**; rules are never removed, so the record stays.

The counter and the bill always use the lowest price: the product's own selling price or a running rule, and never more
than the MRP. A rule that would not make the price lower does nothing for that product. Offers such as "3 for ₹70" work
on the lowered price. **Grocery products** shows "Today ₹... (rule name)" under each product a rule lowers. The bill does
not keep the rule's name, only the price charged.

## Starter products and the price sheet

New store? You don't have to type every product. On **Grocery products**, open **Starter products**, tick the groups you
sell (for example **Dal and pulses** or **Masala and spices**) and press **Add products**. About 270 common products come
in, each with its English and Gujarati name, brand, pack size, unit, HSN, GST and a sample MRP. Products your store
already has (same name) are skipped. Loose items such as "Toor dal loose" are sold by the kg.

The new products come in **switched off**, so the counter can't sell them yet. The sample MRP, HSN and GST are a starting
point: check them against the pack and your supplier bill, then put the product on sale. Barcodes are not filled in;
scan the pack in the product form to add one.

To check many prices at once, use the **Price sheet for Excel**:
1. Press **Download products not on sale** (or **Download all products**).
2. Open the file in Excel. Change **MRP**, **Selling price** and **Cost price**, and write **yes** in **On sale** for the
   products to sell. Don't change the **Id** column.
3. Save it as CSV and press **Upload filled sheet**.

Every row is checked first. If one row is wrong, nothing is changed and the screen lists the rows to fix, for example
"Row 3: The selling price cannot be more than the MRP." Only owners and managers see this panel.

## Import your own product list from Excel or CSV

Do you have a product list already, for example from the software you used before? On **Grocery products**, open **Import
products from Excel or CSV**:
1. **Download a sample file** shows the columns: Name, Local name, Barcode, Short code, Category, Brand, Unit, HSN, GST %,
   MRP, Selling price, Cost price, Stock, On sale. Only the name and one price are needed; the order does not matter, and
   common other names work too (Item name, EAN code, UOM, Sale rate, Closing stock).
2. Save your list as an **Excel workbook (.xlsx)** and press **Choose Excel or CSV file**. A CSV works too, but Excel
   shortens long barcodes in a CSV (8.90E+12); such a row is refused.
3. The screen shows how many products are new, which columns it used and the first few products. Nothing is added yet.
   Press **Add ... products**.

Up to 5000 products at a time. Products your shop already has (the same name, short code or barcode) stay as they are.
A stock number becomes the opening stock of this store. If one row is wrong, nothing is added and the screen names the
rows to fix. Only owners and managers see this panel. To change prices of products you already have, use the price sheet.
