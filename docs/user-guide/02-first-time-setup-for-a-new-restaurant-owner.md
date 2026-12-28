# 2. First-time setup for a new business (owner)

Screens, messages and bills say **business** (for example **Business name**, **Platform → Businesses**): a restaurant, cafe, bakery or dairy is each one business.

New cloud owners can sign up from the front page's **Start free trial** button (which opens the 30-day free trial form). Then do these once, in this order. **Admin ▾ → Setup** shows a checklist that ticks itself as you finish each step. It lists only the steps for the features your business has: without the Tables feature there is no **Tables** step, without QR ordering no **QR ordering** step, and a step that is not shown never counts as left to do.

![The setup checklist ticks itself as you finish each step](img/setup-checklist.jpg)

## 1. Store details – Admin ▾ → Store

What it is for: everything printed at the top and bottom of the bill.

1. Enter the business name and outlet name, address and phone.
2. Enter your **GSTIN** (needed for GST bills) and **FSSAI** number.
3. Upload your **logo** (it prints on bills and shows on screens).
4. Write the **bill header** if you want one (up to 2 lines of 48 characters, printed under the address, e.g. your opening hours or Instagram; a third line or a longer line is refused) and the **receipt footer**, e.g. "Thank you, visit again".
5. Tap **Save**.

Further down the same Store page are two more parts for the bottom of the bill:

- **Google review QR on bills**: paste your **Google review link** (from Google Maps: open your business, tap **Share** or **Ask for reviews**) and tap **Save link**. Bills then print a QR for guests to review you. Leave it empty for none.
- **Feedback QR on bills**: switch on **Print a feedback QR on every bill**. It saves at once. Guests scan it and give 1 to 5 stars and a comment (page 8).

## 2. Billing – Admin ▾ → Billing

What it is for: how bills are calculated and printed.

- **Tax mode**: Regular GST (CGST + SGST on each item), Composition (Bill of Supply, no tax shown) or No GST.
- **Prices include GST**: tick if your menu prices already include tax.
- **Specified premises** (shown only with Regular GST): tick it if you run a hotel whose room tariff is above Rs 7,500 a day. GST bills then carry the note *Specified premises (hotel room tariff above Rs 7,500 a day): GST 18%.* and new dishes start at 18% GST (you can still change the rate of each dish). Choosing another GST mode switches it off.
- **Bill prefix**: 1–3 letters, e.g. INV → bills are INV/26-27/000001. Numbers never skip or repeat.
- **UPI ID and name**: e.g. yourshop@okaxis. The bill then shows a UPI QR with the exact amount.
- **Paper width**: 80 mm or 58 mm thermal paper.
- **Bill and KOT language**: English, Gujarati or Hindi.
- **Print the logo on bills** (off by default): prints the logo you uploaded on the Store page at the top of every bill, in black and white. Without an uploaded logo nothing prints.
- **Print a QR for the bill on WhatsApp** (off by default): every bill prints a QR with *Scan to get this bill on your phone*; the customer scans it and opens the same bill on the phone. A void bill prints no QR.
- **Small change a cashier may waive (₹)**: 0–20, default 5 (see page 3).

![Billing settings](img/billing-settings.jpg)

## 3. Settings – Admin ▾ → Settings

**Packing and delivery charges.** Set a packing charge for every takeaway or delivery order and a delivery charge for every delivery order (0 means none; packing up to ₹500, delivery up to ₹1000). They print as their own lines on the bill, before tax, and are never added to dine-in bills. On a regular GST bill they are taxed at the bill's GST rate (the highest dish rate on that bill); please confirm this with your CA.

What it is for: how your outlet works.

