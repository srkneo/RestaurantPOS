# Demo videos for WhatsApp

Short demo videos (about one minute, upright for phones) are made from real screenshots of the app, one per group of outlet types.
Customers who scan the business card QR get a WhatsApp greeting that asks for their business type; the matching video is sent as a quick reply.

| Reply | Group | Screenshots |
|---|---|---|
| 1 | Restaurant / Cafe | `E:\Projects\guide-screens\` (scripts/guide-shots.ps1) |
| 2 | Bakery / Sweet shop | `E:\Projects\guide-screens\bakery\` |
| 3 | Dairy / Fruit and vegetables / Meat shop | `E:\Projects\guide-screens\dairy\` |
| 4 | Takeaway counter / Food truck | `E:\Projects\guide-screens\takeaway\` |

Grocery is not offered until the grocery checkout exists (phase 6).

## Making the screenshots
1. Docker Desktop running.
2. `powershell -ExecutionPolicy Bypass -File E:\Projects\RestaurantPOS\scripts\type-shots.ps1` (about 10 minutes).
   It starts a throwaway copy of the app (port 18080), creates one demo business per type with its demo data
   (Shree Bakery, Krishna Dairy, Spice Corner Takeaway), takes the screens (POS, the How much? window, cart, bill, paid bill,
   orders, stock, day report, menu, kitchen and token screens for takeaway, two phone screens) and removes the copy again.
   The script is `e2e/tests/zz-type-shots.spec.ts`; it is skipped in CI (SHOTS is not 1).
3. The videos are made from those files (crop to readable parts, no test items with odd prices, no screens of features that do not exist).
