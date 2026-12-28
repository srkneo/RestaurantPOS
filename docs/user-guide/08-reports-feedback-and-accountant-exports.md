# 8. Reports, feedback and accountant exports

## Reports – Reports ▾ → Reports (owner/manager)

What it is for: how the business is doing.

1. Choose **From / To** or tap **Today**, **Last 7 days**, **This month**. Today follows the business day (starts 4 AM).
2. You see: bills, sales, discounts, GST, net sales, sales by day, item, category, payment method, hour and staff, expenses, and guest rating. At the end, **Guests** (when the number of guests is asked on the POS): guests, dine-in bills, **Average per guest** and guests by day. Bills without a number of guests are not in the average; the page says how many.
3. Downloads for your accountant:
    - **Download GST bills (CSV)** – every bill with GST split, for returns.
    - **Download sales (CSV)** – sales lines for Excel.
    - **Download for Tally (XML)** – import into Tally: one sales voucher per day with Cash, UPI, CGST, SGST and round off ledgers; credit notes too.
4. **GST report** (below the sales tables, same days): GST bills, taxable value, CGST, SGST, GST on credit notes and **Net GST (after credit notes)**, sales outside GST (alcohol) and bills of supply (composition, only when you have them); then **GST bills by rate**, **B2C (no customer GSTIN) by rate**, **B2B bills (customer GSTIN)**, **Credit notes** (counted on the day they are made) and **Bill and credit note numbers** (first and last number, issued, cancelled). Void bills are left out of the totals but counted as cancelled.
5. **GSTR-1 for a month**: pick the **GSTR-1 month** (it starts at the month of the shown days) and tap **Download GSTR-1 (JSON)** for the GST offline tool or **Download GSTR-1 (Excel CSV)** for your accountant. The JSON needs your GSTIN: without it the page says *Add your GSTIN in Store first: GSTR-1 is filed for a GSTIN.* and only the CSV can be downloaded. With no month picked the page says *Pick a month to download GSTR-1.* Check the figures with your CA before filing. Swiggy/Zomato orders get their own section when that link comes (ONL4).

![Sales reports](img/reports.jpg)

## Sales analysis – Reports ▾ → Analysis (owner/manager)

Use **Analysis** to compare sales trends across up to two years (pick **This week**, **This month**, **Last month**, **This year**, **Last 12 months**, or **Custom** dates and **Day / Week / Month / Year** grouping). Every chart has a **Show as table** button.

- **Sales over time**: bar chart of net sales for each day, week, month, or year bucket.
- **Top items share / Categories / Payment methods**: donut charts showing revenue split by top dishes, categories, and Cash/UPI methods.
- **Top items share** shows the 6 dishes with the most sales by amount and groups the rest as **Other (N items)**. Every entry shows amount, quantity and % share; click **Other** to see the dishes inside it. **Show as table** lists every dish (no Other row) with a **Total** row. Item amounts are price x quantity before bill discounts, tax and credit notes, so the total equals the **Sales** tile only when there is no discount, tax or credit note. **Categories** works the same way: the chart groups small categories as **Other (N categories)** and the table lists every category.
- **Weekdays vs weekend**: compares average sales per day on Monday–Friday against Saturday–Sunday so you can spot weekend peaks and stock accordingly.
- **Day of week / Hours of the day**: shows which days bring higher average revenue and which hours have the most bills.
- **Selling more / less than before**: lists dishes whose quantity rose or fell most compared with the previous period (ignoring tiny items with fewer than 5 sold in both periods).

## Day report (Z report)

From **Reports ▾ → Day report (Z report)** or from Day close: the end-of-day summary as it prints, with **Print Z report** and **Share on WhatsApp**.

## Feedback – Reports ▾ → Feedback

What it is for: what guests think.

- If the feedback QR is on (**Admin ▾ → Store**, part **Feedback QR on bills**), every bill has a QR. Guests scan it and give 1–5 stars and a comment.
- The Feedback page lists them with filters by stars; the average shows on reports and the day summary.
- Happy guests (4–5 stars) are shown your **Google review** link if you set one.

## Credit notes

If a paid bill must be cancelled (e.g. refund), a manager makes a **credit note** with a reason and refund method. The original bill stays; the credit note cancels it in reports and Tally.

## Activity log

For a change in the settings the log lists only what really changed, for example *UPI ID: old@upi → new@upi; Paper width: 80 → 58*.

**Admin → Activity log** (owner only; managers, cashiers, waiters and kitchen staff do not see it) lists every change, newest first: **when**, **who** (the staff email, or *system*), **what** (for example *Changed · Menu item #5*) and the **details** (for example *Price: 18 → 20*). Use **Type** to show one kind of change only (menu items, tables, staff, cancellations, support ...). Rows of a **support session** are highlighted in yellow with a *Support* badge, so you always see what support did in your business. The page shows the latest 500 changes, 20 per page.