- **Outlet type** (set by your provider): restaurant, cafe, takeaway counter, cloud kitchen, bakery, dairy, sweet and farsan shop, ice-cream parlour, juice bar, tea and coffee stall, pan shop, food truck, fruit and vegetable shop or custom. It decides which features you have (kitchen screen, simple counter, tables, QR ordering, loyalty, reservations). Settings shows it as "Outlet type: ... (set by your provider)" in your language; ask your provider to change it.
- **Order types**: dine-in, takeaway or both; which one is the default.
- **Ask number of guests (dine-in)**: **Don't ask** (default), **Ask, can skip** or **Ask, needed**. The POS then shows a **Guests** box for a new dine-in order; the number is printed on the bill and the Reports page shows the average spend per guest. QR orders from the guest's phone and simple counters never need it.
- **Customer name / phone** for takeaway: off, optional or required.
- **Open the bill right after Place order (pay first)**: opens the bill window as soon as an order is placed so token-counter customers pay up front (on by default for takeaway counters, juice bars, food trucks and cloud kitchens; hidden for Simple counter shops, which always open the bill).
- **Kitchen screen**: comes with the outlet type (your provider switches it). Without it, a paid order closes at once.
- **Tokens**: first token number of the day, **Call ready tokens on the token screen** (Off / Chime / Chime and voice) and **Voice language** (English, Hindi or Gujarati). Only when your business has token numbers; otherwise this part of Settings is called **Business day** and keeps the day start hour, quantity limit, menu text size and time zone.
- **Quantity limit** per line (stops typing 100 by mistake).
- **Quick amounts for kg (grams)** and **Quick amounts for litre (ml)**: the quick buttons shown in the **How much?** window when an item is sold by weight or volume (up to 8 whole numbers from `1` to `100000`, e.g. `5, 100, 150, 250, 500, 1000`, saved in ascending order; leave blank for `250, 500, 1000`).
- **Approvals**: the biggest discount a cashier may give without a manager PIN; whether a bill reprint needs a PIN.
- The **Feedback QR** and the **Google review link** are not here: they are on **Admin ▾ → Store** (step 1).
- **Allow support access**: lets your provider sign in as **Support** to help you (2 hours, a red banner on every screen, payments, refunds, voids and password changes blocked, every change in **Admin ▾ → Activity log**). Untick it to refuse support logins; your provider then sees "This business has turned off support access."

**Open items.** "Highest price of one open item" stops a typing mistake: an open item (a dish typed on the POS with its own name and price) can cost at most this much (₹2000 at first, up to ₹100000).

## 4. Tables – Menu & stock ▾ → Tables

What it is for: the tables guests sit at (a new business starts with 10). Only when your business has the Tables feature (page 3).

1. **Add table**, give it a number or name (e.g. 5, Garden 2).
2. A table that was never used can be **deleted**; a used one can be set **Not in use**.
3. **Floor or section** (optional, up to 40 letters, e.g. Ground floor, Party hall): tables with the same name show together on the **Table view**. Leave it empty for no section.
4. **Print QR sheet**: one QR per table for guests to order from their phone (page 9).

## 5. Menu – Menu & stock ▾ → Menu

What it is for: the dishes, prices and categories the POS shows.

