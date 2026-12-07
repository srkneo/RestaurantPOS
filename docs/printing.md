# Direct printing and receipt formats

AllInOne POS turns every bill, KOT, credit note and day report into printer bytes on one shared path (`ClientApp/ClientApp/src/print/`), while keeping the browser print window as the default.

## How direct printing works

1. The POS buttons call `printDocument({ kind, id, round, date })` in `src/print/directPrint.js`.
2. On the default **Browser print window** route, it opens `/print/...` and triggers `window.print()` just as before.
3. On a direct thermal printer route (`Android`, `BLE`, `USB/Serial`, `Shop PC`, or the Android app), `receiptBytes.js` renders the same React receipt layout (`BillReceipt`, `KotTicket`, `CreditNoteReceipt`, `DayReport`, `TestReceipt`) to an off-screen canvas via `html-to-image`, converts pixels to monochrome dots (384 px for 58 mm, 576 px for 80 mm), and packs `GS v 0` bitmap chunks (up to 255 rows each) followed by feed and partial cut (`GS V 1`).
4. Why Gujarati and Hindi print as images: low-cost 58 mm and 80 mm thermal printers do not ship Gujarati or Devanagari code pages in firmware. Rendering the receipt to an image prints crisp Gujarati, Hindi and `₹` totals identically on every printer.
5. Device printer settings are stored only on that phone/tablet/PC in `localStorage` (`pos.printer`) so one till can use a thermal printer while the office laptop uses browser print.

## Routes

| Route | Where it works | Target feature |
| --- | --- | --- |
| Browser print window | All phones, tablets and PCs (default) | PRN0 |
| Android printer app | Android phones/tablets via Open ESC/POS Print Service | Done (PRN1) |
| Shop PC printer | Local shop PC edition (`Licence:Required`, LAN/USB) | PRN4 |
| Bluetooth BLE printer | Android / desktop Chrome with Web Bluetooth | PRN2 |
| Built-in printer (app) | AllInOne POS Android app wrapper | APP1a |
| USB / serial printer | Desktop Chrome / Edge (`Web Serial` / `WebUSB`) | PRN3 |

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

## Real-printer test checklist (PRN1 Android)

- Test **58 mm** printer via **Open ESC/POS Print Service** with **Test print** (`Admin ▾ → Billing settings` or `Orders ▾ → Printer`): check the 20 × 20 mm box, Gujarati `"નમસ્તે"`, and Hindi `"नमस्ते"`.
- Print an **English bill** and a **Gujarati bill**, confirm rupee symbols and totals align cleanly.
- Print a **KOT** and multi-round KOT and confirm the cutter (or tear bar) feeds cleanly.
- Verify **auto-print after payment** and `DUPLICATE` marking on second bill print.
