# 11. Platform owner guide (Mahesh)

Only for the platform owner account. Sign in with the platform email; when the server has a Telegram bot set up, a **6-digit code** is sent to your Telegram and you type it to finish signing in (5 minutes, 5 tries).

## Sign-in security – Platform menu → Security

- **Authenticator app**: turn it on so sign-in works even when Telegram is down. Save the 10 backup codes somewhere other than your phone.
- From v2.4 the Telegram sign-in code, Telegram error alerts and new authenticator setups say **AllInOne POS**. An entry you added earlier keeps working; it may still be labelled Restaurant POS in the app (you can rename it there).
- **Change password**: the platform account may use a simple password of **8 or more characters** (no capitals, digits or symbols needed), because sign-in always needs the second step. Other devices are signed out.
- If Telegram is down and no app is set up: see "Platform sign-in code does not arrive" in `deploy/RUNBOOK.md`.

## Link a shop PC to a cloud business

On **Platform → Licences**, open a licence and choose the cloud business. That shop PC then takes its menu and store settings from the cloud every 5 minutes (see page 10).

## Businesses – Platform menu → Businesses

- List of businesses with **Outlet type**, outlets, staff, last order, **Subscription** (trial / active / overdue / stopped / free use) and status. On desktop each business sits on one tidy row; on a phone each business is shown as a card. Search and pages.
- **Add business**: first choose the **Outlet type** (restaurant, cafe, takeaway counter, cloud kitchen, bakery, dairy, sweet and farsan shop, ice-cream parlour, juice bar, tea and coffee stall, pan shop, food truck, fruit and vegetable shop; the list shows the names in the language you chose). Its **Features** are ticked; tick or untick single features for a custom setup (ticking QR ordering also ticks Tables, unticking Stock also unticks Recipes; the form says **Custom** when the list differs from the type). Then business and outlet name, owner name, email and password. It gets 10 tables and the type's settings (for example a dairy starts on the simple counter). The choice is written to the business's activity log.
- **Features** (button on each business): change the **Outlet type** or tick and untick single features later. Choosing a type ticks its features; **Custom (own feature list)** keeps exactly what is ticked. Businesses added before outlet types show as Custom with every feature they use today. **Save features** applies at once: unticked features disappear from the business's menus and the server refuses them; data already saved (tables, stock, bookings) is kept. Unticking Kitchen screen or Simple counter also switches those off. A feature outside the business's plan is refused with "Capability <key> is not in the <plan> plan.". Each change is written to the business's activity log (old and new values).
- **Combos, shifts, credit notes and expenses** follow the feature switch like every other feature: switched off, the server refuses them and the **Combo** entry (menu row) and **Credit note** button (bill window) are hidden. Tea stall and pan shop have no combos or credit notes; all types keep shifts and expenses.
- **More** menu on each business holds the other actions:
  - **Payment**: see claimed, confirmed and rejected payments, **Confirm** or **Reject** claimed UPI payments (reject restores the old paid-until date), and record a UPI or bank payment by hand (priced by the business tier).
  - **Subscription**: set plan, paid-until date (empty = free use), grace days (empty = platform default), **Never stop automatically**, and price tier (**Auto from business type**, **Full restaurant**, or **Shop**).
  - **Activity log**: the same log the owner sees (who changed what and when, support sessions highlighted) for one business, read-only. Endpoint: GET /api/platform/tenants/{id}/audit (platform only).
  - **Demo data** (shown only when the business has no orders yet): fills an empty business with a sample menu that fits its outlet type, plus three orders of today (two paid, one billed). Restaurant: Gujarati thali menu with a dine-in table order. Cafe: coffee, sandwiches and desserts. Takeaway counter: vada pav, samosa, pav bhaji. Cloud kitchen: curries, rice and breads. Bakery: cakes (some by kg), breads, cookies and puffs. Dairy: milk and chaas by the litre, curd, paneer and ghee by the kg. Sweet and farsan shop: kaju katli, mohanthal, ladoo, khaman, fafda and sev by the kg, samosa by the piece. Ice-cream parlour: cups, cones, a sundae and a family pack. Juice bar: juices, shakes and lemon soda. Tea and coffee stall: cutting chai, masala chai, coffee, bun maska. Pan shop: meetha, chocolate and fire pan, mukhwas and drinks. Food truck: burgers, frankies, fries and iced tea. Fruit and vegetable shop: potato, onion, tomato and apple by the kg, bananas by the dozen and coconuts. Grocery store (P6-06b): about 270 starter products with Gujarati names, on sale at sample prices (5% under the MRP), and no bills; only for a grocery store with no products and no bills. For a fresh demo, add a new business and fill it.
  - **Support login** (for active businesses): opens the business as **Support** to help its owner. Confirm **Open as support**: your platform session ends and you are Support in that business for **2 hours** (sign in again as platform owner afterwards). Every screen shows the red banner "Support session: every change is logged. Payments, refunds, voids and password changes are blocked."; **End support session** finishes it early. You see exactly the menus and features of that business, as its owner does. Every change is in the business's activity log, highlighted as support. If the owner unticked **Allow support access** in Settings, it is refused with "This business has turned off support access."
  - **Unlock owner sign-in** (shown only when locked after 5 wrong tries): clears the 15-minute lockout right away so the owner can sign in again (audit logged). Endpoint: POST /api/platform/tenants/{id}/owner/unlock (platform only).
  - **Disable / Enable** (at the bottom of the menu, **Disable** in red): a disabled business's staff cannot sign in (they see "This business is switched off" with your support phone once they type the right password). Disabling asks for confirmation naming the business first.

