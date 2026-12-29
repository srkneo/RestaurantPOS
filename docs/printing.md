# Direct printing and receipt formats

AllInOne POS turns every bill, KOT, credit note and day report into printer bytes on one shared path (`ClientApp/ClientApp/src/print/`), while keeping the browser print window as the default.

## How direct printing works

1. The POS buttons call `printDocument({ kind, id, round, date })` in `src/print/directPrint.js`.
2. On the default **Browser print window** route, it opens `/print/...` and triggers `window.print()` just as before.
3. On a direct thermal printer route (`Android`, `BLE`, `USB/Serial`, `Shop PC`, or the Android app), `receiptBytes.js` renders the same React receipt layout (`BillReceipt`, `KotTicket`, `CreditNoteReceipt`, `DayReport`, `TestReceipt`) to an off-screen canvas via `html-to-image`, converts pixels to monochrome dots (384 px for 58 mm, 576 px for 80 mm), and packs `GS v 0` bitmap bands (24 rows each since PRN7a, `BAND_ROWS` in `escpos.js`) between `ESC @` and feed and partial cut (`GS V 1`).
4. Why Gujarati and Hindi print as images: low-cost 58 mm and 80 mm thermal printers do not ship Gujarati or Devanagari code pages in firmware. Rendering the receipt to an image prints crisp Gujarati, Hindi and `₹` totals identically on every printer.
5. Device printer settings are stored only on that phone/tablet/PC in `localStorage` (`pos.printer`) so one till can use a thermal printer while the office laptop uses browser print.

## Print logo and pictures on bills (PRN7b)

