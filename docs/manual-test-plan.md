# AllInOne POS: manual test plan

Version covered: v2.5.18 (13 Dec 2026) plus what is merged on `master` up to 15 Dec 2026 (delivery orders, packing and delivery charges, hold, open item, complimentary, Buy 1 Get 1, table sections and Table view).

How to use this file:

- Each test has an ID, the role to sign in as, what must be ready first, numbered steps and the expected result.
- Tests marked **(neg)** check that a wrong action is refused cleanly.
- Run a whole section for a feature you changed. Run the **Regression checklist** at the end before every release.
- When a result differs, write down the test ID, the device, the browser and a screenshot.

Labels in **bold** are the exact words on the screen (checked against `ClientApp/src/i18n/en.json`).

---

## 0. Setup before testing

### 0.1 Test businesses (create on Platform → Businesses → Add business)

| Name | Outlet type | Tax (Admin ▾ → Billing) | Why |
| --- | --- | --- | --- |
| Test Thali House | Restaurant | Regular GST, prices **exclude** GST, bill prefix INV | Tables, kitchen screen, tokens, QR, reservations, loyalty, stock |
| Test Cafe | Cafe | Regular GST, **Prices include GST** ticked | Inclusive GST maths |
| Test Counter | Takeaway counter | Regular GST | Pay first, tokens, token screen |
| Test Bakery | Bakery | Composition | Simple counter, Bill of supply |
| Test Dairy | Dairy | No GST | Sold by kg / litre, sell from stock |
| Test Juice | Juice bar | Regular GST | Tokens + kitchen screen without tables |
| Other Business | Restaurant | Regular GST | Only for "other business" checks |

Fill each with **Demo data** (Platform → **More** → **Demo data**) or add the menu below by hand.

### 0.2 Users (Admin ▾ → Staff → Add staff), in Test Thali House

| Role | Email | Note |
| --- | --- | --- |
| Owner | owner.thali@test.local | made with the business |
| Manager | manager.thali@test.local | **Set PIN** 1234 |
| Cashier | cashier.thali@test.local | no PIN |
| Waiter | waiter.thali@test.local | |
| Kitchen | kitchen.thali@test.local | |

Passwords: at least 8 characters with a capital letter, a small letter, a number and a symbol (for example `Test@1234`).

### 0.3 Test menu (Test Thali House)

| Dish | Category | Price | GST | Extra |
| --- | --- | --- | --- | --- |
| Paneer Tikka | Starters | ₹180 | 5% | short code 12, favourite |
| Sweet Lassi | Drinks | ₹60 | 5% | short code 21 |
| Masala Dosa | Mains | ₹105 | 5% | |
| Cold Coffee | Drinks | ₹99 | 18% | |
| Pizza | Pizza | Regular ₹200 / Large ₹350 | 5% | add-on groups Crust (Min 1, Max 1: Thin ₹0, Cheese burst +₹50, on Large +₹80) and Toppings (Min 0, Max 3: Olives +₹20, Corn +₹20, Onion +₹20, Paneer +₹30); **Buy 1 Get 1** ticked |
| Beer | Bar | ₹250 | 0% | **Outside GST (alcohol, state VAT)** ticked |
| Breakfast Poha | Breakfast | ₹50 | 5% | category serving hours 7–11 am |

Test Dairy menu: Paneer ₹400 per kg (**Sold by** **Per kg**), Chaas ₹40 per litre (**Per litre**), Milk packet ₹30 (piece). Stock items: Paneer 10 kg, Milk 20 l.

### 0.4 Devices

- Desktop or laptop: Chrome, 1366×768 or larger, USB keyboard.
- Phone: Android with Chrome, and the AllInOne POS Android app.
- Tablet or TV: for the kitchen screen and token screen.
- Printer: one 58 mm or 80 mm thermal printer (Bluetooth or USB). If none, use the browser print window and "Save as PDF".
- Optional: a Windows PC with the Shop PC edition installed.

### 0.5 General rules for every test

- After each money test, open the bill print and check that the numbers match the screen.
- Use a fresh order for each test unless the test says to reuse one.
- Note the business day starts at 4 AM: orders after midnight count for the evening's day.

---

## 1. Sign-in, sign-up and account security (AUTH)

**AUTH-01 Sign in with the right password**
Role: Owner. Pre: account exists.
1. Open the site. Tap **Login** (top right of the front page).
2. Type the email and password. Tap **Sign in**.
Expected: the owner's start page opens. The menu shows POS, Orders ▾, Kitchen ▾, Menu & stock ▾, Reports ▾, Admin ▾ (only features the business has).

**AUTH-02 Wrong password (neg)**
1. Type a wrong password. Tap **Sign in**.
Expected: an error message; no sign-in. The password box keeps the email.

**AUTH-03 Lock after 5 wrong tries (neg)**
1. Type a wrong password 5 times.
Expected: "Too many wrong tries. Try again in mm:ss …" with a live countdown. The right password is also refused until 00:00.

**AUTH-04 Owner unlocks a staff sign-in**
Pre: cashier locked (AUTH-03 on the cashier).
1. Owner: Admin ▾ → Staff. Tap **Unlock** on the cashier.
2. Cashier: sign in again with the right password while the countdown still runs.
Expected: "Sign-in unlocked for …" for the owner; the cashier signs in at once.

**AUTH-05 Platform unlocks a locked owner**
Pre: owner locked.
1. Platform: Businesses → **More** → **Unlock owner sign-in**.
2. Owner signs in.
Expected: sign-in works at once. The business Activity log shows the unlock.

**AUTH-06 Disabled staff or business (neg)**
1. Owner disables the cashier (Staff → **Disable**). Cashier signs in with the right password.
2. Platform disables the business. Owner signs in with the right password.
Expected: 1 shows "This account is switched off". 2 shows "This business is switched off" with the support phone. Old bills keep the cashier's name.

**AUTH-07 Self sign-up with a 30-day trial**
Role: visitor.
1. Front page → **Start free trial**.
2. Fill **Business name**, **Your name**, **Email (you sign in with it)**, **Mobile number**, **Password**. Tap **Start free trial**.
Expected: "Setting up your business…", then the owner is signed in. Admin ▾ → Subscription shows **Free trial** ending in 30 days.

**AUTH-08 Sign-up checks (neg)**
1. Leave each field empty in turn and submit.
2. Use a password `abc12345` (no capital or symbol).
3. Use an email that already exists.
Expected: each is refused with a clear message; no business is made.

**AUTH-09 Authenticator 2-step sign-in**
Role: Owner.
1. Admin ▾ → Security → **Authenticator app (2-step sign-in)**. Scan the QR in Google Authenticator. Type the 6-digit code.
2. Print or note the 10 backup codes.
3. Sign out. Sign in with password, then type the app code in **Code from your authenticator app**.
Expected: sign-in works. Security shows "On. Backup codes left: 10". The app entry is named **AllInOne POS**.

**AUTH-10 Backup code works once (neg on reuse)**
1. Sign in using one backup code instead of the app code.
2. Sign out and try the same backup code again.
Expected: first works and the count drops to 9. Second is refused.

**AUTH-11 Wrong or old 2-step code (neg)**
1. Type `000000` or a code from 2 minutes ago.
Expected: refused; you stay on the code page.

**AUTH-12 Change password signs out other devices**
Pre: owner signed in on phone and desktop.
1. Desktop: Security → **Change password**. Type current, new, and **Type the new password again**.
Expected: "Password changed. Other devices are signed out." The phone goes back to sign-in on its next action. Desktop stays signed in.

**AUTH-13 Change password checks (neg)**
1. Wrong current password. 2. New passwords differ. 3. Weak new password.
Expected: 1 refused. 2 "The two new passwords are not the same". 3 refused with the rule.

**AUTH-14 Forgot password (owner)**
1. Sign-in page → **Forgot password?**. Follow the steps.
Expected: the owner can set a new password; the old one no longer works.

**AUTH-15 Staff password reset by owner**
1. Owner: Staff → **Reset password** on the waiter. Type a new password.
Expected: "Password changed." The waiter signs in with the new password only.

**AUTH-16 Role menus**
Sign in as each role.
Expected: Manager: POS, Orders ▾, Kitchen ▾, Menu & stock ▾, Reports ▾, and no Activity log. Cashier: POS, Orders ▾, Stock. Waiter: POS, Reservations. Kitchen: Kitchen ▾, Stock.

**AUTH-17 Page address a role may not open (neg)**
1. Signed in as waiter, type `/admin/staff`, `/reports/day`, `/admin/settings` in the address bar.
2. Signed in as kitchen, type `/pos`.
Expected: the page does not open for that role (start page or a not-allowed message). No data shows.

---

## 2. Platform owner (PLT)

Role for all: platform account (Telegram code or authenticator after the password).

**PLT-01 Platform sign-in second step**
1. Sign in with the platform email and password.
Expected: "Enter the code" page; a 6-digit code arrives on Telegram (5 minutes, 5 tries). A wrong code shows "The code is wrong or has expired."

**PLT-02 Add business per outlet type**
1. Businesses → **Add business**. Choose **Outlet type** Bakery.
2. Check the ticked features. Untick and tick one, see **Custom**.
3. Fill business and outlet name, owner name, email, password. Save.
Expected: the business appears with Outlet type Bakery and 10 tables only if Tables is ticked. The owner can sign in.

**PLT-03 Feature rules in the form**
1. In Add business or **Features**, tick **QR ordering** with Tables unticked.
2. Untick **Stock**.
Expected: 1 also ticks Tables. 2 also unticks Recipes.

**PLT-04 Switch a feature off and on**
Pre: Test Thali House has reservations with bookings.
1. **Features** → untick Reservations → **Save features**.
2. As the owner, open menus and type `/reservations`.
3. Tick it again and save.
Expected: 2 shows no Reservations menu; the page says "Reservations is not in your plan. Ask your provider to switch it on." 3 brings back the old bookings.

**PLT-05 Demo data only for an empty business**
1. Open **More** on a business with no orders → **Demo data**.
2. Open **More** on a business with orders.
Expected: 1 fills a menu fitting the type and three orders of today (two paid, one billed). 2 has no Demo data entry.