### How subscriptions work

- Self-signup gives a **30-day trial**.
- **Type of business** (SIGN2): a new business chooses its type on the signup page, so it starts with the right menus and price (₹500 or ₹300 a month). The Telegram signup message names the type. The owner can change it on **Subscription**; you get a Telegram with the old and new type and price. Your own **More → Features** and a price tier you set by hand work as before.
- **One trial per mobile** (SIGN1a): a second self-signup with a mobile number that already has a business is refused ("This mobile number already has a business"). Businesses you add on /platform are not checked.
- **Launch offer on the pages** (LCH1b): the pricing and signup pages show the launch offer with the places left while places are free; it disappears when all are taken. The business's **Subscription** page shows the offer price, its last day and the normal price after it. On **/platform**, above the list, one line says how many of the places have paid; **Who has it** lists each business with its offer end date and **Paid** or **Not paid yet**.
- **A place is taken only by the first payment** (SIGN1b): signups that never pay take no place. Every new signup sees the offer while places are left. When the 10th business pays, the businesses that have not paid yet lose the offer and pay the normal price. If you reject a payment, its place is free again for new signups.
- **Launch offer** (LCH1a, 15 Dec 2026): the first **10** businesses that sign up by themselves get every feature at **₹300 a month** for one year, starting the day after their trial ends; after that they pay the normal price of their tier. A monthly payment gets ₹300 when its month starts on or before the offer's last day; a yearly payment gets ₹3,600 only when the whole year is inside the offer, otherwise the normal yearly price. The offer never makes a price higher than the normal price. Businesses you add yourself do not get it. Telegram's new signup message says when a business got the offer. Server settings: `LaunchOffer__Places` (default 10, `0` closes the offer) and `Pricing__Launch__Monthly` (default 300).
- **Paying by UPI** (SUB1): set your UPI ID, payee name and default grace days under **Support details → Subscription UPI settings**. A business opens **Admin ▾ → Subscription**, sees a QR with the exact amount of its tier/plan and the note `AIO<id> monthly` (or yearly), pays, and taps **I have paid**. Its paid-up date moves at once and you get a Telegram: "💰 <business> (#id) says it paid ₹500 for Monthly ... Check your bank for AIO<id>". If the money came, do nothing (or **Confirm**); if it did not, **Reject** it under **More → Payment**: the old date comes back. Only the newest payment can be rejected. Claims you do not answer count as confirmed after 7 days. A business can have only one unchecked claim at a time.
- After the paid-up date: **overdue** for the grace days (10 by default, or the business's own grace days) with a warning banner and **Pay now** link, then **stopped**: no new orders or bills, everything still viewable, and the owner can still pay. A business set to **Never stop automatically** under **More → Subscription** stays overdue.
- **Prices** (SUB1, PRICE1 12 Dec 2026): full restaurant (restaurant, cafe, cloud kitchen, custom) ₹500 a month or ₹5,000 a year; every other outlet type (bakery, takeaway counter, sweets, dairy, juice, tea, ice cream, pan, fruit and veg, food truck) ₹300 a month or ₹3,000 a year (was ₹200 / ₹2,000 until PRICE1). Paid-until dates are not changed; the new price applies from the next payment. A business can be moved to the other tier under **More → Subscription**. The server settings `Pricing__Full__Monthly`, `Pricing__Full__Yearly`, `Pricing__Shop__Monthly` and `Pricing__Shop__Yearly` change the prices (leave them empty to use these defaults); the old `Pricing__Monthly` / `Pricing__Yearly` are no longer read.
- **A longer free trial for one business** (TRIALEXT1): **More → Subscription**, Plan **Trial**, a later **Paid until** date, **Save subscription**. It works also when the trial has ended; the shop can bill again at once. The year of the launch offer starts later too. For a shop PC: **Licences → Extend**, type the days and choose the plan **Trial** (the window opens with 365 days and Yearly).
- **Own price for one business** (OWNPRICE1, 26 Dec 2026): **More → Subscription → Own price for this business** has fields for a month, 3 months and a year. The grey text in an empty field is the normal price. A price typed there, lower or higher, goes before the normal price and before the launch offer, and counts from the next payment; the QR code of that business asks for exactly this money. 3 months are offered only to a business with a price for it. Empty the field to go back to the normal price. The list shows **Own price** under such a business. The terms of service promise 30 days' notice before a price goes up: tell the business first.
- Every day at **10 AM** Telegram lists businesses whose trial/plan ends within 3 days, unpaid ones and ones stopped that day (needs the Telegram settings on the server).
- Businesses created before subscriptions are **free use**.
- **Features per plan** (server setting, optional): `Plans__monthly__Capabilities=tables,kitchen-screen,tokens` limits what a business on that plan may use (also `Plans__trial__...`, `Plans__yearly__...`). Without the setting a plan allows every feature. A business gets only the features that are both on its own list and in its plan; free use businesses keep all. The server refuses a feature that is not allowed with the message "<Feature> is not in your plan. Ask your provider to switch it on." Pages of a feature that is not allowed are also left out of that business's menus, also in a support session.

> 📷 Screenshot: Platform page with Subscription column and Payment dialog
> 

## Licences – shop PC licences

Issue, renew or stop licences for shop PCs by device code; search and pages.

**Price of the shop PC version** (24 Dec 2026): paid by the year, shops and counters ₹3,000, restaurants and grocery stores ₹5,000, plus ₹1,500 once for the setup at the shop. Issue a yearly licence (365 days) after the payment. The pricing page shows it; the setup price is the server setting `Pricing__ShopPc__Setup`.

**Shops that start by themselves** (v3.2.5): a visitor installs the shop PC version from vyompos.in and starts the 30-day trial with a mobile number, one trial for a number and for a PC. You get a Telegram message, and the shop stands in this list with **Started by itself**, its name, kind of business, owner and mobile number (tap it for WhatsApp). When it pays, you get a second message and the line shows the amount in red: look into your bank for the note `PC<number>` and press **It came** or **Reject**. Reject puts the old end date back. After 7 days without an answer the payment counts. For help from far open **Quick Assist** on your Windows PC (Ctrl + Windows + Q) → **Help someone** → give the shop the code; you need a free Microsoft account, the shop does not.

**Day code (v2.3.3):** the **Day code** button on a licence shows today's support code for that shop PC (works only today, India time, and only on that PC; the button is off for a licence without a PC or a stopped one). Read it out or type it yourself on the shop PC's sign-in page under **Support: sign in with today's code**. It opens a 2-hour support session there (payments, refunds, staff and passwords blocked; audit-logged), even when the PC is offline. How it works: each renewal puts a support secret, made from the licence private key, the licence and the PC, into the signed lease; the code is an HMAC of that secret with the PC and the date. Leases signed before v2.3.3 stay valid but have no secret, so a PC needs one renewal after the update. Endpoints: GET /api/platform/licences/{id}/support-code (platform only) and POST /api/auth/support-day-login (shop PC).

## Support

Your company name (Vyom Solutions), phone, WhatsApp, email, support hours and website. Every business sees these on About/Help and the pricing page; shop PCs get them at their next licence renewal.

From v2.5.1 the footer at the bottom of every screen and the About page always show the app name **AllInOne POS**, like the sign-in page, browser tab and installed app (v2.4). The Product name saved here is kept but no longer shown on these screens, so an old "RestaurantPOS" saved earlier does not matter any more.

**Feedback from users** (Platform menu → **Feedback**): every problem, idea or other message that a user sent, from the website and from shop PCs. You get a Telegram message at once. The table shows when, what, business, person, role, mobile, page and version. **Open** shows all of it, a WhatsApp button, the state (**New**, **In work**, **Done**) and a box for your **answer**, which the business reads on its page **Send feedback**.

## AI helper of the website – Platform menu → Questions without an answer

- **Off** by default: Help shows its ready answers. **On**: Amazon Bedrock in Mumbai picks the best ready answer for a typed question. It never writes an answer. Only the question (without names and long numbers) and the titles of 20 answers are sent.
- **Test** asks one question and says what is wrong. Do this first. The server needs a role at Amazon that may use the model; there is no key to type. The steps are in `deploy/RUNBOOK.md`, "AI helper of the Help box".
- **Questions per shop and day** (30) and **Most dollars per month** (5) keep the cost small. At a limit Help goes on with the ready answers. The page shows the questions and the cost of this month.

## Releasing a new version (from your phone)

- Claude writes task files; the **POS queue** on your PC builds, tests and merges them.
- To release: say **"release"** – Claude drops release.req into E:\Projects\tasks\queue. GitHub builds and deploys in about 5 minutes; Telegram confirms.
- To go back: rollback.req with a version (e.g. 1.9.6) redeploys that version.
- Once real shops are live, create E:\Projects\tasks\peak-guard.on: releases then wait until after 3 PM / 11 PM India time (write "now" in release.req to override).

## Manual tests – Platform menu → Manual tests

- The tests of every version, on any phone, tablet or PC: sign in with the platform login. All devices show the same results.
- Choose the version → open a part → do the steps → press **Pass**, **Fail** or **Blocked**. Write what you saw in the note. It is saved at once; pressing the same button again takes the result off.
- Under each test stands who tested it, on which device, in which version and when. **Older results** shows the earlier ones.
- **Show** → Fail lists what is still wrong. **Copy failed tests** copies them with their notes, to paste into a chat.
- **Bring old results** takes over the results file of the old test page (there: **Download results**). A test that already has a result keeps it.
- The tests are the files `docs/manual-tests/v<version>.json`; a new version brings its own file.

## Server jobs to remember

- Add TELEGRAM_TOKEN and TELEGRAM_CHAT_ID to ~/pos/.env on the server and run ./[deploy.sh](http://deploy.sh) <version> to switch on the sign-in code and the 10 AM reminders.
- Optional menu stock photos (`Pixabay__ApiKey`): add `Pixabay__ApiKey=<your-key>` to `~/pos/.env` to enable **Find photo** on Menu item dialogs (`Find photo` stays hidden when empty). Free Pixabay keys allow 100 requests per 60 seconds; searches are cached for 24 hours on the server and picked images are downloaded and stored locally in the database.
- Nightly bill check re-adds the day's bills and alerts on any mismatch.
- Test logins are on the page "AWS server – restaurants and logins".

## Filling the shared product list from Open Food Facts (P6-06c)

Shops fill a new product by scanning its barcode; the answer comes from the shared product list. To fill that list in
bulk, run the import script on your PC (Node 20 or newer):

1. `node scripts/catalog/off-india.mjs --pages 20 --out off-india.json` reads products sold in India from Open Food Facts
   (100 a page, one page every 7 seconds) and keeps only those whose category clearly gives an HSN and GST rate. Set
   `OFF_USER_AGENT` to "AllInOnePOS/1.0 (your contact)" first, as Open Food Facts asks.
2. Look through `off-india.json` (names, HSN, GST). Then set `POS_PLATFORM_EMAIL` and `POS_PLATFORM_PASSWORD` and run
   `node scripts/catalog/off-india.mjs --from off-india.json --upload https://your-site`.

The upload adds new barcodes and refreshes rows that came from Open Food Facts before. Rows you approved from a shop's
suggestion, or typed yourself, are never changed. Open Food Facts has no MRP, so imported rows have none; shops type it.
The data is under the Open Database Licence (ODbL): the product form says "Product data from Open Food Facts
(openfoodfacts.org), ODbL licence." whenever such a row fills it. Keep that line.
