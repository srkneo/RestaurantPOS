# Changelog: AllInOne POS

What each release gives users, in plain English. Newest first.

## v2.5.2 (30 Nov 2026): sell straight from stock

- **Sell straight from stock**: a menu item sold as it is (paneer, milk, ghee) can take its stock from one stock item, with no recipe. Each sale takes exactly the amount sold (100 g of paneer takes 0.1 kg; 2 pieces take 2). The menu item form has "Takes from stock item" and a "Create stock item" shortcut. Units must match (kg with kg, litre with litre, piece with piece), and an item uses either this link or a recipe. Recipes stay for dishes.
- **Credit notes put stock back**: a credit note returns exactly the stock its order took, for linked items and recipes.
- **Setup and Settings follow your features**: setup steps and settings of features your provider switched off (tables, tokens, kitchen screen, QR ordering, reservations, loyalty and others) no longer show, and hidden steps do not count as not done.
- **User guide updated** for everything since v2.3, with a What's new list per version.

## v2.5.1 (30 Nov 2026): food counter types and fixes for items sold by weight

- **Five new outlet types** when adding a business: sweet shop / farsan (mithai and farsan by kg, simple counter), ice-cream parlour (cups and cones, sizes and toppings), juice bar (sizes), tea and coffee stall (fastest counter billing) and pan shop (simple counter). Each comes with its own features, settings and demo menu, in English, Gujarati and Hindi.
- **Stock for items sold by kg or litre is right**: selling 250 g of paneer now takes 0.25 kg from stock, not 1 kg. The Recipe window of such an item says "Stock 1 kg sold uses" (or "1 litre").
- **How much? window**: tapping an item sold by kg or litre on the POS opens a proper window over the screen to enter the amount (it used to appear at the bottom of the page, so tapping milk seemed to do nothing).
- **Menus match your plan**: features that are not in the plan (for example Loyalty guests) no longer show in the menu, also in a support session. The footer and About page say AllInOne POS.

## v2.5.0 (29 Nov 2026): feature switches for every business

- **You choose the outlet type and features** when adding a business (restaurant, cafe, takeaway counter, cloud kitchen, bakery, dairy), or tick features one by one. Only the platform owner can change them later; every change is in the audit log.
- **Switched-off features disappear and are blocked**: menus and pages hide them, the server refuses them, and shop PCs follow the same switches offline (the licence carries them). Plans can include fewer or more features.
- Reservations, loyalty (no points earned or spent when off), stock and recipes (no stock taken off when off), tables, kitchen screen and tokens, QR ordering and feedback all follow the switches.
- **Owner settings** no longer show outlet type buttons or feature switches; they show "Outlet type: ... (set by your provider)". Owners keep time zone, tokens, receipt and GST.
- **Demo data fits the outlet type**: bakery gets cakes and breads, dairy gets milk and paneer by kg or litre, and so on.
- **POS fix**: with many menu categories the category buttons now take at most two rows and scroll, so menu items always have room.
- Restaurant smoke test and sturdier end-to-end tests.

## v2.4.2 (28 Nov 2026)

- Activity log page for the owner (who changed what and when, support sessions highlighted).
- "Restaurant" is now "Business" on every screen.

## v2.4.1 (28 Nov 2026)

- Fix: support login and the shop PC day code failed on the live server.

## v2.4.0 (28 Nov 2026)

- The app is now called AllInOne POS on screens, bills, messages and the authenticator app.

## v2.3.3 (28 Nov 2026)

- Support login for the platform owner (2 hours, red banner, payments and passwords blocked, logged) and a shop PC password of the day.

## v2.3.2 (27 Nov 2026)

- Bakery and dairy quick setups, sell by weight or litre, cloud menu sync for shop PCs, authenticator app for the platform account, change password.

Older releases: see roadmap-decisions.md.
