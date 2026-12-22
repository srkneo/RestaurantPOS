# Grocery accuracy and update tests (INT2, INT3)

A shop runs on these figures, so the tests check them against numbers worked out by hand, on real PostgreSQL through the real API.

| Test file | What it checks |
| --- | --- |
| `RestaurantPOS.Tests/GroceryBook.cs` | The two fixed shop days below, and the checks of the reports, the stock and the khata |
| `GroceryAccuracyPostgresTests.cs` (INT2) | Each bill, the sales report, GST by HSN and rate, the GST file, top products, stock, stock value and khata |
| `UpgradePostgresTests.cs` (INT3) | A shop saved by version 3.0.0 (`Data/shop-v3.0.0.sql`) is updated to the newest version: no row lost, every figure the same, billing goes on |

If you change the book, work the numbers out again by hand and change this page in the same pull request. Never copy an expected number from a test run. Never edit `shop-v3.0.0.sql`; a later version gets its own file.

## The book

Time zone Asia/Kolkata, the business day starts at 4 AM. Prices include GST.

| Product | HSN | GST | MRP | Price |
| --- | --- | --- | --- | --- |
| Book Rice (loose, kg) | 1006 | 5% | 90 | 84 |
| Book Biscuit | 1905 | 18% | 30 | 29.50 |
| Book Soap (offer: buy 2, get 1 free) | 3401 | 5% | 42 | 42 |
| Book Oil | 1508 | 5% | 160 | 157.50 |
| Book Milk | 0401 | 0% | 33 | 33 |

Supplier bills: ST-101 (rice 50 kg at 60, biscuit 40 at 20, soap 30 at 30), JO-7 (oil 12 at 130, milk 20 at 30), ST-118 (rice 10 kg at 62.50, so the rice cost is 62.50 from then).

| Bill | Time | Items | Before discount | Discount | Round off | Total | Paid |
| --- | --- | --- | --- | --- | --- | --- | --- |
| G1 | Fri 11 Dec 10:00 | Rice 2.5 kg 210, Biscuit 2 59 | 269 | 0 | 0 | 269 | Cash 500, change 231 |
| G2 | Fri 11 Dec 18:00 | Soap 3 (one free) 84, Oil 1 157.50, Milk 2 66 | 307.50 | Member 10% = 30.75 (8.40 + 15.75 + 6.60) | +0.25 | 277 | UPI 277 |
| G3 | Sat 12 Dec 02:30, business day Fri | Rice 1 kg 84, Biscuit 1 29.50 | 113.50 | 0 | +0.50 | 114 | Khata 114 (Ramesh Patel) |
| G4 | Sat 12 Dec 11:00 | Oil 2 315, Soap 1 42 | 357 | 0 | 0 | 357 | Cash 157, UPI 200 |
| G5 | Sat 12 Dec 19:00 | Rice 5 kg 420, Milk 4 132 | 552 | 0 | 0 | 552 | Cash 200, khata 352 (Ramesh Patel) |

- Sat 12:00: one soap of G2 comes back, 75.60 / 3 = 25.20 by UPI. Sat 20:00: 1 kg rice of G5 comes back, 84 off the khata.
- Ramesh pays 100 cash (Sat 17:00) and 50 by UPI (Sat 20:30).
- 2 milk are damaged; the biscuits are counted as 36 (37 by the bills).
- Never counted: a held bill, and 10 kg rice sold at the second shop.

## Reports, 11 to 12 Dec

| Figure | Worked out | Expected |
| --- | --- | --- |
| Sales | 269 + 277 + 114 + 357 + 552 | 1569 in 5 bills (Fri 3 for 660, Sat 2 for 909) |
| You saved | 16 + 75 + 6 + 5 + 30 | 132 |
| Cash, UPI, khata on bills | 269 + 157 + 200; 277 + 200; 114 + 352 | 626, 477, 466 (together 1569) |
| Returns | 25.20 + 84 | 109.20 |
| Net sales | 1569 - 109.20 | 1459.80 |
| Cash in | 626 + 100 | 726 |
| UPI in | 477 - 25.20 + 50 | 501.80 |

| HSN | GST | Taxable | Tax | CGST + SGST | Total |
| --- | --- | --- | --- | --- | --- |
| 0401 | 0% | 59.40 + 132 = 191.40 | 0 | 0 | 191.40 |
| 1006 | 5% | 200 + 80 + 400 - 80 = 600 | 30 | 15 + 15 | 630 |
| 1508 | 5% | 135 + 300 = 435 | 6.75 + 15 = 21.75 | 10.88 + 10.87 | 456.75 |
| 1905 | 18% | 50 + 25 = 75 | 13.50 | 6.75 + 6.75 | 88.50 |
| 3401 | 5% | 72 + 40 - 24 = 88 | 3.60 + 2 - 1.20 = 4.40 | 2.20 + 2.20 | 92.40 |

The totals add up to 1459.05; with the round off of 0.25 and 0.50 that is the net sales of 1459.80.

| Stock | Worked out | Left | Cost | Value |
| --- | --- | --- | --- | --- |
| Rice | 60 - 8.5 + 1 | 52.5 kg | 62.50 | 3281.25 |
| Biscuit | counted | 36 | 20 | 720 |
| Soap | 30 - 4 + 1 | 27 | 30 | 810 |
| Oil | 12 - 3 | 9 | 130 | 1170 |
| Milk | 20 - 6 - 2 | 12 | 30 | 360 |

Stock value: 6341.25 at cost, 8419.50 at the selling price, 8775 at MRP. Khata of Ramesh: 114 + 352 - 84 - 100 - 50 = 232.

## The restaurant part of the version 3.0.0 shop

The same database holds five restaurant bills of the same two days (444, 529, 210, 126 and 420), a void bill and a credit note of 210: items 1740, discount 96, taxable 1644, CGST and SGST 42.40 each, total 1729, net 1519.