**PLT-06 Support login**
Pre: business has **Allow support access** ticked.
1. **More** → **Support login** → **Open as support**.
2. Look at every screen. Try to take a payment, void a bill, change a password.
3. Tap **End support session**.
Expected: red banner "Support session: every change is logged. Payments, refunds, voids and password changes are blocked." Menus match that business's owner exactly. Blocked actions are refused. The owner's Activity log shows support rows in yellow with a *Support* badge.

**PLT-07 Support refused by the business (neg)**
1. Owner unticks **Allow support access** in Settings.
2. Platform tries **Support login**.
Expected: "This business has turned off support access."

**PLT-08 Support session ends after 2 hours**
1. Open a support session and wait 2 hours (or change the clock on a test server).
Expected: the session ends; you must sign in again.

**PLT-09 Disable business with confirm**
1. **More** → **Disable** (red, last). Cancel the confirm. Then confirm.
Expected: Cancel changes nothing. Confirm names the business, then its staff cannot sign in (AUTH-06).

**PLT-10 Activity log of one business**
1. **More** → **Activity log**.
Expected: read-only list, same as the owner's.

**PLT-11 Subscription settings**
1. **More** → **Subscription**: set plan, paid-until date, grace days, **Never stop automatically**, price tier.
Expected: the business list shows the new state. Empty paid-until = free use.

**PLT-12 Confirm and reject a UPI claim**
Pre: owner tapped **I have paid** (SUB-02).
1. **More** → **Payment** → **Reject** the claim.
2. Make another claim, then **Confirm** it.
Expected: Reject restores the old paid-until date. Confirm keeps the new date.

**PLT-13 Shop PC licences**
1. **Licences**: issue a licence for a device code, renew it, stop it.
2. Tap **Day code** on a live licence.
Expected: each action shows on the list. Day code shows "Today's code for PC …". The button is off for a stopped licence.

**PLT-14 Support details**
1. **Support details**: change phone, WhatsApp, email, hours. Set **Subscription UPI settings** (UPI ID, payee name, grace days).
Expected: owners see the new details on About/Help. The subscription QR uses the new UPI ID.

**PLT-15 Diagnostics**
1. Open **Diagnostics**.
Expected: the page loads with server health and businesses; no error.

**PLT-16 Owner cannot reach platform pages (neg)**
1. As an owner, type `/platform`, `/platform/licences`.
Expected: refused; no platform data.

---

## 3. Subscription (SUB)

**SUB-01 See the plan**
Role: Owner. 1. Admin ▾ → Subscription.
Expected: **Subscription and payment** with **Current plan**, **Price tier**, **Paid until**, **Days left**, **Status**. Hidden for cashier and waiter.

**SUB-02 Pay by UPI**
1. **Choose plan** → Monthly. Check the QR amount: ₹500 (full restaurant) or ₹300 (shop tier). Yearly: ₹5,000 or ₹3,000.
2. Tap **I have paid ₹…** and confirm "Did you pay … to …?".
Expected: paid-until moves forward at once. Platform gets a Telegram. The UPI note reads `AIO<id> monthly`.

**SUB-03 Overdue and stopped**
Pre: platform sets paid-until to yesterday, grace 10 days.
1. Owner opens POS.
2. Platform sets paid-until to 11 days ago.
3. Owner tries to place an order.
Expected: 1 shows "Payment is due. New orders stop on …" with **Pay now**. 3 refuses new orders; old data and Subscription stay open. Sign-in still works.

**SUB-04 Never stop automatically**
1. Platform ticks **Never stop automatically** for an overdue business past grace.
Expected: the business stays overdue and can still take orders.

**SUB-05 Shop PC has no Subscription page**
Expected: on a Shop PC install, Admin ▾ has no Subscription.

---

## 4. Owner admin (ADM)

**ADM-01 Setup checklist**
Role: Owner, new business. 1. Admin ▾ → Setup.
Expected: steps tick themselves as you finish them. A dairy (no tables) has no Tables or QR ordering step, and progress counts only the steps shown.

**ADM-02 Store details**
1. Admin ▾ → Store: business and outlet name, address, phone, GSTIN, FSSAI, logo, 2 header lines, receipt footer. **Save**.
2. Print a bill.
Expected: all details print on the bill.

**ADM-03 Store field checks (neg)**
1. Type a third header line, or a line longer than 48 characters.
2. Type a GSTIN with 14 characters.
Expected: refused with a message; nothing saved.

**ADM-04 Billing settings save**
1. Admin ▾ → Billing settings: Tax mode, **Prices include GST**, **Bill prefix** INV, UPI ID and name, Paper width, **Bill and KOT language**, **Print the logo on bills**, **Print a QR for the bill on WhatsApp**, small change limit.
Expected: each saves and shows on the next bill.

**ADM-05 Bill prefix checks (neg)**
1. Type prefix `ABCD` (4 letters), `1A`, empty.
Expected: only 1–3 letters are accepted.

**ADM-06 Specified premises only with Regular GST**
1. Choose Regular GST, tick **Specified premises**. Add a new dish.
2. Switch to Composition.
Expected: 1 the new dish starts at 18%; GST bills carry the hotel note. 2 the box disappears and is switched off.

**ADM-07 Small change limit (neg)**
1. Type 21, then -1.
Expected: only 0–20 is accepted (default 5).

**ADM-08 Cashier discount limit**
1. Billing settings → **Cashier discount limit**: type 10. Save.
2. Type 101 and save.
Expected: 1 "Discount limit saved." 2 "Enter 0 to 100, or leave it empty for no limit."

**ADM-09 Reprint PIN rule**
1. Billing settings → **Manager PIN** card: untick "Cashiers need a manager PIN to print a bill again".
2. Cashier reprints a bill.
Expected: no PIN asked. Tick it again: PIN is asked.

**ADM-10 Settings: order types**
1. Admin ▾ → Settings → **Order types**: untick **Takeaway orders**; set **POS starts with** Dine-in.
Expected: the POS offers only Dine-in. Unticking both is refused.

**ADM-11 Customer name for takeaway**
1. Set customer name to required. On the POS place a takeaway with no name.
Expected: refused until the name is typed.

**ADM-12 Pay first setting**
1. Tick **Open the bill right after Place order (pay first)**. Place a takeaway order.
Expected: the bill window opens at once. A simple counter shop never shows this setting (its bill always opens).

**ADM-13 Tokens and business day**
1. **First token of the day** 101; **New day starts at (hour 0–23)** 4.
2. Place the first order of a new day.
Expected: token 101. A business without tokens shows the section as Business day without the first token box.

**ADM-14 Kitchen late and ready token minutes (neg on range)**
1. **Kitchen: late after (minutes)** 0, 121, 15. **Show ready tokens for (minutes)** 0, 241, 15.
Expected: only 1–120 and 1–240 save.

**ADM-15 Quick amounts for kg and litre**
1. Type `5, 150, 100, 1000` in **Quick amounts for kg**. Save.
2. Type `0`, `100001`, `abc`, nine numbers, `100, 100`.
Expected: 1 saves sorted as 5, 100, 150, 1000. 2 each refused ("Enter whole numbers between 1 and 100000, separated by commas."). Blank = 250, 500, 1000.

**ADM-16 Delivery orders and charges**
1. Tick **Delivery orders**. **Packing charge per takeaway or delivery order** 20. **Delivery charge per delivery order** 40.
2. Type packing 501, delivery 1001.
Expected: 1 saves. 2 refused (packing up to ₹500, delivery up to ₹1000).

**ADM-17 Open item highest price**
1. **Highest price of one open item (₹)** 500. Save. Then 100001.
Expected: 500 saves; 100001 refused.

**ADM-18 Touch size and photos**
1. **Touch size on the POS and kitchen screens** → Large. **Show photos on the POS** off.
Expected: POS tiles and kitchen buttons are bigger; tiles show no photos.

**ADM-19 Staff add and roles**
1. Staff → **Add staff** for each role.
2. Add a second user with an email already used.
Expected: 1 each can sign in. 2 refused.

**ADM-20 Manager PIN checks (neg)**
1. **Set PIN** with 3 digits, 7 digits, letters.
Expected: only 4–6 digits are accepted.

