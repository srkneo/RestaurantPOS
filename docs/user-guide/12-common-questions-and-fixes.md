# 12. Common questions and fixes

**The table still shows busy after payment.** That is on purpose: guests may still be sitting. Tap **Customer left** in the table grid.

**Guests want more after the bill was printed.** Add the items to the same table on the POS; they join the same token and bill. Print the bill again. If any money was already received, start a new order.

**Guest is ₹3 short and there is no change.** Record what they paid, then **Waive small change**. Limit set in Admin ▾ → Billing.

**"Take payment or void the bill" / "already paid" message.** The bill has a payment, so it cannot change. Make a new order for extra items.

**Discount refused.** It is above the cashier limit: a manager types their PIN.

**A dish should not be sold today.** Menu → switch **Available** off.

**Stock shows below zero.** Recipes took more than was recorded as bought. Record the purchase or do a **Counted** entry.

**Reports "Today" shows last night after midnight.** Correct: the business day starts at 4 AM.

**The internet went off.** On cloud, the POS keeps orders and sends them when the internet is back (do not close the browser). On a shop PC, billing works fully offline. The yellow bar **No connection to the server** comes only when the POS itself does not answer. On a shop PC that means: the shop PC is off or just starting, so wait about a minute.

**Bill prints in the wrong language or size.** Admin ▾ → Billing → Bill and KOT language / Paper width.

**Forgot password.** Owner: Forgot password? on sign-in. Staff: the owner resets it on Admin ▾ → Staff.

**Change my own password.** Owner and manager: Admin ▾ → Security. Cashier and waiter: the key button at the top right → type the current
password and the new one twice → **Change password**. Other devices with this sign-in are signed out.

**Dark or light screen.** Press the moon at the top of the page; the sun makes it light again. On a phone it is inside **Menu**. Each device keeps
its own choice. Bills, labels, and the pages for your guests stay light.

**Sign in without the password every time (shop PC).** Sign in once with the password; the POS then asks for a PIN of 4 to 6 digits for this
device. Next time tap your name and type the PIN. Pressed **Not now**? Do it under **Change password**, where the PIN can also be removed.
A new password ends the PIN. Without a PIN the shop PC still fills in the email of the last sign-in, so you type only the password; for
somebody else, type over the email. The website (vyompos.in) always asks for the password.

**"Too many wrong tries. Try again in mm:ss" or "This account is switched off" or "This business is switched off."** Five wrong passwords lock sign-in for 15 minutes with a live countdown. Wait until `00:00` or ask the owner to tap **Unlock** on **Admin ▾ → Staff** (owners ask support). After the owner or support unlocks you, just sign in again, even while the countdown is still running. If an account or business is switched off, the message shows after typing the right password — ask the owner or support to enable it again. An expired subscription never blocks sign-in (only new orders and bills stop).

**Subscription stopped banner.** Pay by UPI/bank transfer and send the reference to support; service resumes as soon as the payment is recorded.

**A menu item is missing, or a page says "This feature is not in your plan. Ask your provider to switch it on."** The features of your business (tables, QR ordering, feedback, reservations, expenses, kitchen and token screens, stock) are set by your provider for your business type and plan. Pages of a feature you do not have are left out of the menu, and opening their address shows this message. Ask your provider to switch the feature on; your saved data is kept and comes back.

**A red "Support session" banner shows.** Your provider signed in as Support to help you. It ends after 2 hours (or when support taps **End support session**); payments, refunds, voids and password changes are blocked meanwhile, and every change is in **Admin ▾ → Activity log** with a *Support* badge. To refuse support logins, untick **Allow support access** in **Admin ▾ → Settings**.

**Tapping an item sold by kg or litre seems to do nothing.** From v2.5.1 it opens the **How much?** window over the POS (page 3). On an older version, scroll to the bottom of the page.

**Screen shows "Something went wrong on this screen."** Tap **Reload** to refresh the screen (the crash details are already sent to support).

**Need help.** Tap **?** → Help, or call/WhatsApp support (hours shown there).

## The Help box

