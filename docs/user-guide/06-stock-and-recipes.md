# 6. Stock and recipes

## Stock – Menu & stock ▾ → Stock

What it is for: knowing how much milk, paneer, oil, cups… you have, and getting warned before it runs out.

Stock is a feature of the business type (every type has it unless the provider switches it off). Without it the Stock page shows **"Stock is not in your plan. Ask your provider to switch it on."** with no Add stock item or Stock report button, and the day report shows no low stock list. Your stock items and their history are kept and come back when the feature is switched on again.

### Add a stock item (owner/manager)

1. Tap **Add stock item**.
2. Name (e.g. Milk), unit (kg, g, l, ml, pcs, pack, box, dozen), quantity in stock now, and **Warn when at or below** (low level, e.g. 5 l).
3. Save.

### Record what happened (cashier, kitchen, manager)

Tap **Record** on an item and choose:

- **Bought** – quantity, total paid (optional) and **supplier** (optional). The cost per unit is worked out from it.
- **Used** – used by hand (recipes do this automatically).
- **Wasted** – spoilt or thrown away, with a note.
- **Counted (sets the stock)** – after a physical count, type what you actually have; the difference is recorded.
Stock never goes below zero by hand entry.

### Expiry dates (first expiry, first out)

When you record **Bought** for food that goes off you can add the **expiry date** and a **batch** (optional, up to 30 characters; a batch needs a date). The date must be today or later, up to 10 years ahead. Stock bought with an expiry date is kept as a batch. Every use, sale, waste or lower count takes from the batch that expires first (then the oldest delivery); stock bought without a date is used after all dated batches. Stock with no expiry date never shows on the expiry list.

On the Stock page tap **Record**, choose **Bought** and fill **Expiry date (optional)** and **Batch (optional)**. When a batch has expired or expires in the next 7 days, a box at the top of the Stock page lists it under **Expired** or **Expires in the next 7 days**, with the batch, the date, the days left and what is left of it. Tap **Waste** on a line and confirm to record what is left of that batch as waste (the note in **History** says **Expired** with the batch and date). **History** shows the batch and expiry date of each purchase.

### See low stock and history

- Items at or under their low level show a yellow **Low** mark and a message at the top. **Only low stock** filters the list.
- **History** shows every change: when, what, change, quantity after, note (and token number for recipe use).

> 📷 Screenshot: Stock page with Low mark and Record dialog
> 

## Recipes – Menu & stock ▾ → Menu → Recipe

What it is for: stock goes down by itself when you sell.

Recipes need the Recipes feature (a dairy does not have it unless the provider switches it on). Without it the Recipe window shows **"Recipes is not in your plan. Ask your provider to switch it on."** and Save recipe stays greyed out. Saved recipes are kept.

1. On the Menu page tap **More** → **Recipe** next to a dish.
2. Add stock items and how much **one portion** uses, e.g. Masala Chai: Milk 0.15 l, Sugar 0.01 kg.
3. **Save recipe**.
When an order is completed (paid and served), its portions are taken from stock as **Used** with the token number. Sales are never blocked: stock can show below zero until your next count.

**Items sold by kg or litre** (for example paneer, milk or curd in a dairy): the recipe says what **1 kg sold** or **1 litre sold** uses, and the Recipe window says so. Each sale takes only the amount sold: 250 g of paneer whose recipe is Paneer 1 kg takes 0.25 kg; 1.5 L of milk whose recipe is Milk 1 l takes 1.5 l. Amounts are kept to 3 decimals (5 g = 0.005 kg).
**Sell straight from stock** (paneer from the block, loose milk, curd cups) - Menu & stock ▾ → Menu → **More** → **Sell from stock**: choose the stock item under **Takes from stock item** and tap **Save link**. Only stock items counted in the unit the item is sold in are offered (sold by kg → stock in kg, by litre → stock in l, by piece → stock in pcs). No stock item yet? Tap **Create stock item**: a small window shows the item's name and unit (fixed); enter **Quantity in stock now** (needed, 0 or more, up to 3 decimals, e.g. 5 or 2.125) and, if you like, **Warn when at or below**, then tap **Create and link**. The stock item is made with that quantity (one **Opening stock** line in its history, like Add stock item on the Stock page) and linked at once. **Cancel**, the X or Esc makes nothing. When an order is completed each sale takes exactly the amount sold: 100 g of paneer takes 0.1 kg, 2 curd cups take 2. An item has either a recipe or this link, not both: the window then says **"This item already has a recipe. Remove the recipe first."** Choose **None (not taken from stock)** and **Save link** to stop it. The button is there only when your business has the Stock feature (a dairy has it). A recipe with quantity 1 of the same stock item still works too; before v2.5.1 such a sale took the whole recipe amount (1 kg for 250 g), so if your stock looks too low, correct it with a count.
**Credit notes put stock back.** A credit note (it cancels a bill of an earlier day) puts back exactly what that sale took from stock, for items sold straight from stock and for recipes. The stock history shows it as **Put back (credit note)** with the bill number, and the stock report's **Used** goes down by the same amount. It happens once per bill. Sales made before this update are not put back; correct them with a count if needed.
A **voided** bill (same day) keeps the stock that was taken, because the order can be billed again; if the goods really came back, record it with a count. A cancelled order never takes stock (orders can only be cancelled before cooking).
This happens only while your business has the Recipes feature. Without it (for example a dairy) sales work as usual but nothing is taken from stock; orders completed in that time are not taken later when the feature is switched on.

## Stock report – Stock → Stock report (owner/manager)

What it is for: what you spent, used and wasted, and what your shelf is worth.

- Choose dates (last 7 days by default) and tap **Show**.
- Totals: **Bought for**, **Wasted worth**, **Stock value now** (using each item's last purchase price).
- Per item: bought, cost, used, wasted, in stock, value.
- Per supplier: number of purchases and amount.

## Low stock on the day report

The day report lists low items and adds them to the WhatsApp summary, so the owner sees what to buy tomorrow.