**ADM-21 Activity log**
Role: Owner.
1. Change a dish price from 180 to 190.
2. Admin ▾ → Activity log. Use **Type** to filter menu items.
Expected: a row with when, who (staff email), what (*Changed · Menu item #…*) and details (*Price: 180 → 190*). Manager cannot see Activity log.

**ADM-22 Licence menu on the cloud**
Expected: on the cloud site Admin ▾ has no Licence; `/admin/licence` opens the start page.

---

## 5. Menu (MENU)

Role: Owner unless said.

**MENU-01 Add category and dish**
1. Menu & stock ▾ → Menu → **Add category** "Starters".
2. Add item Paneer Tikka, ₹180, 5%, veg, Starters. Save.
Expected: it shows on the Menu page and on the POS under Starters.

**MENU-02 Dish checks (neg)**
1. Save a dish with no name, no category, price 0 or negative, price with letters.
2. Add a dish before any category exists.
Expected: each refused; 2 says "Add a category first."

**MENU-03 Available switch**
1. Turn **Available** off on Sweet Lassi.
Expected: it disappears from POS and QR menu. On again: it is back.

**MENU-04 Category serving hours**
1. Set Breakfast hours 7–11 am. Open POS at 12 pm.
Expected: Breakfast Poha is hidden. At 8 am it shows.

**MENU-05 Sizes and extras**
1. **More** → **Sizes & extras** on Pizza: Regular ₹200, Large ₹350; extra cheese +₹30.
2. On the POS tap Pizza.
Expected: a chooser opens; the line price follows the size and extras.

**MENU-06 Add-on groups**
1. **Manage add-on groups**: Crust (Min 1, Max 1), Toppings (Min 0, Max 3) with size prices. Tick both on Pizza.
2. POS: tap Pizza Large. Try **Add** with no crust. Pick Cheese burst, tick 4 toppings.
Expected: **Add** stays off until a crust is chosen. A fourth topping cannot be ticked. Cheese burst on Large costs +₹80. KOT and bill show "Crust: Cheese burst, Toppings: …".

**MENU-07 Delete add-on group**
1. Delete Toppings.
Expected: it asks first and says how many dishes use it. Past bills keep their text and prices.

**MENU-08 Combo**
1. **More** → **Combo** on a new dish "Thali combo" made of dosa + lassi.
Expected: the combo sells as one line; stock (if recipes) follows its parts.

**MENU-09 Kitchen stations**
1. Make stations Tandoor and Chinese. Put Paneer Tikka on Tandoor.
2. Place an order with Paneer Tikka and Masala Dosa. Print KOT.
Expected: each station gets its own KOT with only its dishes.

**MENU-10 Short codes**
1. Set code `12` on Paneer Tikka. Try code `12` on Lassi too.
2. Type `cpd` as a code.
3. **Give numbers to items without a code**.
Expected: 1 the second use is refused (one dish per code). 2 saves as CPD. 3 numbers only dishes without a code and never changes existing ones.

**MENU-11 Short code checks (neg)**
1. Type an 11-character code, a code with a space or `#`.
Expected: refused (1–10 letters or numbers).

**MENU-12 Favourites**
Role: Owner, then Manager, then Cashier.
1. Tap the star (**Add to favourites**) on Paneer Tikka.
2. Mark 25 dishes.
3. Cashier opens the Menu page.
Expected: Paneer Tikka is first on POS **All** and a **★ Favourites** chip shows. The 25th shows "You can have up to 24 favourite dishes. Remove one first." Cashier cannot star.

**MENU-13 Photos: upload, find, paste**
1. Item dialog → **Upload photo** from the phone camera.
2. **Find photo** (when Pixabay is set up). Pick one.
3. Copy an image and press Ctrl+V in the dialog. Drag a file onto the photo box.
4. **Remove photo**.
Expected: the photo shows on Menu, POS tiles and QR menu. Pixabay photos show a small credit.

**MENU-14 Photo checks (neg)**
1. Paste a web address, drop an SVG, drop a 20 MB JPEG, drop a PDF.
Expected: each refused. Only JPEG, PNG, WebP or GIF up to 15 MB are taken.

**MENU-15 Scan menu from a photo**
1. **Scan menu**. Upload a photo of a paper menu.
2. Correct one price. Save. Then repeat and cancel.
Expected: dishes and prices fill a table. Nothing is saved until you confirm.

**MENU-16 Sold by kg or litre**
Business: Test Dairy. 1. Paneer: **Sold by** **Per kg**, ₹400.
Expected: the POS asks **How much?** when Paneer is tapped (POS-20).

**MENU-17 Outside GST dish**
1. Tick **Outside GST (alcohol, state VAT)** on Beer.
Expected: the list shows an **Outside GST** tag (billing in BILL-12).

**MENU-18 Buy 1 Get 1 flag**
Role: Owner, Manager; Cashier (neg).
1. Tick **Buy 1 Get 1** on Pizza.
Expected: the list shows a **Buy 1 Get 1** tag. A cashier cannot change it.

**MENU-19 Delete a dish**
1. **More** → **Delete** on a dish already sold.
Expected: "Past orders and bills keep this item. It only leaves the menu." Old bills still print its name.

**MENU-20 Search and filter**
Expected: the search box and category filter find dishes quickly; a long name wraps cleanly on a phone.

---

## 6. Tables and Table view (TBL)

**TBL-01 Add, edit, not in use, delete**
Role: Owner.
1. Menu & stock ▾ → Tables → **Add table** "Garden 2", **Floor or section** "Garden".
2. Delete a table never used.
3. Delete a table that had an order.
Expected: 2 deleted. 3 "This table has orders, so it cannot be deleted. Mark it not in use instead." **Not in use** hides it from the POS grid.

**TBL-02 Table checks (neg)**
1. Save a table with no number. Use a section name over 40 letters. Use a number that already exists.
Expected: "Enter a table number." and other refusals.

**TBL-03 Table view groups and colours**
Role: Cashier.
1. Open **Table view**.
Expected: tables grouped by section; tables with no section under **Other tables**. Colours Free, Running (minutes and amount so far), Bill printed, Paid.

**TBL-04 Table view icons**
1. On a running table tap the eye, print and cash register icons. On a paid table tap **Customer left**.
2. Sign in as waiter and open Table view.
Expected: 1 each icon does its job. 2 waiter gets only the eye.

**TBL-05 Refresh, Pick up, Add table**
Expected: **Refresh** reloads; tables also change by themselves when an order changes on another device. **Pick up** opens the POS for takeaway. Only owner and manager get **Add table**.

**TBL-06 Table QR codes**
1. Tables → **QR codes** → **Print**.
2. **New code** on table 5 and confirm.
Expected: one QR per table. After New code, the old QR shows "This QR code is not in use. Please ask the staff."

---

## 7. POS ordering (POS)

**POS-01 Dine-in order**
Role: Cashier. Business: Test Thali House.
1. Order type **Dine-in**. Tap the **Table** button and choose table 3.
2. Add Paneer Tikka ×2 and Sweet Lassi ×1. Add the note "less spicy" to the tikka.
3. Tap **Place order**.
Expected: a token number shows. The kitchen screen shows the ticket with the note at once. The grid shows table 3 as occupied with the token and minutes.

**POS-02 Empty order (neg)**
1. Tap **Place order** with no dishes.
Expected: nothing is placed; a message says to add a dish.

**POS-03 Double tap on Place order (neg)**
1. Add a dish. Tap **Place order** twice very fast.
Expected: exactly one order and one token.

**POS-04 Quantity limit (neg)**
1. Type quantity 1000 on a line (above the Settings quantity limit).
Expected: refused or capped with a message.

**POS-05 Running tab on the same table**
1. Choose table 3 again (it has an open token).
2. Add Masala Dosa. **Place order**.
Expected: "Table 3 has token … open. New items are added to it." The kitchen gets a new round on the same token (KOT …-2).

**POS-06 New items after the bill is printed**
Pre: table 3 bill printed, unpaid.
1. Add Cold Coffee to table 3. Place.
Expected: same token and same bill; the bill total is worked out again. Print it again before payment.

**POS-07 New items after part payment (neg)**
Pre: table 3 bill has a payment.
1. Try to add a dish to table 3.
Expected: refused; a new order is needed ("Take payment or void the bill" / "already paid" message).

**POS-08 Takeaway order**
1. **Takeaway**, customer name "Ravi", add dishes, place.
Expected: a token; the token screen shows it when the kitchen marks it ready.

**POS-09 Delivery order**
Pre: **Delivery orders** on.
1. Choose **Delivery** (F4 until chosen). Type **Mobile (10 digits)** 9876543210, name, **Delivery address** "12 MG Road, Anand". Add dishes. Place.
2. Next delivery order for the same mobile.
Expected: 1 KOT and bill show the address; bill shows the mobile. 2 the last address fills in by itself.

**POS-10 Delivery checks (neg)**
1. Mobile 98765 4321 (9 digits), 5876543210 (starts with 5), letters.
2. Address "abc" (under 5 characters), or over 300.
3. Try to choose a table.
4. Owner turns **Delivery orders** off; cashier tries Delivery.
Expected: "Enter the customer's 10-digit mobile number for a delivery order.", "Enter the delivery address (5 to 300 characters).", "A delivery order has no table. Choose Dine-in for a table.", "Delivery orders are turned off for this outlet." Mobile with +91, 91 or leading 0 is cleaned and accepted.

**POS-11 Hold and resume**
1. Add 2 dishes. Press **Hold** (or F7).
2. Start another order. Open **Held (1)** → **Resume**.
3. **Remove** a held order.
Expected: "Order put on hold." The POS is cleared. On resume the order already on the POS is held first; "Held order is back." Remove deletes it.

**POS-12 Hold limits (neg)**
1. Hold 21 orders.
2. Try to hold an order already sent to the kitchen, or a new round on a running table.
3. Hold an order, mark one of its dishes not available, resume.
Expected: 1 "You can hold at most 20 orders. Resume or remove one first." 2 not allowed. 3 the gone dish is left out and named; prices come from today's menu. Held orders stay on that device only.

**POS-13 Open item**
Role: Cashier, then Owner.
1. Tap **Open item**. Type "Cake decoration", ₹150, qty 1. **Add**.
2. Place the order.
Expected: cashier gets **Manager PIN for the open item** the first time in the order; owner and manager do not. KOT and bill print the typed name.

**POS-14 Open item checks (neg)**
1. Price above the highest open item price (₹500 from ADM-17).
2. Empty name, price 0.
3. Waiter looks for the button.
4. Cashier adds an open item while offline.
Expected: 1–2 refused. 3 no button. 4 "An open item added by a cashier needs the server. Try again when the connection is back."

**POS-15 Short code entry**
1. In **Short code** type `12`, Enter. Then `3*21`, Enter.
2. Type `999`, Enter.
Expected: 1 Paneer Tikka ×1, then Sweet Lassi ×3. 2 "No dish with code 999", nothing added. Small letters work.

**POS-16 Short code limits (neg)**
1. `0*12`, `100*12`.
Expected: refused (1 to 99).

**POS-17 Favourites on the POS**
Expected: starred dishes first under **All** and in search; **★ Favourites** chip only when at least one favourite exists.

**POS-18 KOT & bill**
Role: Cashier.
1. Add dishes. Tap **KOT & bill** (or F9).
Expected: KOT goes to the kitchen; an unpaid bill is made with no discount and prints (print window or direct printer). In the print window the KOT comes first, then the bill on its own page.

**POS-19 Bill only (no KOT)**
1. Add dishes. Tap **Bill only (no KOT)** (or Shift+F9), with auto-print KOT on.
Expected: no KOT prints. The kitchen screen still shows the order. **Print KOT** still works later. Waiters do not see the button or key.

**POS-20 Sold by weight: How much?**
Business: Test Dairy.
1. Tap Paneer. Tap **250 g**. Tap Paneer again, type 375, **Add**.
2. Tap Chaas, tap **500 ml**.
3. Tap Paneer, press **Esc**.
Expected: lines "Paneer (250 g)" ₹100.00, "Paneer (375 g)" ₹150.00, "Chaas (500 ml)" ₹20.00. Esc or **Cancel** adds nothing. Owner's quick amounts replace 250/500/1000.

**POS-21 How much? checks (neg)**
1. Type 0, -5, letters.
Expected: refused; nothing added.

**POS-22 Simple counter flow**
Business: Test Bakery.
1. Tap 2 items. **Place order**.
Expected: no table and no name asked; the bill opens at once. After full payment with no kitchen screen or tokens the order is **Completed** and stock is taken.

**POS-23 Waiter limits**
Role: Waiter.
Expected: only **Place order**; no **KOT & bill**, **Bill only**, **Open item**, F9, Shift+F9, F10.

**POS-24 Edit or cancel before cooking**
1. Place an order. Open it on Orders → **Edit**, change a quantity.
2. **Cancel order** with a reason.
3. Kitchen taps **Start**. Try to cancel.
Expected: 1–2 work (a reason is needed). 3 refused after cooking starts.

**POS-25 Move, merge, split**
1. Move table 3 to table 7 (**Move table**).
2. Merge table 7 into table 8 (**Merge**).
3. **Split** one dish off.
Expected: 1 the order moves. 2 "Token … merged into token …", one bill. 3 "Split off as token …. Bill it from this list." Without the Tables feature: "Tables is not in your plan. Ask your provider to switch it on." Delivery orders offer none of these.

**POS-26 Split with nothing chosen (neg)**
Expected: "Choose at least one item to split off."

**POS-27 Pay first counter with big token**
Business: Test Counter.
1. Place a takeaway order.
Expected: the bill window opens. The paid bill prints a big **TOKEN**. The order stays open for the kitchen until Ready and Handed over.

---

## 8. Keyboard shortcuts (KEY)

Device: desktop with keyboard. Role: Cashier.

**KEY-01 POS keys**
Do each and check: F2 or `/` → Short code box. F3 or Ctrl+F → search. Down arrow from search → tiles; arrows move; Enter adds; Esc goes back. Alt+1…Alt+9 categories, Alt+0 All. F4 switches Dine-in/Takeaway(/Delivery). F6, type `3`, Enter → table 3 (unknown number: "No table …"). Ctrl+Up/Down picks a line (green outline). `+`/`-` change quantity. Delete removes. N adds a note. F7 holds. F8 or Ctrl+Enter places. F9 or Ctrl+Shift+Enter places and prints bill. Shift+F9 bill only. F10 or Ctrl+B opens the bill. F1 or `?` shows the list.
Expected: each key does exactly what its button does.

**KEY-02 Keys do nothing while typing (neg)**
1. Type `+`, `-`, `n` and press Delete inside the search box and the note box.
Expected: they type text; no line changes.

**KEY-03 Window keys**
Expected: Enter presses the main button; Esc closes without change; in the size window 1–9 pick a size and Space ticks an add-on; in How much? Alt+1…Alt+8 pick a quick amount.

**KEY-04 Bill window keys**
Expected: D opens discount; Enter makes the bill, then records payment; C/U pick method; Shift+C/Shift+U pay the whole amount; digits start cash received; P prints (reprint asks PIN); W WhatsApp; Esc closes.

**KEY-05 Orders page keys**
Expected: Down from search picks the first order; Up/Down move; Enter or B opens the bill; H marks Food delivered or Handed over only where that button shows.

**KEY-06 Page keys and role rules**
1. Alt+P, Alt+O, Alt+K, Alt+R as cashier and as manager.
Expected: cashier: Alt+R does nothing; Alt+K only with the kitchen screen feature. Waiter gets no bill keys.

**KEY-07 Shortcut hints**
1. F1 → untick **Show shortcut hints on this device**.
Expected: small key hints (*Place order F8*) disappear on this device only. On by default on a PC, off on phones.

**KEY-08 A whole day without the mouse (KEY3)**
Put the mouse away. 1. Sign in with Tab and Enter. 2. Ctrl+K, type `products` (or `menu`), Enter. 3. Alt+N, fill the boxes with Tab, Ctrl+S. 4. Down to the list, Edit a row with Enter, Esc. 5. Alt+M, arrows, Enter on another page. 6. Make a bill and take the cash. 7. Ctrl+K, `sign out`, Enter.
Expected: every step works. You always see where you are (green outline). After a window closes the cursor is back on the button that opened it.

**KEY-09 Page keys that must do nothing (neg)**
1. Type `/`, `?` and `k` in a search box. 2. Ctrl+K while a window is open. 3. Ctrl+S on a window with an empty name. 4. Ctrl+K as cashier, type `staff`.
Expected: 1 they are typed. 2 nothing opens. 3 the same message as the Save button, nothing saved, no browser *Save page* window. 4 "No page has this name."

**KEY-10 Grocery counter: quantity and payment with one key (KEY4)**
1. Type `amul`, press Right twice, Enter. 2. With the scan box empty press Right, then Left. 3. Press Left until 1 is left, then once more. 4. F2, Shift+U. 5. Hold two bills, F8, Down, Enter.
Expected: 1 the row shows 3 and the amount, and 3 are added. 2 one more, one less on the marked line. 3 it stays at 1 and says to press Delete. 4 the bill is saved as paid by UPI. 5 the second bill opens.

**KEY-11 Grocery counter: payment and paid bill with the keys, and sizes (GROCUI7)**
1. On a laptop scan an item, F2, Shift+3, Enter. 2. F9. 3. Shift+F9, type a mobile number, Enter. 4. Esc, then scan the next item. 5. Drag the grey line beside the amount to the left, reload the page, then double-click the line.
Expected: 1 the third amount is taken and the change shows. After Enter the paid bill shows its buttons and the mobile number box without scrolling. 2 it prints. 3 WhatsApp opens with the bill. 4 the paid bill becomes one line with Print bill, Send bill and Next customer. 5 the right side gets wider, stays so after the reload, and goes back to the usual size.

**PHN-01 Grocery lists on a phone (PHONE1)**
1. On a phone open Khata, Grocery stock, Product offers, Grocery discounts and Supplier bills. 2. In Khata tap **Take payment** on a customer.
Expected: every entry is a card with its name on top, each value with its label, and all buttons in the card. Nothing has to be moved sideways. 2 the payment window opens. On a PC the same pages are still tables.

**HLP-01 Ask the Help box (HELP1)**
1. Press **Alt+H** on the Orders page. 2. Type `bill chhapatu nathi`, press **Enter**. 3. Tap **Open Printer**. 4. Press **Alt+H** again. 5. Press **Esc**.
Expected: 1 Help opens on the right with six questions of this page. 2 short steps with the names of the buttons in bold; the last one starts with "You see:". 3 the page opens. 4 the same steps are there again. 5 Help closes and the cursor is back where it was.

**HLP-02 Something Help does not know**
1. Type `cricket score`. 2. Look at the buttons. 3. Do it again on a phone, and on a shop PC without internet.
Expected: 1 "I have no answer to this yet." 2 **Ask us on WhatsApp** opens a message with only the question, the page and the version. 3 on the phone Help fills the screen; without internet only the phone number shows.

**HLP-03 Only your own answers**
1. Sign in as a waiter of a restaurant and type `add staff`. 2. Sign in at a grocery counter as a cashier and type `move table`.
Expected: 1 no steps for the staff page. 2 nothing about tables or the kitchen.

**HLP-04 The AI helper picks an answer (HELP2, only where it is switched on)**
1. Platform login → **Questions without an answer** → **AI helper of the website**: tap **Test**, switch it on, **Save**. 2. In a shop press **Alt+H**, type `chef gets no paper from the machine`, press **Enter**. 3. Type `who won the match yesterday`, press **Enter**. 4. Switch the internet off and ask again.
Expected: 1 "It works". 2 our own steps for the kitchen ticket, or a short question back with buttons; under the steps "The AI helper chose this answer". 3 "I have no answer to this yet." 4 the usual list, no error message.

**HLP-05 Help with AI on a shop PC (HELP2, only when it is released)**
1. Install the Shop PC on a PC with 8 GB: look at the tick on the page before **Install**. 2. **Admin ▾ → Licence → Help with AI** while it downloads: pull the network cable, put it in again. 3. When it is ready, pull the cable and ask a whole sentence. 4. Make bills on another till while someone asks. 5. **Remove from this PC**.
Expected: 1 the size is in the text. 2 billing goes on, the download goes on where it stopped. 3 an answer without internet. 4 bills are as fast as before; the question may show the usual list instead. 5 the disk space is back.

**HLP-06 Look up an order and a bill (HELP3)**
1. Place an order, cancel it with the reason "Guest left". Press **Alt+H**, type `why was order <token> not taken`, press **Enter**. 2. Make a bill with 5% discount on another order. Ask `is bill <number> paid`, record the payment, ask again. 3. Ask `who gave this discount`, tap the bill. 4. Ask `order 999`. 5. Ask the first question again as a waiter.
Expected: 1 the time, the reason and who cancelled it. 2 "Not paid yet" with the amount, then "Paid" with the way of payment and the name. 3 a list of the bills with a discount, then the name, rupees and percent. 4 no such order today, and the last number. 5 the reason, but not who cancelled it.

**HLP-07 Look up at the grocery counter (HELP3)**
1. Hold two bills. Ask `which bills are on hold`, tap one. 2. Ask `price of <one word that is in two products>`. 3. Ask `how much <product> is left` as the owner, then as a cashier. 4. Take an item off a bill, then ask `who removed the item` as the owner.
Expected: 1 both bills with their names and amounts, then the products of the one. 2 a list of both; nothing is chosen for you. 3 the quantity; the cashier is told to ask the owner or the manager. 4 the product, the name and the time.

**HLP-08 Change an order from Help and undo it (HELP4)**
1. Place an order on a table. Press **Alt+H**, type `cancel order <token>`, press **Enter**, then **Enter** once more. 2. Open the card again, choose a reason, press **Yes, do it**; look at the kitchen screen and the Tables page. 3. Press **Undo**, then **Yes, do it**. 4. Cancel it again, place another order on the same table, then undo. 5. Open the card for `change quantity of <dish> in order <token> to 3` and change the same order on another screen before you press Yes. 6. Make the bill, then type `cancel order <token>`.
Expected: 1 the card shows now and after; the second Enter only goes back. 2 cancelled, the kitchen sees it, the table is free. 3 the order, its table and its total are as before, and the dishes are on the kitchen screen again. 4 Help asks for another table. 5 nothing is done and the card is shown new. 6 Help says that the bill is made and what to do instead.

**HLP-09 Prices, stock and bills on hold from Help (HELP4)**
1. Type `change the price of <dish> to 220`, Yes, look at the Menu page, then Undo. 2. Type a price ten times as high. 3. Grocery: type `set stock of <product> to 45`, Yes, sell one, then Undo. 4. As a cashier with the manager PIN switched on: `remove held bill of <name>`. 5. As a cashier type `change the price of <product> to 5`. 6. Type `cancel all orders`, `delete bill 12`, `change gst of <dish> to 5`.
Expected: 1 the new price, then the old one. 2 the card warns that it is a big step. 3 45, then the old stock minus the one that was sold. 4 the PIN is asked, also for Undo; the bill is back on hold with its products. 5 no change is offered. 6 no change is offered; the steps to do it by hand may show.

**HLP-10 Money that was typed wrong, from Help (HELP4)**
1. Pay a bill in cash. As a cashier type `bill <number> was UPI not cash`, Yes with the manager PIN; look at the bill and at the cash of the shift, then Undo. 2. Enter an expense of 500 for milk, type `milk expense was 50 not 500`, a reason, Yes, then Undo. 3. Type `delete the milk expense`. 4. Grocery: a bill with 120 cash and 80 UPI, type `bill <number> was UPI not cash`. 5. Grocery: `take 200 out of the drawer for milk`, Yes, look at the shift report, Undo. 6. Grocery as the owner: `take back khata payment of <name>` and `cancel supplier bill <number>`; then try both as a cashier. 7. Type `how do I change cash to UPI`.
Expected: 1 UPI and less cash in the drawer, then as before; the PIN is asked both times. 2 50, then 500 again; every line is in the list of expenses. 3, 4 and 6 the card says that there is no Undo. 5 both lines are in the shift report. 6 a cashier is not offered them. 7 the steps show, no change is offered.

**HLP-11 The list of changes (HELP4)**
1. After the tests above open Help and press **Changes made here** as the owner, then as a cashier. 2. Open **Activity log** and choose the type **Help change**.
Expected: 1 the owner sees every change and every undo with name and time; a cashier only their own. Undone lines have no **Undo** button. 2 the same changes, now and after.

**HLP-12 Commands (HELP5)**
1. Press **Alt+H**, type `/`. 2. Type `/can`, press **Enter**. 3. Type the token of an open order, press **Enter**, then **No**. 4. Clear the box and type `can`; press **Up**, then **Down**, then **Esc** twice. 5. Type `/xyz`. 6. Type `/open` and press **Enter**. 7. On a phone tap **Help**, then **Commands: type /**, then **sold out**. 8. Do step 1 as a waiter, at a grocery counter and on the kitchen screen. 9. Change the language to Gujarati and type `/bhav`.
Expected: 1 the list of commands opens above the box. 2 "cancel order: " stays in the box and the grey words say "order number, like 45, or table 5". 3 the same card as for `cancel order 45`; nothing is changed. 4 the commands stand above and the questions below; Up goes into the commands, Down comes back; the first Esc closes only the list, the second closes Help. 5 a line says that no command starts like that. 6 the open orders at once. 7 "sold out: " in the box and the keyboard stays open. 8 the waiter has no command for bills, prices or cancelling; the grocery counter none for tables or orders; the kitchen only looks things up. 9 the commands about prices, with Gujarati names.

**HLP-13 Feedback (HELP5)**
1. Press **Alt+H**, type `problem: the bill print is too small`, press **Enter**, then **Enter** once more. 2. Open the card again, choose **Idea**, change a word, press **Yes, send** twice quickly. 3. Type `bill print is too small, please repair`. 4. Type `cricket score` and tap **Send this to AllInOne POS**. 5. Type `problem: bad` and press **Yes, send**. 6. Send `problem: <b>big</b> total`. 7. Pull the network cable and send again. 8. Do step 7 on a shop PC. 9. Type `how do I report a problem`.
Expected: 1 the card shows exactly these words and **Problem**; the second Enter is **No** and nothing is sent. 2 "Thank you" with one number, and only one message arrives. 3 the same card, on top of the ready answers. 4 the card with the question and **Other**. 5 "Write at least 5 letters". 6 the signs are shown as text, here and where we read it. 7 on the website "Not sent", and the words are still there. 8 on a shop PC "Kept on this PC", and it goes out when the internet is back. 9 the steps, no card.

---

## 9. Bill and bill maths (BILL)

Role: Cashier unless said.

**BILL-01 Make a bill**
1. Open an order → **Bill & pay** (F10). Tap **Make bill**.
Expected: a numbered bill INV/26-27/000001 (next number in the series). **Print bill** prints it.

**BILL-02 Worked examples (check every number on screen and print)**

Rules in code (`BillCalculator.cs`): each line amount is rounded to paise; a discount is shared over the lines by amount; CGST = SGST = line taxable × rate ÷ 2, rounded to paise per line; the total is rounded to whole rupees (half goes up); round off = total − (taxable + CGST + SGST).

| # | Business setting | Items | Discount | Taxable | CGST | SGST | Round off | Total |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A | Regular, excl. | Paneer Tikka 2×180 (5%), Lassi 1×60 (5%) | 0 | 420.00 | 10.50 | 10.50 | 0.00 | **441** |
| B | Regular, excl. | same as A | ₹50 | 370.00 (317.14 + 52.86) | 9.25 (7.93 + 1.32) | 9.25 | +0.50 | **389** |
| C | Regular, incl. | Masala Dosa 1×105 (5%) | 0 | 100.00 | 2.50 | 2.50 | 0.00 | **105** |
| D | Regular, incl. | Cold Coffee 1×99 (18%) | 0 | 83.90 | 7.55 | 7.55 | 0.00 | **99** |
| E | Regular, excl. | Cold Coffee 1×99 (18%) | 0 | 99.00 | 8.91 | 8.91 | +0.18 | **117** |
| F | Composition | 3 × ₹33.50 | 0 | 100.50 | – | – | +0.50 | **101** |
| G | No GST | Paneer 375 g at ₹400/kg | 0 | 150.00 | – | – | 0.00 | **150** |
| H | Regular, excl. | Paneer Tikka 1×180 (5%) + Cold Coffee 1×99 (18%), takeaway with packing ₹20 | 0 | 299.00 | 4.50 + 8.91 + 1.80 = 15.21 | 15.21 | −0.42 | **329** |

Notes for B: the ₹50 is shared 42.86 on the tikka line and 7.14 on the lassi line. Notes for H: packing is taxed at the highest dish rate on the bill (18%), so packing CGST = 1.80; before rounding 299.00 + 30.42 = 329.42.

**BILL-03 Discount by amount and percent**
1. Bill A, discount 10%.
Expected: discount ₹42.00, taxable 378.00, CGST 9.45, SGST 9.45, total 397 (396.90 rounded). The print says **You saved ₹42.00**.

**BILL-04 Discount above cashier limit**
Pre: limit 10%.
1. Cashier gives 15%.
2. Manager types PIN 1234 in **Manager PIN**.
Expected: PIN is asked. With the right PIN the bill is made; the audit log notes it.

**BILL-05 Discount checks (neg)**
1. Wrong PIN 0000. 2. Discount larger than the items total. 3. Discount −10. 4. 101%.
Expected: each refused; no bill made.

**BILL-06 Invoice numbers never skip or repeat**
1. Make 3 bills. Void the second. Make a fourth.
Expected: numbers 1, 2, 3, 4 in order; the void keeps number 2 and shows as void.

**BILL-07 Two tills at once**
Devices: two desktops signed in as two cashiers.
1. Both make a bill for different orders at the same second.
Expected: two different numbers, next to each other; no duplicate.

**BILL-08 New financial year**
Pre: test server clock on 31 Mar, then 1 Apr.
Expected: 31 Mar bill INV/26-27/…; first bill on 1 Apr INV/27-28/000001.

**BILL-09 Per outlet numbers**
Expected: another outlet or business has its own series starting at 1.

**BILL-10 Tax invoice, bill of supply, no GST**
1. Print a bill in each tax mode.
Expected: Regular: **TAX INVOICE** with GSTIN, FSSAI, taxable value, CGST and SGST per rate, round off, "Computer-generated bill. No signature needed." Composition: **BILL OF SUPPLY**, no tax lines. No GST: none of these lines.

**BILL-11 Customer GST details**
1. On an unpaid bill tap **Customer GST details**. Type GSTIN, name, address. **Save GST details**.
Expected: "Customer GST details saved." The print and WhatsApp bill show **Billed to** with GSTIN and SAC 996331.

**BILL-12 Customer GST checks (neg)**
1. GSTIN with wrong length or letters in wrong places.
2. A GST bill of ₹50,000 or more without name and address; try to pay.
3. Change GST details on a paid bill.
Expected: 1 refused. 2 the form opens by itself; payment blocked until name and address are filled. 3 not allowed (make a credit note).

**BILL-13 Outside GST dishes**
Business: GST outlet.
1. Order with only Beer → bill.
2. Order with Beer and Paneer Tikka → bill.
3. Same at a No GST outlet.
Expected: 1 a plain bill with no GST and the note "Items outside GST (alcohol): no GST charged; state VAT rules apply." 2 refused: "Dishes outside GST (such as alcohol) cannot be on a GST bill with other dishes. Bill them on their own bill." 3 billed together.

**BILL-14 Buy 1 Get 1**
1. Order Pizza Regular ×3 with an extra topping each. Open the bill.
2. Tap **Buy 1 Get 1 (1 free)**. **Make bill**.
3. Order Pizza Regular ×1 + Large ×1.
Expected: 2 one Regular base price free; toppings stay charged; the bill shows "Buy 1 Get 1: -₹200.00". 3 no free piece (sizes do not pair). 4 Regular ×4 gives 2 free. No PIN needed. A discount comes off what is left.

**BILL-15 Buy 1 Get 1 left out**
1. Tap the button twice (off) before **Make bill**.
Expected: no offer on the bill.

**BILL-16 Complimentary dishes**
Role: Cashier.
1. Bill window → **Complimentary**. Tick Sweet Lassi. Reason "Birthday guest". **Make complimentary**. Type manager PIN.
2. Repeat with **Whole order** on another order.
Expected: 1 Lassi prints at 0 with "(Free)", no tax; the bill shows "Complimentary: ₹60.00 (Birthday guest)". 2 bill of 0, already paid. Kitchen, stock and item counts still count the dishes; the day report shows the complimentary value apart from sales.

**BILL-17 Complimentary checks (neg)**
1. No dish ticked. 2. Reason "ok" (2 characters) or over 100. 3. After a payment. 4. Change the order's dishes after marking free.
Expected: 1 "Choose at least one dish, or the whole order." 2 "Give a reason of 3 to 100 characters." 3 refused. 4 the free mark is taken off.

**BILL-18 Packing and delivery charges**
1. Takeaway bill: packing ₹20 shows as its own line.
2. Delivery bill: packing ₹20 and delivery ₹40.
3. Before **Make bill** type 0 in packing.
4. Dine-in bill.
5. Takeaway with a ₹50 discount.
Expected: 3 removes it for this bill. 4 no charges. 5 the discount never reduces the charges. Regular GST: charges taxed at the highest dish rate (see BILL-02 H).

**BILL-19 No service charge ever**
Expected: no setting adds a service charge; the total is items − discount + GST + round off only.

**BILL-20 Printed bill content**
Expected: **Cashier** and, for dine-in, **Waiter** names; sizes and add-ons under the dish; long names wrap with Qty/Rate/Amount on the first line; **Total qty**; one **Paid by** line per payment or **Due**; **You saved** when discounted; loyalty points when a loyalty guest. A reprint shows the same names.

**BILL-21 The items stay readable on a small laptop (BILLUI5)**
1. On a laptop, or a browser window about 700 pixels high, open a bill with 3 dishes. 2. Tap **Split bill**, 3 people, **Show shares**.
Expected: the 3 dishes with their amounts can be read in both steps; the window scrolls as a whole. It is never a thin strip with half a line.

**BILL-22 Settings changes in the activity log (ACT1)**
1. As owner change the UPI ID and the paper size in Admin → Billing settings and save. 2. Open Admin → Activity log.
Expected: the newest line says *UPI ID: old → new; Paper width: 80 → 58* and nothing else, never a block of code. The staff email is on one or two lines.

---

## 10. Payments (PAY)

**PAY-01 Exact cash with empty box**
1. Choose **Cash**. Leave **Cash received** empty. **Record payment**.
Expected: Give back ₹0.00; bill **Paid**.

**PAY-02 Note buttons and change**
1. Bill ₹105: buttons **Exact**, ₹110, ₹200, ₹500. Tap ₹200.
2. Bill ₹1,240: buttons Exact, ₹1,300, ₹1,500, ₹2,000.
Expected: 1 Give back ₹95.00. At most 4 buttons, no duplicates.

**PAY-03 Cash less than the amount (neg)**
1. Type 100 on a ₹105 bill.
Expected: "Cash received is less than the amount"; **Record payment** stays off.

**PAY-04 Paid in cash / Paid by UPI in one tap**
1. Tap **Paid by UPI ₹…** (or Shift+U).
Expected: the whole due is recorded; bill Paid.

**PAY-05 UPI QR**
Pre: UPI ID set in Billing.
1. Choose **UPI**. Scan the QR with a UPI app (do not pay, or pay ₹1 on a ₹1 test bill).
Expected: the QR has the exact amount and the shop's UPI ID. The UPI reference box is optional.

**PAY-06 Split payment**
1. Bill ₹441: record UPI ₹200, then Cash ₹241.
Expected: after the first part the bill shows due ₹241; after the second it is Paid. The print shows two **Paid by** lines.

**PAY-07 Overpay by UPI (neg)**
1. Record UPI more than the due.
Expected: refused or limited to the due.

**PAY-08 Card is not offered (neg)**
Expected: only Cash and UPI. A card payment (old app or API) is refused with "Choose Cash or UPI."

**PAY-09 Double tap on Record payment (neg)**
1. Tap **Record payment** twice fast.
Expected: one payment only; totals correct.

**PAY-10 Same bill paid on two tills (neg)**
1. Open the same bill on two devices. Pay in full on both.
Expected: the second is refused (already paid); no double payment.

**PAY-11 Waive small change**
1. Bill ₹398. Record Cash ₹395.
2. Tap **Waive ₹3.00 small change**.
Expected: bill Paid; GST and print unchanged; reports show "Small change waived" ₹3.

**PAY-12 Waive above the limit (neg)**
1. Bill ₹398, record ₹390 (₹8 short, limit 5).
Expected: no waive button.

**PAY-13 Tips**
Pre: Tips feature on.
1. Record a tip ₹20, paid by Cash, waiter Ravi. **Save tip**.
2. Business without Tips: open the bill window.
Expected: 1 the tip is outside the bill and GST; the day report shows tips per waiter. 2 no tip section; the server refuses a tip.

**PAY-14 Send on WhatsApp**
1. Takeaway with phone 9876543210 → **Send on WhatsApp**.
2. Bill without a phone → **Send on WhatsApp**; type a number.
Expected: 1 opens wa.me/919876543210 with the bill text and a "View bill: …" link. 2 asks "Customer WhatsApp number" and saves it on that bill.

**PAY-15 WhatsApp number checks (neg)**
1. 9 digits, letters, starting with 5. 2. **Cancel**.
Expected: "Enter a 10-digit mobile number". Cancel sends nothing. +91 and leading 0 are cleaned.

**PAY-16 WhatsApp bill link**
1. Open the "View bill" link in a private window (not signed in).
2. Change one character in the link.
Expected: 1 the printed bill opens with a Print button; phone number hidden. 2 not found.

**PAY-17 Close the bill window**
Expected: the **X** (top right, stays while scrolling), **Close** and Esc close it without changing the bill.

---

## 11. Void, reprint and credit note (VOID)

**VOID-01 Void with manager PIN**
Role: Cashier.
1. Bill → **Void bill**. Reason "test". Manager PIN.
Expected: the bill keeps its number and shows VOID; reports leave it out of totals and count it as cancelled. The order can be billed again. Stock taken stays.

**VOID-02 Void checks (neg)**
1. No reason. 2. Wrong PIN. 3. Support session.
Expected: each refused.

**VOID-03 Reprint says DUPLICATE**
1. **Print bill** again on a printed bill (cashier; PIN if the rule is on → **Approve and print**).
Expected: the print says **DUPLICATE**.

**VOID-04 Credit note**
Role: Manager. Pre: a paid bill from an earlier day.
1. Open the bill → **Credit note for this bill**. **Reason for credit note**, **Money given back by** Cash. **Make credit note**.
Expected: "Credit note … made." The original bill stays; reports and Tally show the credit note; stock is put back (**Put back (credit note)**); loyalty points are reversed; the Z report shows **CGST on credit notes**, **SGST on credit notes** and **Net GST**.

**VOID-05 Credit note checks (neg)**
1. No reason. 2. Cashier without PIN. 3. Second credit note on the same bill. 4. Business without the credit note feature (tea stall, pan shop).
Expected: 1–3 refused. 4 no **Credit note** button.

---

## 12. Orders page (ORD)

**ORD-01 List and search**
Role: Cashier. 1. Orders ▾ → Orders. Search by token, then by table.
Expected: today's orders, 20 per page, with status (Received, Preparing, Ready, Delivered, Completed, Cancelled), table or customer, items and total.

**ORD-02 Food delivered and Handed over**
1. Dine-in → **Food delivered**. Takeaway → **Handed over**.
Expected: status changes; the table stays busy until paid.

**ORD-03 Counter shop shows no Handed over**
Business: Test Dairy. Expected: a paid order is Completed; no **Handed over** and no **KOT** button.

**ORD-04 Delivery Sent out**
Expected: a delivery order has **Sent out**.

**ORD-05 Call again**
1. On a Ready takeaway tap **Call again** twice within 10 seconds.
Expected: the token screen calls once; the second tap within 10 seconds does not repeat the call.

**ORD-06 Customer left**
1. Paid table → table grid → **Customer left**.
Expected: the table shows Free.

---

## 13. Kitchen screen, tokens and token screen (KDS)

**KDS-01 Ticket content**
Role: Kitchen. 1. Kitchen ▾ → Kitchen. Cashier places a dine-in order.
Expected: within seconds a ticket with **Dine in** colour, table, KOT number (e.g. KOT 12-1), **By** cashier name, a live MM:SS timer, items with sizes, add-ons and notes.

**KDS-02 Ticket steps**
1. Tap **Start** (Preparing), then **Ready**.
Expected: the ticket moves to **Ready tokens** with **Call again** and **Handed over** (dine-in: **Food delivered**).

**KDS-03 Late colours**
Pre: late after 1 minute.
Expected: green while new, orange **Late** after 1 minute, red **Very late** after 2.

**KDS-04 Ready tokens leave after the set time**
Pre: show ready tokens for 1 minute.
Expected: a ready token leaves the kitchen bar and token screen after 1 minute.

**KDS-05 Stations**
Expected: each station sees only its items (MENU-09).

**KDS-06 Pair a TV as kitchen screen**
1. TV: sign-in page → **Use this screen as a kitchen screen**. A 6-digit code shows.
2. Owner phone: Admin ▾ → Staff → **Pair kitchen screen**. Type the code with spaces, name "Kitchen screen 1". **Pair**.
3. Owner: **Sign out this screen**.
Expected: 2 the TV opens the kitchen screen within seconds and stays signed in 30 days. 3 the TV goes back to sign-in within a minute. A new code comes every 10 minutes.

**KDS-07 Pairing checks (neg)**
1. Wrong code. 2. 5 wrong codes in 10 minutes. 3. A code older than 10 minutes.
Expected: 1 refused. 2 wait 10 minutes. 3 refused.

**KDS-08 TV remote or keyboard**
Expected: the oldest ticket has a thick green ring; arrows move; OK/Enter does Start cooking then Mark ready; 1–9 jump; keys do nothing while a window is open. The screen does not go to sleep.

**KDS-09 Token screen calls**
1. Kitchen ▾ → Token screen on a TV. Tap **Tap to turn on sound**.
2. Settings: **Call ready tokens on the token screen** = Chime and voice, **Voice language** Hindi.
3. Mark token 12 ready.
Expected: token 12 shows, flashes, chimes and says "Token 12 ready" twice in Hindi. Off = silent; Chime = only chime.

**KDS-10 Kitchen screen without the feature (neg)**
Business: Test Dairy. Expected: no Kitchen ▾ menu; `/kitchen` says the feature is not in the plan.

---

## 14. Guest QR ordering and feedback (QR)

Device: a phone not signed in.

**QR-01 Order from the table**
1. Scan table 5's QR.
2. Search a dish, add 2 dishes, **Send order**.
Expected: menu with search and **Menu sections**; "Order sent. Your token is …". The kitchen gets it for table 5.

**QR-02 More orders join the token**
Expected: a second order from table 5 joins the same open token.

**QR-03 Call waiter and Ask for bill**
Expected: staff see "Table 5 is calling a waiter." and "Table 5 asks for the bill."

**QR-04 After the bill is printed**
Expected: the guest is asked to call staff to add more.

**QR-05 QR ordering off (neg)**
1. Untick "Guests can order from the QR code", or platform switches QR ordering off. Scan.
Expected: menu shows, but ordering is refused ("Ordering from the table is off here. Please call the staff.").

**QR-06 Old or fake QR (neg)**
1. Scan a QR after **New code**. 2. Change the code in the address.
Expected: "This QR code is not in use. Please ask the staff."

**QR-07 Add-on rules on the QR menu**
Expected: same Choose 1 / Up to 3 rules as POS-06.

**QR-08 Feedback QR on the bill**
1. Admin ▾ → Store → tick "Print a feedback QR on every bill". Set the Google review link.
2. Print a bill; scan its feedback QR. Give 5 stars and a comment. **Send feedback**.
3. Scan again.
Expected: 2 "Thank you for your feedback!" and the Google review link for 4–5 stars. 3 "Thank you, we already have your feedback for this bill."

**QR-09 Feedback checks (neg)**
1. Send with no stars. 2. Many tries fast.
Expected: "Tap the stars to rate your visit." and "Too many tries. Please wait a minute."

---

## 15. Day close, Z report and expenses (DAY)

**DAY-01 Open shift**
Role: Cashier. 1. Orders ▾ → Day close → **Open shift**, opening cash ₹1,000.

**DAY-02 Cash in and out**
1. **Cash in** ₹500 "change from bank". **Cash out** ₹200 "milk".
2. Cash out with no reason.
Expected: 1 saved. 2 "Give a reason."

**DAY-03 Close shift with expected cash**
Pre: opening 1,000; cash sales 2,441; cash in 500; cash out 200; till expense ₹100.
1. **Close shift**. Count ₹3,630.
Expected: **Expected cash** ₹3,641 (1,000 + 2,441 + 500 − 200 − 100). Difference −₹11.

**DAY-04 Z report**
1. **Print Z report** and **Share on WhatsApp**. Also Reports ▾ → Day report (Z report).
Expected: bills and sales, Cash and UPI, small change waived, unpaid bills, GST summary, items sold, voids, expenses, tips per waiter, guest rating, low stock. Sums match the bills of the day.

**DAY-05 Business day after midnight**
1. Place a bill at 1:30 AM.
Expected: it counts in the previous evening's day (day starts 4 AM).

**DAY-06 Expenses**
1. Orders ▾ → Expenses: category, amount ₹100, note. **Paid from** the till. **Save expense**.
2. Another expense paid from elsewhere.
Expected: 1 lowers expected cash. 2 does not. Both show in today's list and in reports.

**DAY-07 Expense checks (neg)**
Expected: amount 0, negative or empty is refused.

---

## 16. Stock and recipes (STK)

**STK-01 Add stock item**
Role: Owner. 1. Menu & stock ▾ → Stock → **Add stock item**: Milk, l, 20, warn at 5.
Expected: the item lists with 20 l; History has one Opening stock line.

**STK-02 Record entries**
Role: Cashier. 1. **Record** → Bought 10 l for ₹500, supplier "Amul". Used 2 l. Wasted 1 l with a note. Counted 25.
Expected: History shows each line with quantity after; cost per unit ₹50; Counted sets 25.

**STK-03 Stock never below zero by hand (neg)**
1. Record Used 100 l on 25 l.
Expected: refused.

**STK-04 Low stock**
Expected: at or below the warn level a yellow **Low** mark and a message; **Only low stock** filters.

**STK-05 Recipe takes stock on sale**
1. Masala Chai recipe: Milk 0.15 l. **Save recipe**.
2. Sell 4 chai, pay and complete.
Expected: Milk goes down 0.6 l as Used with the token number.

**STK-06 Recipe for items sold by kg**
Expected: the window says "Stock 1 kg sold uses". 250 g sold with a 1 kg recipe takes 0.25 kg.

**STK-07 Sell from stock**
Business: Test Dairy. 1. Menu → **More** → **Sell from stock** on Paneer → choose stock Paneer → **Save link**.
2. Sell 100 g and pay.
Expected: Paneer stock 10 → 9.9 kg.

**STK-08 Create stock item from the menu**
1. **Sell from stock** → **Create stock item** → Quantity in stock now 5 → **Create and link**.
2. Try empty or −1 quantity; **Cancel**.
Expected: 1 made with 5 kg, one Opening stock line, linked. 2 refused; Cancel makes nothing.

**STK-09 Sell from stock checks (neg)**
1. Link a kg dish to a litre stock item. 2. Add a recipe to a linked dish. 3. Use another business's stock item.
Expected: only same-unit items are offered; recipe + link refused; other business refused.

**STK-10 Credit note puts stock back**
Expected: VOID-04 puts back exactly what the sale took, once per bill.

**STK-11 Stock report**
Role: Manager. 1. Stock → **Stock report**, last 7 days, **Show**.
Expected: Bought for, Wasted worth, Stock value now; per item and per supplier rows.

**STK-12 Stock or recipes off (neg)**
Expected: Stock page shows "Stock is not in your plan. Ask your provider to switch it on."; the Recipe window shows "Recipes is not in your plan…" and Save recipe is off.

---

## 17. Reservations (RES)

**RES-01 Book a table**
Role: Waiter. 1. Reservations → **New reservation**: Patel, phone, 4 people, today 20:30, table 6, note "birthday". Save.
Expected: listed as Booked; the POS grid shows "Reserved 20:30 · Patel" within two hours of the time.

**RES-02 Double booking (neg)**
1. Book table 6 at 21:30 (within 90 minutes).
Expected: refused; the message names who has it. At 22:01 it is allowed.

**RES-03 Seat, cancel, no-show, undo, edit**
Expected: each changes status (Booked, Seated, Cancelled, No-show); **Undo** reverts; **Edit** works on Booked only.

**RES-04 Kitchen cannot use (neg)**
Expected: kitchen login has no Reservations.

---

## 18. Loyalty (LOY)

**LOY-01 Turn on**
Role: Manager. 1. Loyalty guests → **Give loyalty points on paid bills**; ₹100 = 1 point; 1 point = ₹1. Save.

**LOY-02 Add a guest**
1. **Add guest**: name, mobile, tick consent, Save.
2. Save without consent.
Expected: 2 refused.

**LOY-03 Add from the bill**
Expected: a bill whose mobile is not a guest shows **Add to loyalty**.

**LOY-04 Earn and use points**
1. Guest pays ₹441. 2. Next bill: **Use … points (₹…)**.
Expected: 1 earns 4 points on the money part; the print shows Points earned and balance. 2 points pay part; new points only on the money part.

**LOY-05 Void reverses points**
Expected: void or credit note takes back points given and returns points spent.

**LOY-06 Forget a guest**
Role: Owner. Expected: **Forget** removes the guest and points. Cashier has no Forget.

**LOY-07 Loyalty off (neg)**
Expected: no Loyalty guests menu; the page says "This feature is not in your plan…"; the till refuses points.

---

## 19. Reports and analysis (RPT)

**RPT-01 Sales report**
Role: Manager. 1. Reports ▾ → Reports → **Today**, **Last 7 days**, **This month**, custom From/To.
Expected: bills, sales, discounts, GST, net sales; by day, item, category, payment, hour, staff; expenses; guest rating. Totals match the Z report for the same day. Void bills left out; net sales = total − credit notes.

**RPT-02 Downloads**
1. **Download GST bills (CSV)**, **Download sales (CSV)**, **Download for Tally (XML)**.
Expected: files open in Excel / import in Tally; totals equal the screen.

**RPT-03 GST report**
Expected: GST bills, taxable value, CGST, SGST, GST on credit notes, **Net GST (after credit notes)**, outside GST, bills of supply, by rate, B2C by rate, B2B, credit notes, **Bill and credit note numbers**.

**RPT-04 GSTR-1**
1. Pick a month. **Download GSTR-1 (JSON)** and **(Excel CSV)**.
2. Remove the GSTIN from Store; try JSON.
3. No month picked.
Expected: 2 "Add your GSTIN in Store first: GSTR-1 is filed for a GSTIN." 3 "Pick a month to download GSTR-1."

**RPT-05 Analysis**
1. Reports ▾ → Analysis. Try each range and Day/Week/Month/Year. **Show as table** on each chart. Click **Other**.
Expected: charts load; Top items shows 6 dishes and Other (N items); the table lists every item with a Total row.

**RPT-06 Feedback list**
Expected: Reports ▾ → Feedback shows ratings with filters (1-2, 3, 4-5 stars), search and **Download (CSV)**.

**RPT-07 Cashier cannot open reports (neg)**
Expected: no Reports menu; `/admin/reports` refused.

---

## 20. Printing (PRN)

**PRN-01 Browser print window**
1. Print a bill and a KOT with no printer set.
Expected: the print window opens; 58 mm and 80 mm layouts fit; no number cut at the edges.

**PRN-02 Set up printer helper**
1. Admin ▾ → Billing settings (or Orders ▾ → Printer) → **Set up printer**. Answer "How is your printer connected?". Do the test print.
Expected: the printer is saved on this device only; the printer chip shows green.

**PRN-03 Bluetooth (BLE) from Chrome**
1. **Print with** → **Bluetooth printer (BLE)** → **Choose printer**. **Bluetooth speed** Safe.
Expected: bills print without the print window; no rows of symbols. A job over 64 KB is refused with a message.

**PRN-04 Android printer app**
Expected: with Open ESC/POS Print Service paired, **Android printer app (Open ESC/POS Print Service)** prints in one tap; inside the Android app it opens the service app directly.

**PRN-05 Auto-print**
1. Tick **Print the bill as soon as it is paid** and **Print the KOT as soon as the order is placed**.
Expected: each prints by itself on this till only. Waiter and kitchen logins never auto-print.

**PRN-06 Print failure**
1. Switch the printer off; place an order.
Expected: one quiet retry, then *Could not print*; the chip turns red with **Print failed**.

**PRN-07 Paper and language per device**
1. **Paper width** 58 mm and **Bill language on this device** Gujarati on one till.
Expected: only this till prints 58 mm Gujarati; others keep the shop setting. With **Print logo and pictures on bills** off, direct printers print plain English text.

**PRN-08 Logo and bill QR**
Expected: logo prints only when **Print the logo on bills** is on and a logo is uploaded; the bill QR prints only when its switch is on; a void bill prints no QR.

---

## 21. Offline mode (OFF)

**OFF-01 Orders wait when offline (cloud)**
1. POS open. Turn Wi-Fi off. Place 2 orders.
Expected: "No connection to the server." and "2 order(s) waiting to be sent." Do not close the browser.

**OFF-02 Sent when back**
1. Turn Wi-Fi on (or **Send now**).
Expected: "Offline order sent. Token …" for each; kitchen gets them; no duplicates.

**OFF-03 Refused offline order (neg)**
1. Offline, add a dish; owner (online elsewhere) deletes that dish; go online.
Expected: "An offline order was not accepted. See the message at the top." with **Try again** and **Remove**.

**OFF-04 Short codes and hold offline**
Expected: short codes and Hold work offline.

---

## 22. Languages, phones and look (UI)

**UI-00 Everything fits a laptop (LAPTOP1)**
1. On a 15 inch laptop open POS, Orders and Admin → Licence. 2. Add 10 dishes to the order. 3. Do it in Gujarati and Hindi.
Expected: the menu is one row. The order page has no scroll bar of its own; only the dishes and the order lines scroll. The cards on the licence page are beside each other.

**UI-01 Language switch**
1. Switch **Language** to Gujarati, then Hindi.
Expected: menus, buttons and messages change; dish names stay as typed; bills follow **Bill and KOT language**.

**UI-02 Phone layout**
Device: phone. Expected: tables on Menu, Staff, Stock, Reservations, Expenses show as cards; long names wrap; no sideways scroll; every pop-up has an **X**.

**UI-03 Error screen**
Expected: if a screen crashes, "Something went wrong on this screen." with **Reload**.

---

## 23. Features by outlet type (CAP)

For each type: create a business (PLT-02), add **Demo data**, sign in as owner, place and pay one order, then check the menus.

| Type | Tables | Kitchen screen | Tokens | Simple counter | Order types | Check |
| --- | --- | --- | --- | --- | --- | --- |
| Restaurant | Yes | Yes | Yes | No | Dine-in, takeaway | Table grid, QR, reservations |
| Cafe | per type | Yes | Yes | No | both | no reservations unless switched on |
| Takeaway counter | No | Yes | Yes | No | takeaway | pay first on |
| Cloud kitchen | No | Yes | Yes | No | takeaway/delivery | pay first on |
| Bakery | No | No | Yes | Yes | dine-in, takeaway | bill opens at once |
| Dairy | No | No | Yes | Yes | takeaway | kg/litre, no recipes |
| Sweet and farsan shop | No | No | – | Yes | takeaway | per kg |
| Ice-cream parlour | No | No | – | Yes | takeaway | sizes and toppings |
| Juice bar | No | Yes | Yes | No | takeaway | pay first on |
| Tea and coffee stall | No | No | – | Yes | takeaway | no combos, no credit notes |
| Pan shop | No | No | – | Yes | takeaway | no combos, no credit notes |
| Food truck | No | Yes | Yes | No | takeaway | pay first on |
| Fruit and vegetable shop | No | No | – | Yes | takeaway | per kg |

**CAP-01** For every switched-off feature: no menu entry, no setup step, no settings section, no key, and the page address says "This feature is not in your plan. Ask your provider to switch it on." Also true in a support session.
**CAP-02 (neg)** Switch a feature off, then try its action from a page left open (for example **Move table** on an open POS). Expected: refused with the same message.
**CAP-03** Switch it back on: saved data comes back.

---

## 24. Shop PC edition (SPC)

Device: Windows PC with the Shop PC installer.

**SPC-01 Install and trial** — Expected: the app starts; Admin ▾ → Licence shows a 30-day trial and the **device code**.
**SPC-02 Activate** — Platform issues a licence for the device code; type the key. Expected: status active with expiry.
**SPC-03 Offline 7 days** — Unplug the network. Expected: billing works; "Works offline until" shows; after 7 days offline "Offline for too long".
**SPC-04 Expired licence (neg)** — Expected: no new orders; old bills view and export.
**SPC-05 Cloud menu sync** — Link the licence to a cloud business; change a price in the cloud. Expected: the PC gets it within 5 minutes; Menu page on the PC shows a banner and editing is locked; Sold out still works.
**SPC-06 Support day code** — Sign-in page → **Support: sign in with today's code**. Expected: works today only on this PC, also offline; 2-hour session; yesterday's code or another PC's code refused.
**SPC-07 Printer on the shop PC** — Admin ▾ → Billing → **Printer on the shop PC** → Network printer `192.168.1.50:9100` → **Test print on the shop PC**; phones choose **Printer on the shop PC**. Expected: phones print on it.
**SPC-08 Updates and rollback** — **Update now**; **Pause**; **Pin**. Make an update fail on purpose. Expected: it rolls back by itself.
**SPC-09 Backups** — Copy backups to USB or a network folder from the Licence page. Expected: copy done; a warning shows when the last copy is too old.
**SPC-10 Power cut** — Switch the PC off while a tablet places orders, then on. Expected: the app starts by itself; waiting orders are sent.

---

## 25. Android app (APP)

**APP-01 Download and install** — About page → **Android app**. Expected: installs; the POS works.
**APP-02 Update bar** — Expected: "A new version of the app is ready." with **Download** and **Later**.
**APP-03 Fingerprint lock** — Start screen → **Lock the app with fingerprint**, **Lock after** 5 minutes. Expected: asks for fingerprint, face or PIN on open and after 5 minutes idle. Not on TV.
**APP-04 This app's printer** — Expected: prints to printers paired in Android Bluetooth settings.
**APP-05 Android TV kitchen screen** — Expected: the remote works as in KDS-08.
**APP-06 Status bar** — Expected: nothing draws under the phone's status bar.

---

## 26. Security and "other business" checks (SEC)

Sign in to Test Thali House. Note an order id, bill id and stock item id from **Other Business** (sign in there in another browser first).

**SEC-01** Open `/print/bill/<other business bill id>`, `/print/kot/<id>`, `/print/credit-note/<id>`. Expected: not found or refused; no data.
**SEC-02** Change the token in a `/bill/<token>` or `/feedback/<token>` link by one character. Expected: not found.
**SEC-03** Paste another business's table QR address after changing its code. Expected: not found.
**SEC-04** Platform disables Other Business; open its old WhatsApp bill link. Expected: not found.
**SEC-05** Sign out, press Back. Expected: no data shows; pages ask to sign in.
**SEC-06** Leave the POS signed in overnight as cashier. Expected: session rules apply; a kitchen screen device stays signed in.
**SEC-07** Two cashiers edit the same open order at once (add a dish on each). Expected: both items are kept or a clear message asks to reload; totals are right.
**SEC-08** Support session: payments, refunds, voids, staff and password changes are refused (PLT-06).

---

## 27. Regression checklist (quick pre-release pass, about 30 minutes)

Tick each on the release candidate, desktop and phone:

- [ ] AUTH-01 sign in as owner, cashier, waiter, kitchen; menus match roles
- [ ] AUTH-03 lock after 5 wrong tries; AUTH-09 2-step code works
- [ ] POS-01 dine-in order reaches the kitchen screen within seconds
- [ ] POS-05 second round on the same token
- [ ] POS-08 takeaway; POS-09 delivery with address on KOT and bill
- [ ] POS-11 hold and resume; POS-13 open item with PIN
- [ ] POS-15 short code 3*21; POS-20 How much? 250 g
- [ ] POS-18 KOT & bill; POS-19 Bill only (no KOT)
- [ ] BILL-02 examples A, B, C, H give 441, 389, 105, 329
- [ ] BILL-04 discount above limit asks PIN
- [ ] BILL-06 numbers never skip after a void
- [ ] BILL-13 beer alone on its own bill; mixed refused
- [ ] BILL-14 Buy 1 Get 1; BILL-16 complimentary
- [ ] PAY-01 exact cash; PAY-06 split cash + UPI; PAY-11 waive ₹3
- [ ] PAY-14 WhatsApp bill and link opens without sign-in
- [ ] VOID-01 void; VOID-03 DUPLICATE; VOID-04 credit note
- [ ] KDS-02 Start → Ready → Handed over; KDS-09 token screen voice
- [ ] QR-01 guest order from table QR
- [ ] DAY-03 expected cash and difference; DAY-04 Z report totals
- [ ] STK-05 recipe takes stock; STK-07 sell from stock
- [ ] RPT-01 report totals equal the Z report; RPT-04 GSTR-1 download
- [ ] PRN-01 print window 58 and 80 mm; PRN-02 test print on a real printer
- [ ] OFF-01/02 offline orders sent once when back
- [ ] CAP-01 one simple counter type (Dairy) shows no tables, kitchen or reservations
- [ ] SEC-01 other business's bill address refused
- [ ] UI-01 Gujarati and Hindi screens load

---

## Appendix A: not yet built (queued, not on master on 15 Dec 2026)

Do not test these until they are merged. Add their test cases when they land.

- Move one KOT round or some items to another table (MOVE1)
- Several menus in one outlet (MENU2)
- Split payment equally or by percent (SPLIT2)
- Discount on one category only (CATD1)
- Coupons and customer groups (CPN1)
- Pay later (due) for restaurants (DUE1)
- Quick settle from the table view (SETTLE1)
- Number of guests on dine-in orders and guests report (GUEST1)
- Customer history and reorder (CUST1)
- Advance orders for a later date and time (ADV1)
- Stock expiry and batches (EXP1)
- Quick bill pay and typing a quantity on the POS (BILL2, BQTY1)
- KOT format upgrade (KOT2), UPI QR improvements (UPI2)
- Retail: MRP checks, barcodes, grocery and supermarket checkout (RTL01 to RTL11c): test cases are in [grocery-manual-test-plan.md](grocery-manual-test-plan.md)
- Online ordering, Swiggy/Zomato and ONDC (AGG1, ONL1–ONL5)

## Appendix B: sources checked

- `docs/user-guide/*.md` (v2.5.18), `docs/CHANGELOG.md`, `docs/status.md`
- `ClientApp/ClientApp/src/AppRouter.jsx` routes and `i18n/en.json` labels
- `Modules/Billing/BillCalculator.cs` (bill maths, invoice number format), `Modules/Orders/DeliveryRules.cs`