- Owner setting in **Admin ▾ → Billing settings**, saved per business, **off by default** (cashiers and managers get 403, like the other bill switches).
- **Off:** every direct print that sends printer bytes (Bluetooth, USB/serial, this app's printer, shop PC) is plain text in the printer's own font: no logo, no raster picture (no `GS v 0`), labels in English, the rupee sign printed as `Rs`, 32 characters a line on 58 mm and 48 on 80 mm. `src/print/plainText.js` walks the same React receipt (`BillReceipt`, `KotTicket`, `CreditNoteReceipt`, `DayReport`, `TestReceipt`) and turns rows, tables and lines into text. QR codes (UPI, feedback, Google review, WhatsApp bill link) are drawn by the printer with `GS ( k` (model 2, level M); their texts come from `GET /api/bills/{id}/qr-texts?origin=<POS address>` (cashier, manager, owner; 400 without a web address, 404 for another business's bill). If that call fails the bill prints without the QR codes. Gujarati or Hindi dish names print as `?` while it is off.
- **On:** today's picture printing (logo, Gujarati/Hindi as a picture) with the PRN7a safe Bluetooth sending.
- The browser print window and the Android print-service route (HTML) are not affected.
- The Orders page and the kitchen screen show **Takeaway** without a dot when a takeaway order has no customer name (`components/orderWhere.js`).

## Grocery bills on a direct printer (WIN1b)

- The grocery bill, credit note and shift report print on this device's direct printer too (`printReceiptElement` in `directPrint.js`, called by `src/retail/printReceipt.js`). Without a direct printer the print window opens as before.
- **Print the bill as soon as it is paid** works on the grocery counter, once for each bill.
- They print as they look, with Gujarati and Hindi names. Only a Bluetooth (BLE) printer gets plain text unless **Print logo and pictures on bills** is on.

## Routes

| Route | Where it works | Target feature |
| --- | --- | --- |
| Browser print window | All phones, tablets and PCs (default) | PRN0 |
| Android printer app | Android phones/tablets via Open ESC/POS Print Service | Done (PRN1) |
| Shop PC printer | Local shop PC edition (`Licence:Required`, LAN/USB) | Done (PRN4) |
| Bluetooth BLE printer | Android / desktop Chrome / Edge with Web Bluetooth | Done (PRN2) |
| Built-in printer (app) | AllInOne POS Android app (`window.AioPrinter`, Bluetooth Classic) | Done (APP1a1 web, APP1a2 app; debug APK from GitHub Actions) |
| Printer on this Windows PC | AllInOne POS app for Windows: every printer installed in Windows, no print window | Done (WIN1b) |
| USB / serial printer | Desktop Chrome / Edge (`Web Serial` / `WebUSB`) | Done (PRN3) |

## Android printer app (Open ESC/POS Print Service)

- Available automatically in **Print with** on Android Chrome/Edge browsers with `CompressionStream` (`src/print/routes/androidApp.js`).
- Setup:
  1. Install the free **Open ESC/POS Print Service** app (`github.com/farminos/open-escpos-print-service/releases`).
  2. Pair your 58 mm or 80 mm Bluetooth printer in Android Bluetooth settings.
  3. Open the app once and choose that printer.
  4. In AllInOne POS (**Admin ▾ → Billing** or **Orders ▾ → Printer**), set **Print with** to **Android printer app (Open ESC/POS Print Service)**.

> 📷 Screenshot: Android Print with selector
> 
> 📷 Screenshot: Open ESC/POS Print Service printer pick
> 

- How it works: serialises the rendered bill/KOT with inlined `print.css` and `data:` images (no login needed), gzips JSON `[html]`, and opens `intent://#Intent;scheme=print-intent;S.content=<base64>;end`. If the app is missing (page stays visible after 1.5 s), shows a toast with **Use print window** fallback.

## Bluetooth printer (BLE) from Chrome (PRN2)

- Listed in **Print with** only where the browser has Web Bluetooth (Android Chrome/Edge, desktop Chrome/Edge). iPhone and Firefox do not list it (`src/print/routes/ble.js`).
- Setup on each device: set **Print with** to **Bluetooth printer (BLE)**, tap **Choose printer**, pick the printer in the Bluetooth list. The name is saved on this device (`pos.printer.deviceName`); later prints need no chooser.
- Sends ESC/POS bytes (same `receiptBytes` as PRN1) in small chunks set by **Bluetooth speed** (PRN7a): **Safe** 20 bytes (default), **Normal** 100, **Fast** 180; an old saved chunk size counts as Safe. Every chunk is written with a response when the printer offers `write` (the printer paces the sending); a printer that only has write-without-response gets a 15 ms pause after each chunk. Pictures go in `GS v 0` bands of at most 24 rows, each with its own header, so a lost packet spoils one band instead of printing metres of symbols. A job over 64 KB is refused before anything is sent (toast **This print is too big for the Bluetooth printer. Use the print window.**). Tries the common printer services (`18f0`, `e7810a71…`, `49535343…`, `ff00`) and uses the first writable characteristic. One reconnect, then sending goes on from the start of the band that failed (never from the middle of a band); a second failure stops with the error; the link drops after 60 s idle.
- No printer chosen, or the browser forgot it: toast **No Bluetooth printer chosen. Tap Choose printer.** with **Use print window**.
- Printers that are Bluetooth Classic only (SPP, no BLE) are not found here: use the Android printer app (PRN1) or, on Windows, pair it to get a COM port for PRN3.
- Real-printer test (Mahesh): Test print at Bluetooth speed Safe. In **Set up printer**, answering **No** to **Did it print clearly?** first prints the test once more at Safe, then shows the tips and **Try another way**.

## USB or Bluetooth printer on this computer (PRN3)

- Listed in **Print with** on desktop Chrome/Edge when the browser has Web Serial or WebUSB; never on phones (`src/print/routes/serial.js`).
- Setup on each computer: for a Bluetooth printer, first pair it in Windows **Settings → Bluetooth & devices** (PIN is often `0000` or `1234`); Windows then gives it a COM port. For a USB-serial printer just plug it in. In AllInOne POS set **Print with** to **USB or Bluetooth printer on this computer**, tap **Choose printer**, pick the port. The label is saved on this computer (`pos.printer.serialLabel`); later prints need no list.
- **Speed (baud)**: 9600 (default), 19200, 38400 or 115200. Most 58 mm printers use 9600; if the print is garbled try 115200. Bluetooth COM ports ignore it.
- Sends the same ESC/POS bytes as PRN1/PRN2 in 4 KB chunks and keeps the port open for 60 s after the last print.
- WebUSB fallback (only when Web Serial is missing): printer-class USB devices (class 7), 16 KB chunks to the bulk OUT endpoint. On Windows a USB printer with its own Windows driver usually cannot be claimed: the toast says **Windows is using this USB printer** and offers **Use print window**; print through the Windows driver instead.
- No printer chosen, or the browser forgot the permission: toast **No printer chosen on this computer. Tap Choose printer.** with **Use print window**.
- Real-printer test (Mahesh, Windows 11): pair the 58 mm printer over Bluetooth, choose its port, Test print at 9600.

## Printer on the shop PC (PRN4, shop PC edition only)

- Phones and tablets send the ESC/POS bytes to the POS server on the shop PC (`POST /api/print/raw`, at most 512 KB), which sends them to the printer. Nothing to install on the phones. Listed in **Print with** as **Printer on the shop PC** only when the server says one is set up (`GET /api/print/shop-printer`). The cloud answers 404: it cannot reach a shop's network.
- Owner setup (**Admin ▾ → Billing**, block **Printer on the shop PC**, shown only on a shop PC): **Network printer** with its address on the shop network, like `192.168.1.50:9100` (10.x, 172.16-31.x or 192.168.x only; port 9100 if left out). Find the address on the printer's self-test page (hold the feed button while switching it on). **USB printer**: device `/dev/usb/lp0`. **Test print on the shop PC** saves and prints a test slip.
- USB on the shop PC: the app container must see the printer. Add to the `api` service in the shop PC `docker-compose.yml`: `devices: ["/dev/usb/lp0:/dev/usb/lp0"]`, then restart (`docker compose up -d`).
- Errors: no printer set up (409, code `no-shop-printer`) "No printer is set up on the shop PC."; network printer off or wrong address (5 s timeout, 502) "Printer did not answer."; USB missing (502) "USB printer not found on the shop PC." Each shows **Use print window**.
- Kitchen and waiter screens may print only KOTs (403 for other kinds). Code: `Modules/Billing/ShopPrinter.cs`, `src/print/routes/shopPc.js`, `src/print/ShopPrinterSettings.jsx`; tests `ShopPrinterTests.cs`, `ShopPcPrint.test.jsx`, `e2e/tests/prn4-shop-pc-printer.spec.ts`.

## This app's printer (APP1a, AllInOne POS Android app)

- Inside the AllInOne POS Android app the page gets `window.AioPrinter` (Kotlin bridge, answers only on the saved POS address): `listPaired()` returns JSON `[{name, address}]` of printers paired in Android Bluetooth settings; `startPrint(id, address, base64)` answers at once and calls `window.aioPrinted(id, result)` when the print is ready: `ok`, `error:<message>` or `stopped:<message>` (no paper: the printer takes no more data; the app closes the connection after 10 seconds and does not print again by itself). `print(address, base64)` gives the same answer while the page waits; only pages from before PRNWAIT1 use it. Web side: `src/print/routes/app.js`.
- Rule (owner, 28 Dec 2026, PRNWAIT1): a sale never waits for a printer. Orders and bills are saved first; a printer that is off, without paper or broken gives only a short message.
- **Print with** lists **This app's printer** only inside the app; on first use in the app it is chosen automatically (unless the device already has a choice). Under it, **Choose a paired printer** saves the printer on this device (`pos.printer.appPrinter`). No paired printers: "No paired printers. Pair the printer in Android Bluetooth settings first."
- Errors (`error:...`, or no printer chosen) show the toast with **Use print window**. The app itself (Capacitor project, Classic SPP + BLE printing, debug APK from CI) is APP1a2; see docs/android-app.md.

## Copies and a kitchen printer (PRN8)

`print/kotPrinter.js`: `billCopies` (1 to 3) sends the same bill again; `settingFor('kot', setting)` swaps in `kotWindowsPrinter` or
`kotAppPrinter` (and `kotWidthMm`) for a kitchen ticket. Only the routes that know several printers by name have it (Windows app, Android app).

## Set up a printer in 1 minute (PRN5a)

- **Set up printer** (button on **Printer on this device**, and a banner on the POS for cashier, manager and owner when this device could print with one click but still uses the print window; **Not now** hides it on this device for 30 days, key `pos.printer.bannerHiddenUntil`).
- Step 1 **How is your printer connected?** (PRN6) asks for the connection, not the way of printing. On a computer **USB cable to this computer (printer installed in Windows)** comes first and uses the browser print window, because a website cannot see Windows printers (tips on the test step: choose the printer, Paper size 58 or 80 mm, Margins None, Background graphics on; to print without the window make it the Windows default printer and start Chrome with `--kiosk-printing`); then the direct ways this device has (**Serial / COM port**, **Bluetooth printer (BLE)**, shop PC printer), then **Not sure**, which tries the ways in the PRN5a order. Other devices: our Android app -> This app's printer; Android Chrome -> Bluetooth (BLE), Android printer app, shop PC printer; iPhone/iPad -> shop PC printer or the print window (never USB, serial or Bluetooth). The highlighted choice (**Recommended for this device**) keeps the `src/print/detectDevice.js` order (`connectionChoices`, `defaultChoice`, `routeForChoice`).
- Step 2 **Choose printer** (Bluetooth, USB/serial, our app): a website cannot scan for printers on its own, so the printer is picked once from the browser's (or the app's) list. Step 3 **Print test**, then **Did it print clearly?** **Yes, save** keeps it ("Printer ready. Print bill now prints with one click."); **No** shows tips (BLE chunk size, serial speed) and **Try another way** moves to the next way. Cancel puts the earlier setting back.
- iPhone/iPad without a shop PC printer: the helper explains that iPhone and iPad cannot print to Bluetooth printers from the browser and keeps the print window.

## Auto-print and one quiet retry (PRN5b)

- The **Printer on this device** card has two boxes, saved on this device only (`pos.printer` in the browser): **Print the bill as soon as it is paid** (`autoPrintBill`) and **Print the KOT as soon as the order is placed** (`autoPrintKot`). They show only when the device prints straight to a printer (app printer, Bluetooth, USB, shop PC, Android printer app); with the browser print window the card says *Auto-print needs a printer set up on this device.*
- Bill: when a bill that was unpaid in the bill window becomes **Paid in full**, it prints once (`print/autoPrint.js`, once per bill while the page is open). Opening an already paid bill never prints it again. The first print is a normal print (POST /printed), so a later reprint says DUPLICATE.
- KOT: after **Place order** (and after adding a new round to a running tab) the new items' KOT prints once. Saving changes to an order does not auto-print.
- Waiter and kitchen logins never auto-print; only cashier, manager and owner.
- Quiet retry: for the app printer, Bluetooth (BLE) and USB/serial printers a failed send waits 1.5 s (`PRINT_RETRY_MS`) and sends once more before the *Could not print* toast. Setup problems (no printer chosen, USB busy, no printer on the shop PC) show the toast at once.
- Every direct print saves its result on the device (`pos.printer.lastOk`, event `pos-printer-status`) for the printer status chip in the POS header (PRN5b2).
- Printer status chip (PRN5b2, `print/PrinterStatusChip.jsx`): on the POS, when this device prints straight to a printer, a chip shows the printer's name (the paired printer, the Bluetooth name, the USB port, or the way of printing) and a dot: green after the last print worked, red with *Print failed* after it failed, grey before the first print. It changes at once after every print. Tap opens the Printer card (/printer). With the browser print window there is no chip.
- The **Set up printer** helper's last step (*Did it print clearly?*) has the same two auto-print boxes (not for the browser print window). Cancel puts the earlier setting back, boxes included.

## Real-printer test checklist (PRN1 Android)

- Test **58 mm** printer via **Open ESC/POS Print Service** with **Test print** (`Admin ▾ → Billing settings` or `Orders ▾ → Printer`): check the 20 × 20 mm box, Gujarati `"નમસ્તે"`, and Hindi `"नमस्ते"`.
- Print an **English bill** and a **Gujarati bill**, confirm rupee symbols and totals align cleanly.
- Print a **KOT** and multi-round KOT and confirm the cutter (or tear bar) feeds cleanly.
- Verify **auto-print after payment** and `DUPLICATE` marking on second bill print.
