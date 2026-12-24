# Real device tests

The automatic tests use no real printer, scanner or scale. Do these once with each model before you sell with it. Write the
model, the date and Pass or Fail in the table at the end. A case for a part that is not released yet waits for its version.

## Bill printer (58 mm and 80 mm)

- **HW-01 First print.** Settings, Printer on this device, Set up printer, Print test. Expected: the test prints and is cut.
- **HW-02 Whole bill.** Pay a bill with 10 items, two GST rates and a discount. Expected: nothing is cut off at the sides, the
  amounts are in line, and the total is easy to read.
- **HW-03 Gujarati and Hindi.** Give a product a Gujarati name and print. Expected: the letters are right, no boxes.
- **HW-04 Long bill.** Print a bill of 100 items. Expected: it prints to the end without a pause of more than a few seconds.
- **HW-05 Paper runs out (neg).** Take the paper out and pay a bill. Expected: the bill is saved; it prints again with Reprint.
- **HW-06 Printer off (neg).** Switch the printer off and pay. Expected: the bill is saved and a message says it did not print.
- **HW-07 Next morning.** Switch printer and PC off and on. Expected: the first bill prints without a new setup.
- **HW-08 UPI QR on paper.** Scan the QR on the bill with two UPI apps. Expected: the right shop and amount.

## Barcode scanner (USB and Bluetooth)

- **HW-10 Scanner page.** Open **Barcode scanner** and scan a pack. Expected: **Your scanner works** and the name of the product.
- **HW-11 Twenty products.** Scan 20 different packs one after the other. Expected: 20 lines, none missed, none twice.
- **HW-12 Fast scanning.** Scan the same pack 10 times quickly. Expected: quantity 10.
- **HW-13 Curved, shiny and small packs.** Shampoo, chips, a pen. Expected: each reads within two tries.
- **HW-14 Cursor elsewhere.** Click on the quantity box, then scan. Expected: the product goes on the bill, the quantity stays.
- **HW-15 Unknown barcode (neg).** Scan a pack that is not in the list. Expected: a clear message and nothing on the bill.
- **HW-16 Bluetooth sleep.** Leave a Bluetooth scanner for 15 minutes, then scan. Expected: it works after waking up.
- **HW-17 Phone camera.** On an Android phone and on an iPhone tap the camera button at the counter and scan 5 packs. Expected: each one beeps
  and is on the bill once; in the evening the **Light** button helps.
- If nothing happens at the end of a scan, set the scanner to send Enter after the code (a page in its booklet).

## Weighing scale with labels

- **HW-21 Weight label.** Weigh 750 g, print the label, scan it. Expected: 0.750 kg of the right product.
- **HW-22 Price label.** The same with a scale that prints the price. Expected: the bill is within a rupee of the label.
- **HW-23 Damaged label (neg).** Wrinkle a label and scan. Expected: it reads, or it says that the label can't be read.

## Labels for the shelf and own packs

- **HW-31 Label sheet.** Print a sheet of labels. Expected: they fit the stickers.
- **HW-32 Scan back.** Scan a printed label from the shelf. Expected: the right product.

## Cash drawer (when the Cash drawer setting is on the Printer page)

- **HW-41 Cash.** Take a cash payment. Expected: the drawer opens.
- **HW-42 UPI (neg).** Take a UPI payment. Expected: it stays shut.

## Customer screen

- **HW-51 Second screen.** Open the customer screen on the second monitor and make a bill. Expected: every item shows at once,
  then the total and the UPI QR.

## Slow PC and bad internet

- **HW-61 Old PC.** Use the oldest PC the shop has (4 GB memory). Expected: a scan shows in under a second.
- **HW-62 Phone hotspot.** Work for 10 minutes on a phone hotspot. Expected: no bill is lost or saved twice.
- **HW-63 Power cut.** Pull the plug in the middle of a bill. Expected: paid bills are all there; only the open bill is gone.

## Results

| Date | Device and model | Connection | Cases | Pass or Fail | Notes |
|---|---|---|---|---|---|
| | | | | | |
