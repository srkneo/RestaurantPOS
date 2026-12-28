# 9. Guests: table QR ordering and feedback QR

## Table QR ordering

What it is for: guests order from their own phone; the table number is known automatically.

1. Print the QR sheet (Menu & stock ▾ → Tables → **Print QR sheet**) and stick each QR on its table.
2. The guest scans, sees the menu with search and category buttons, adds dishes and sends the order.
3. Depending on settings the order goes straight to the kitchen or waits for staff to confirm.
4. More orders from the same table are added to the table's open token. Guests also have **Call waiter** and **Ask for bill** buttons.
5. Once the bill is printed, the QR asks guests to call staff to add more.

Each QR contains a secret code (not just the table number). If a code leaks, regenerate it on the Tables page.

QR ordering is a feature of the business type and needs tables. Without it **Table QR codes** shows **"QR ordering is not in your plan. Ask your provider to switch it on."** instead of the codes and the switch; a guest who scans an old QR still sees the menu but cannot order or call ("Ordering by QR is off here. Please call the staff."). The codes are kept and work again when the provider switches the feature on.

![What a guest sees after scanning the QR code of the table](img/guest-menu.jpg)

## Feedback QR on the bill

See page 8. Guests rate 1–5 stars; no login needed. Turn it on under **Admin ▾ → Store**, part **Feedback QR on bills**.

Feedback is also a feature of the business type. Without it bills print without the feedback QR, an old feedback link says the page is not found, and **Guest feedback** and the feedback switch show **"Feedback is not in your plan. Ask your provider to switch it on."** Ratings already given are kept.