- **Fastest way: menu from a photo.** Tap **Scan menu**, take or upload a photo of your paper menu. The app reads the dishes and prices into a table. Check and correct them, then save. Nothing is saved until you confirm.
- **Categories**: add (e.g. Starters, Thali, Drinks). A category can have serving hours (e.g. Breakfast 7–11 am); outside them its dishes are hidden on the POS.
- **Items**: name, price, category, GST rate (usually 5%), veg/non-veg, description, kitchen station. The **Available** switch hides an item that is sold out today.
- **Outside GST**: tick **Outside GST (alcohol, state VAT)** on a dish such as beer or liquor; the menu list shows an **Outside GST** tag beside it. At a GST outlet such dishes are billed on their own plain bill (no GST, no GSTIN, note *Items outside GST (alcohol): no GST charged; state VAT rules apply.*). An order that mixes them with other dishes cannot be billed: the bill window says *Dishes outside GST (such as alcohol) cannot be on a GST bill with other dishes. Bill them on their own bill.* Take two orders instead. Outlets with No GST bill them together. On a shop PC the flag comes with the cloud menu.
- **Buy 1 Get 1**: tick **Buy 1 Get 1** on a dish (owner or manager) to offer it as buy one get one; the menu list shows a **Buy 1 Get 1** tag. Every second piece applies automatically on the POS cart and on the bill (even on direct **KOT & bill** or **Bill only**). The cashier can turn it off for a single bill before **Make bill**. The free piece is the dish or size price only: extras and add-ons stay charged. Pieces of the same dish and size count together, so 2 or 3 pizzas give 1 free and 4 give 2 free; a Regular and a Large do not pair up. Not yet on a shop PC's cloud menu copy.
- **Favourite dishes**: tap the star button beside a dish to pin it at the top of the POS (owner and manager only, up to 24 per outlet; tap again to remove).
- **Short codes**: give a dish an optional **Short code** (1 to 10 letters or numbers, for example 12 or CPD; saved in capitals; one dish per code in an outlet) so cashiers can type it on the POS and press Enter. Leave it empty to remove the code. **Give numbers to items without a code** (owner and manager) numbers the dishes that have no code 1, 2, 3 ... in menu order, skipping numbers already used; it never changes an existing code.
- **Dish photos**: add a photo on the item dialog using **Upload photo** (your phone camera or gallery; resized in the browser before uploading) or **Find photo** (searches free food photos from Pixabay when enabled; Pixabay photos keep a small credit link under the preview). Tap **Remove photo** to clear it. Photos show as thumbnails on the Menu page, on POS tiles (switch off anytime under **Settings → Show photos on the POS**), and on guest QR menus.
- **Touch size**: **Settings → Touch size on the POS and kitchen screens**. **Large** gives bigger dish tiles and buttons on the POS and wider tickets with bigger buttons on the kitchen screen, for busy or wet hands. **Normal** is the default. Colours stay the same.
- **Paste or drop a photo**: copy a picture anywhere (right-click → **Copy image**) and press **Ctrl+V** in the item dialog, or drag a picture file onto the photo box. Only JPEG, PNG, WebP or GIF pictures up to 15 MB are taken; a web address or an SVG is refused, and every picture is redrawn as a clean 600×600 JPEG (the phone's location and hidden data are removed).
- **Sold by**: Piece (normal), **Per kg** or **Per litre**. For paneer, sweets, farsan or chaas, set the price per kg or litre; the POS then asks how much and works out the line price.
- **Sizes & extras**: e.g. Pizza Regular/Large, extra cheese +₹30.
- **Add-on groups** (Menu page, **Manage add-on groups**): choices with rules, e.g. **Crust** (Min 1, Max 1 = choose exactly 1) or **Toppings** (Min 0, Max 3 = up to 3). Make a group once, then tick it under **Sizes & extras** of every dish that uses it; changing the group changes it on every dish. **Size names** (e.g. Regular, Large) give each choice a price per size (Olives +₹20, on a Large +₹40); an empty size price uses the normal price. Deleting a group asks first and says how many dishes use it; past bills keep their text and prices.
- **Combo**: a set meal made of other items.
- **Recipe**: what stock one portion uses; for items sold by kg or litre, what 1 kg or 1 litre sold uses (page 6).
- **Kitchen stations**: e.g. Tandoor, Chinese – each prints its own KOT.
- Use the search box and category filter to find items quickly.

![The Menu page: More opens Sizes & extras, Combo and Recipe](img/menu-page.jpg)

### Several menus (Lunch, Bar, Party)

Under **Menus** on the Menu page tap **Add menu**, give it a name and tick its categories (a category can be in more than one menu). **Turned on** shows it on the POS; **QR guests see this menu** chooses the menu on the table QR. With two or more menus turned on, the POS shows a **Menu** switcher. **Delete menu** removes only the menu: its categories and dishes stay. No menus means every category, as before.

## Bakery, dairy and other counters

Your provider can set these outlet types:

- **Bakery / sweet shop**: dine-in or takeaway, no table, no customer name. The bill opens right after the order.
- **Dairy shop**: takeaway only, same simple counter. Use **Sold by: Per kg / Per litre** on items such as paneer, dahi or chaas.
- **Sweet and farsan shop**: takeaway only, simple counter. Mithai and farsan are sold by the kg (**Sold by: Per kg**).
- **Ice-cream parlour**: takeaway only, simple counter. Put cup and cone sizes and toppings under **Sizes & extras** on the Menu page.
- **Tea and coffee stall** and **Pan shop**: takeaway only, simple counter, the fastest billing.
- **Juice bar**: takeaway with token numbers and the kitchen screen (the juice is made after the order), no simple counter.
- **Food truck**: takeaway with token numbers and the kitchen screen, like the juice bar, no simple counter. Where the internet is weak, run it on the Shop PC edition (page 10), which keeps billing without internet.
- **Fruit and vegetable shop**: takeaway only, simple counter. Vegetables and fruit are sold by the kg (**Sold by: Per kg**); bananas by the dozen and coconuts by the piece.

All of them except the juice bar and the food truck come with **Simple counter** (no table or customer name, the bill opens right after the order). Only your provider can switch it on or off.

## Sign-in security – Admin ▾ → Security

- **Authenticator app** (owner and manager): after the password, a 6-digit code from Google Authenticator or a similar app. Works offline. You get 10 one-time backup codes: print them and keep them away from your phone.
  The entry in the app is called **AllInOne POS**. An entry set up before v2.4 may say Restaurant POS and keeps working.
- **Change password**: type the current password, then the new one twice. Your other devices are signed out; this one stays signed in.

## Paying for your subscription

New cloud businesses start with a **30-day free trial**; after that your plan continues monthly or yearly (**Full restaurant** ₹500/month or ₹5,000/year; **Shops and counters** ₹300/month or ₹3,000/year). A price change never moves your paid-until date; the new price applies from your next payment.

**Launch offer:** the first 10 businesses that sign up by themselves and start paying get every feature for **₹300 a month** for one year after the free trial (₹3,600 for a year paid at once, when the whole year is inside the offer). After that year the normal price of your plan applies. Your **Subscription** page shows the offer price and its last day. Your first payment keeps the offer price for you: once 10 businesses have paid, a business that has not paid yet moves to the normal price.

**Type of business:** on the signup page choose what kind of business you have (restaurant, cafe, bakery, tea stall, grocery store and more). It sets your menus and your price. To change it later, open **Admin ▾ → Subscription > Change type of business** (owner only). The menus change at once and your bills, products and staff stay; the price of the new type applies from your next payment. Close or cancel open orders first.

1. Open **Admin ▾ → Subscription** (owner and manager only; hidden on Shop PC installs). If you have the launch offer, a green line shows the offer price's last day and the normal price after it.
2. Choose **Monthly** or **Yearly** to see the UPI QR code with your exact tier amount.
3. Scan the QR code with any UPI app (or tap **Pay with UPI app** on a phone) and pay.
4. Tap **I have paid** and confirm. Your paid-until date moves forward right away while support checks your payment.
5. After the paid-up date, your business stays **overdue** for your grace days (10 by default) with a **Pay now** banner before new orders stop; existing data and **Admin ▾ → Subscription** stay open.

## Coupons and customer groups – Menu & stock ▾ → Offers

Turned on per business (ask your provider if you do not see **Offers**).

- **Coupons:** press **Add coupon**. Give a code of 3 to 20 letters and digits (for example DIWALI10), choose **Percent off** or **Rupees off** and type the discount. You can also set the smallest bill, the largest discount (percent coupons), the first and last day, and how many times it can be used. **Turn off** stops a coupon without losing its count of uses.
- **Customer groups:** press **Add group**, for example Staff 15% or Students 10%. On **Loyalty guests**, a manager edits a guest and picks their **Customer group**.
- A bill has one discount: the cashier's own discount, a coupon or the group discount. Coupons and group discounts are yours, so the cashier discount limit does not apply to them.

## 6. Staff – Admin ▾ → Staff

What it is for: a login for every person, so bills and changes show who did them.

1. **Add staff**: name, email (their sign-in), role (Manager, Cashier, Waiter, Kitchen) and a password.
2. **Set PIN** for managers: a 4–6 digit PIN used to approve big discounts, voids and reprints on a cashier's screen.
3. **Reset password** when someone forgets theirs. **Disable** someone who has left (their old bills keep their name).
4. A **kitchen screen device** can stay signed in for a long time.

## 7. Printer

Bills and KOTs print through the browser's print window by default. On **Admin ▾ → Billing settings** (or **Orders ▾ → Printer** for cashiers and managers), the **Printer on this device** card lets you pick how this phone or PC prints, override paper width (58 or 80 mm) for this device only, and run **Test print** before opening. On Android phones and tablets, you can install **Open ESC/POS Print Service**, pair your Bluetooth thermal printer once, and pick **Android printer app (Open ESC/POS Print Service)** for one-tap printing without the browser print dialog. On Android or desktop Chrome/Edge you can also pick **Bluetooth printer (BLE)**, tap **Choose printer** once, and print straight to a BLE thermal printer. On a Windows laptop or desktop with Chrome/Edge, pick **USB or Bluetooth printer on this computer** (pair a Bluetooth printer in Windows settings first) and tap **Choose printer**.

**Bluetooth printer prints symbols?** If a Bluetooth printer prints long rows of random symbols or does not stop, set **Bluetooth speed** on the **Printer on this device** card to **Safe** (the default). Safe sends small pieces and waits for the printer, so it is a little slower but prints cleanly. Try **Normal** or **Fast** only if Safe prints well and you want quicker bills. A very long bill that is too big for a Bluetooth printer is not sent; use the print window for it.

**Print logo and pictures on bills:** this switch in **Admin ▾ → Billing settings** is off at first. While it is off, Bluetooth, USB and shop PC printers get plain English text and draw the QR codes themselves, so bills print fast and clean even on cheap printers. Turn it on when you want the logo, or Gujarati or Hindi labels and dish names on the bill (they print as a picture, which is slower over Bluetooth). Only the owner can change it. The browser print window always prints the full bill.

**USB printer on a Windows PC:** a thermal printer on a USB cable that is installed in Windows (it shows under Windows **Printers & scanners**) prints through the browser's print window, because a website cannot see Windows printers. In **Set up printer** answer **How is your printer connected?** with **USB cable to this computer (printer installed in Windows)**: the helper goes straight to the test print. In the print window choose your printer, Paper size 58 or 80 mm, Margins None and turn Background graphics on. To print without the window, make it the Windows default printer and start Chrome with `--kiosk-printing`. Pick **Serial / COM port** only for a printer on a COM port (a serial cable, a USB-serial adapter, or a Bluetooth printer paired in Windows); **Not sure** tries each way in turn.

**Paper width and bill language on this device:** the same card also has **Bill language on this device** (English, Gujarati or Hindi) next to **Paper width**. Leave both on **Use the shop setting** to print like every other device; pick 58 mm or a language when only this till has a narrow printer or a cashier who reads Gujarati or Hindi. Bills, KOTs, the day report and Test print from this device then use it, in the browser print window and on a direct printer alike; the shop's own Paper width and Bill and KOT language in Billing settings do not change. On 58 mm paper the bill prints compact: smaller margins, smaller QR codes and 32 characters a line. Dish names always print as you typed them.

**Auto-print:** once this device prints straight to a printer (not the browser print window), the same card has two boxes: **Print the bill as soon as it is paid** and **Print the KOT as soon as the order is placed**. Tick them on the till that has the printer; they are saved on that device only. If the printer drops its connection, the POS quietly tries once more before showing *Could not print*. Waiter and kitchen logins never print by themselves.

**Two copies of every bill, and the KOT in the kitchen:** on the same card choose **Copies of every bill** (1 to 3). In the Windows app and the
Android app you can also choose a **Printer for the kitchen ticket (KOT)**: the bill prints at the counter and the KOT in the kitchen, from one
till. The kitchen printer has to be installed on that device too (over Wi-Fi, LAN or Bluetooth). Through the browser print window, choose the
number of copies in that window.

**Printer chip on the POS:** on a till that prints straight to a printer, the POS shows the printer's name with a dot. Green means the last print worked; red with **Print failed** means it did not: tap the chip to open the Printer card and print a test. Grey means nothing has printed on this device yet. The **Set up printer** helper also offers the two auto-print boxes on its last step.

**Fingerprint lock (AllInOne POS Android app):** on the app's start screen (press Back on the POS to reach it) tick **Lock the app with fingerprint** and choose **Lock after** (5 minutes by default). The app then asks for a fingerprint, face or the phone's PIN when it opens and after it was unused for that time. Any finger saved on that phone opens it, so it is not a staff sign-in: the manager PIN is still asked for discounts and reprints. Android 10 or newer; not on a TV.

**AllInOne POS Android app download:** when your provider has the app on the site, the **About** page (link at the bottom of every screen) shows an **Android app** button with its version: open it on the phone or tablet and install it (allow "Install unknown apps" once). When a newer app is ready, the app shows a green bar *A new version of the app is ready.* at the top: tap **Download** and install it over the old one (your POS address and settings stay), or **Later**.

## 8. Try it

Place a test order, make a bill, pay it, then void it (reason "test"). You are ready.
