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
| Android printer app | Android phones/tablets via Open ESC/POS Print Service | PRN1 |
| Shop PC printer | Local shop PC edition (`Licence:Required`, LAN/USB) | PRN4 |
| Bluetooth BLE printer | Android / desktop Chrome with Web Bluetooth | PRN2 |
| Built-in printer (app) | AllInOne POS Android app wrapper | APP1a |
| USB / serial printer | Desktop Chrome / Edge (`Web Serial` / `WebUSB`) | PRN3 |

## Real-printer test checklist

- Test **58 mm** and **80 mm** width using **Test print** (`Admin ▾ → Billing settings` or `Orders ▾ → Printer`): check the 20 × 20 mm box, Gujarati `"નમસ્તે"`, and Hindi `"नमस्ते"`.
- Print an English bill and a Gujarati bill, confirm rupee symbols and totals align cleanly.
- Print a multi-round KOT and confirm the cutter (or tear bar on non-cutter printers) feeds properly after the ticket.
- Verify auto-print and `DUPLICATE` marking on second bill print.
