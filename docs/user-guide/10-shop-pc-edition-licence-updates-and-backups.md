# 10. Shop PC edition: licence, updates and backups

For businesses that keep bills on their own PC (no internet needed for billing).

## Licence – Admin ▾ → Licence

- Only on a shop PC. The cloud (online) edition needs no licence, so its Admin menu has no **Licence** entry and the address /admin/licence opens the start page.

- Shows the licence status, customer, plan and expiry, and the **device code** of this PC.
- A new install has a **30-day free trial**: type your mobile number and press **Start 30-day free trial**. **Buy 1 year** shows the price and a UPI QR code; **I have paid** starts the year at once. A key that support gave you goes under **I have a licence key**.
- The licence renews itself whenever the PC is online. A **Windows shop PC** checks its licence once a month by itself: a yellow line after 30 days without internet, and billing stops after 45 days until the PC was online for a moment. A shop PC with Docker works **7 days without internet**. Warnings start 15 days before expiry; after expiry no new orders, but old bills stay viewable and exportable.
- **Support day code (v2.3.3):** when support has to help on this PC, they give you today's code. On the sign-in page tap **Support: sign in with today's code** and type it. The code works only today (India time) and only on this PC, also without internet. The support session ends after 2 hours; payments, refunds, staff and passwords stay blocked, and it is written to the audit log. After updating to v2.3.3 the PC needs one licence renewal (internet once) before day codes work. You can switch support access off in Settings.

## Menu from the cloud

When the platform owner links this shop PC's licence to a business in the cloud, the **cloud is the boss** for the menu and store settings:

- The PC takes the menu (categories, items, sizes, extras, combos, stations), the store name, details and settings from the cloud every **5 minutes**. Change them in the cloud, not on the PC.
- On the PC, the Menu page shows a banner and editing is locked. **Sold out** still works on the PC.
- Items removed in the cloud are hidden on the PC; old bills keep their names.

## Features

- The features this PC may use (tables, kitchen screen, stock, loyalty ...) come with the licence, signed by the cloud, so they also work offline. A PC linked to a cloud business gets that business's features; a change by your provider reaches the PC the next time it is online. A PC that is not linked keeps every feature, as before.

## Printer on the shop PC – Admin ▾ → Billing

- Every phone and tablet in the shop can print bills and KOTs on one printer connected to the shop PC, with nothing to install on the phones.
- Under **Printer on the shop PC** choose **Network printer (IP address)** and type the printer's address, like `192.168.1.50:9100` (it is printed on the printer's self-test page), or **USB printer** for a printer plugged into the PC (`/dev/usb/lp0`). Tap **Test print on the shop PC**.
- On each phone or tablet, under **Printer on this device**, set **Print with** to **Printer on the shop PC**.
- A USB printer needs one line in the PC's setup the first time; your provider adds it (see docs/printing.md).

## Updates

- The PC updates itself at **3:30 AM** if a newer version is out (shop PCs wait 2 days after a release so cloud users try it first).
- **Update now** installs at once; **Early** takes new versions without the wait; **Pause** stops updates; **Pin** stays on one version.
- If an update fails, it rolls back to the previous version by itself.

## Backups

- A backup is made every night. Copy backups to a USB drive or network folder from the Licence page.
- A warning shows if the last copy is too old.

- **Help with AI** (only on a PC with 8 GB memory, when your version offers it): **Admin ▾ → Licence → Help with AI → Add**. It is downloaded once in the background; you can go on billing. After that it works without internet and sends nothing. On a mobile hotspot the POS asks first. **Remove from this PC** gives the disk space back.

## Power cut

The app starts by itself when the PC is switched on again. Orders placed on the tablets while the PC was off wait and are sent when it is back.