- Press **Alt+H**, or tap **Help** on top of any page.
- Type your question in your own words: English, Gujarati or Hindi, also in English letters (*bill chhapatu nathi*).
- **Up** / **Down** pick a question, **Enter** opens its answer, **Esc** closes Help.
- The answer has short steps with the names from your screen. **Open ...** takes you to the page. Open Help again there: the steps are still shown.
- Nothing found? Tap **Ask us on WhatsApp** or call. WhatsApp gets only your question, the page and the version, never names or bills.
- Help shows only answers about pages that you may open, and works without internet too.
- **Ask about your own shop too:** *why was order 45 not taken*, *is bill 120 paid*, *bill of 98250 12345* (or *bill of mobile 2345*, the last digits), *who gave this discount*, *is table 5 free*, *price of tea*, *how much sugar is left*, *which bills are on hold*. Press **Enter** on the line **Look up: ...**. No number, or more than one fits? Help shows a list and you tap the right one; it never guesses.
- Looking up changes nothing, and everybody sees only what they see on the pages: a waiter no bill amounts, a grocery cashier no stock, and only the owner who cancelled an order (it is in the activity log). It needs the connection to the server.
- **Help can also do some things for you.** Type what you want and press **Enter**: *cancel order 45*, *move table 5 to 7*, *change the quantity of cola in order 45 to 3*, *change the price of paneer to 220*, *mark paneer sold out*, *make paneer available*, *delete paneer roll*. At the grocery counter also *set stock of sugar to 45* and *remove held bill of Meena*. Help first shows a **card** with **now → after** and what else happens. Nothing is changed until you press **Yes, do it**; **No** is chosen, so **Enter** alone does nothing.
- If something changed while the card was open, nothing is done and you see the new card. A reason, a manager PIN and your role count the same as on the pages. The dishes and the total of a bill that is made, refunds, tax, staff and passwords are never changed from Help, and never many things at once.
- **Money that was typed wrong** can be put right the same way: *bill 120 was UPI not cash*, *milk expense was 50 not 500*, *delete the gas expense*. At the grocery counter also *take back khata payment of Ramesh*, *cancel supplier bill ST-7*, *put 500 in the drawer* and *take 200 out of the drawer for milk*. The rules are those of the pages: payments and expenses of today only, the manager PIN for a payment, the owner or a manager for the khata and supplier bills. The wrong line always stays next to its correction. Taking out an expense, a khata payment or a supplier bill has no Undo, and neither has a bill that was paid half in cash and half by UPI; the card says so before you press **Yes, do it**.
- **Commands:** type **/** in the box, or tap **Commands: type /**, and a list of everything you may do opens above it. A few letters make it shorter (*/can*, */bhav*). Choose with the arrow keys and **Enter** or **Tab**, or tap it. The command stays in the box and grey words say what to type next, for example *cancel order: 45* or *change price: paneer 220*. The first letters of a command show the list too, without **/**; **Up** goes into it and **Esc** closes it. Whole sentences work as before.
- **Tell us something:** type *problem: ...*, *idea: ...* or *feedback: ...*, or a sentence like *I found a problem* or *bill print is too small, please repair*. Help shows a card with your exact words and the kind (**Problem**, **Idea**, **Other**); both can still be changed. Only **Yes, send** sends it, with the name of the page. A question that Help can't answer has the button **Send this to AllInOne POS** for the same card. On a shop PC without internet it is kept and goes out by itself later. Leave out passwords and numbers of customers.
- **Undo:** right after the change, or later under **Changes made here** (at the bottom of the Help box, or type *undo*). Undo shows a card too. It is refused when the bill is made, the day is over or somebody changed it again; Help then says what to do instead. Every change and every undo stays in this list and in the **Activity log**; no line can be changed or deleted, also not by the owner.
- **Find the answer** (only where the AI helper is on): type a whole sentence and press **Enter**. The AI picks the best of our ready answers, or asks one short question back. It never writes steps of its own. No answer found, or slow internet? Help goes on with the usual list.
- A question without an answer is kept for 90 days, without names and long numbers, so that we can answer it. On a shop PC it stays on the PC: the owner sees the list in **Admin ▾ → Licence** and can send it on WhatsApp.
- Something is wrong, or could be better: open **Send feedback** (owner and manager: **Admin ▾ → Send feedback**; everybody: **About → Send feedback**), choose **Problem**, **Idea** or **Other**, write a few words and press **Send**. It goes straight to the people who make the software, with your business, name, mobile number and version. The state (**New**, **In work**, **Done**) and the answer stand below on the same page. On a shop PC without internet it is kept and goes out by itself.

## Terms of service and tax records

The **Terms of service** and the **Privacy policy** are linked at the bottom of the front page and on the signup and price
pages. The most important points: you answer for your own taxes and licences; every sale has to be entered; an issued bill
can't be deleted, only voided with a reason or corrected with a credit note; export your records for your accountant before
you leave.
