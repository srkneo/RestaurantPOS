# 4. Kitchen screen and token screen

The kitchen screen and the token screen are features of the business type, set by your provider (a simple counter shop such as a bakery, dairy or pan shop usually has neither). Without them **Kitchen ▾** is not in the menu and a paid order closes at once.

## Kitchen screen – Kitchen ▾ → Kitchen

What it is for: the kitchen sees every order the moment it is placed, without paper.

- Each ticket shows the token, table or customer name, items with sizes/extras and notes (e.g. Jain).
- Each ticket shows the order type (**Dine in** or **Takeaway**, each in its own colour), the table or customer, the KOT number (token and round, for example **KOT 12-2** is the second round of token 12), who placed the order (**By** waiter, captain or cashier) and a live **MM:SS** timer since the order or its newest round was placed.
- A ticket is green while it is new, turns orange (**Late**) after the owner's late time and red (**Very late**) after twice that. Set it in **Admin ▾ → Settings → Kitchen: late after (minutes)** (1-120, default 15). The colour line at the top of the kitchen screen shows what each colour means.
- When the kitchen screen is reloaded, a ticket's timer counts from the order time again (the time of a newer round is kept only while the screen stays open).
- Tap to move a ticket: **Preparing** → **Ready**. Ready tokens stay in a **Ready tokens** bar below with a **Call again** button when the guest has not collected yet. A new round on an open table shows as a new ticket for the same token.
- With kitchen stations, each station can see only its own items and prints its own KOT.
- A kitchen tablet can stay signed in for days (kitchen device login).

![The kitchen screen](img/kitchen.jpg)

## Put the kitchen screen on a TV or tablet

1. On the TV or tablet, open the website and tap **Use this screen as a kitchen screen** under the sign-in form. A big 6-digit code appears with a countdown; a new code comes by itself every 10 minutes.
2. On your phone (owner): **Admin → Staff → Pair kitchen screen**, type the code (spaces are fine), give the screen a name (for example **Kitchen screen 1**) or choose **Replace an existing kitchen screen**, then **Pair**.
3. Within a few seconds the TV opens the kitchen screen. It stays signed in for 30 days.

To stop a screen: **Admin → Staff**, find the screen and tap **Sign out this screen**. Within a minute it goes back to the sign-in page. A wrong code is refused; after 5 wrong codes in 10 minutes, wait 10 minutes.

## Hand over a ready token

- Under **Ready tokens** each token has **Call again** and **Handed over** (dine-in: **Food delivered**). Tap **Handed over** when the customer has the food: the order closes and the token leaves the token screen. The same button is on the **Orders** page.
- **Ready** pressed by mistake? Tap **Not ready yet** beside the token under **Ready tokens**: the ticket is back on the kitchen screen as
  Preparing, and the token screen shows it as preparing again.
- A ready token leaves the token screen and the kitchen's **Ready tokens** after **15 minutes** if nobody taps **Handed over**. Change the time in **Admin ▾ → Settings → Show ready tokens for (minutes)** (1-240).
- For a touch screen in a busy kitchen choose **Admin ▾ → Settings → Touch size → Large**: wider tickets, bigger token numbers and dish names, and bigger **Start**, **Ready**, **Call again** and **Handed over** buttons.

## Use a TV remote or a keyboard on the kitchen screen

- The oldest ticket is chosen when the screen opens; it has a thick green ring.
- **Arrow keys** move to the next or previous ticket. **OK** on the TV remote (or **Enter** on a keyboard or USB number keypad) does the ticket's next step: **Start cooking**, then **Mark ready**. When a ticket leaves, the next one is chosen.
- **Number keys 1-9** jump to that ticket (1 = the oldest).
- Keys do nothing while a window is open or while you type in a box.
- The kitchen screen and the token screen keep the display on while they are open (on browsers that support it), so the TV or tablet does not go to sleep.

## Token screen – Kitchen ▾ → Token screen

What it is for: a TV or tablet facing guests showing which tokens are ready to collect and calling them out loud.

- Tokens appear when the kitchen marks them Ready, chime and speak twice (for example "Token 12 ready" in English, Hindi or Gujarati, configured in **Admin ▾ → Settings**), and flash on the screen.
- Tap **Tap to turn on sound** once after opening the page on a TV or tablet (browsers block sound until tapped), and check your TV or speaker volume.
- Staff can tap **Call again** on the kitchen screen or on Ready takeaway orders on the **Orders** page to repeat the call (up to once every 10 seconds per order).
- They disappear when staff tap Food delivered / Handed over, or automatically after 15 minutes.
- Put it full-screen on a spare screen near the counter. **Back to POS** at the top goes back (a kitchen login sees **Back to kitchen**).

![The token screen for guests](img/token-screen.jpg)
