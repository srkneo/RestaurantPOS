# 17. Shop PC on Windows: billing without internet

With the **Shop PC** version the POS, the database and all bills are on one Windows PC in your shop. Billing, KOTs, printing and
reports work with the internet cable pulled out. Other tills, tablets and kitchen screens use the same PC over the shop's
Wi-Fi or network.

Take it when your internet is often away. With good internet the normal version is easier: your bills are safe in the
cloud, and you see them from home.

## What you need

- A Windows 10 or Windows 11 PC (64-bit) with 4 GB memory, better 8 GB, and 5 GB free space on an SSD.
- A UPS, so a power cut does not switch the PC off in the middle of a bill.
- A USB disk or pen drive for the backups.
- Internet while you install. No licence key is needed: the first 30 days are free.

## Install it

1. On the PC open **vyompos.in**, press **Download** on top and choose your kind of business under **Windows PC, works without internet**.
   You can also copy the file with a
   USB stick.
2. Open the file. When Windows says **Windows protected your PC**, click **More info**, then **Run anyway**. Then Windows
   asks for the administrator: click **Yes**.
3. Click **Next**, **Install** and **Finish**. It takes a few minutes. There is nothing to choose.
4. The POS opens and asks for the name of your shop, the kind of business, your name, email, mobile number and a password. Write
   the password down. Press **Start**.
5. The **30-day free trial** starts by itself and you can make bills. No internet at that moment? Press **Start 30-day free trial**
   under **Admin → Licence** later.
6. The page **Setup** shows what is left: items, printer, staff. Go through it from the top.

## Pay for a year

1. Open **Admin → Licence → Buy 1 year**. From 14 days before the end it is open already. It shows the price for your kind of business
   and a QR code.
2. Scan the code with any UPI app and pay. Come back and press **I have paid**, then **Yes, I paid**.
3. The year starts at once, after the days you still have. We compare it with our bank. If no money came, the licence goes back to
   its old end date.

When the time is over the PC makes no new bills. All old bills, reports and backups stay, and you can still pay.

**The PC checks its licence once a month** by itself, whenever there is internet. After 30 days without internet you see a yellow
line, and after 45 days billing stops until the PC was online for a moment. A phone hotspot is enough.

## Help from far

You can do all of it yourself. When you are stuck: **Admin → Licence → Need help**. Call us or write on WhatsApp, press
**Ctrl + Windows + Q** on the PC, type the code that we give you and press **Allow**. We see your screen and help. You can stop it at
any time. Do this only when you called us yourself, and never tell anybody a password, a PIN or an OTP.

## Other tills, tablets and the kitchen screen

- A till with Windows: install the normal **Windows app** (see [Windows app](16-windows-app.md)). In the menu of its small icon
  next to the clock choose **POS address**, then **Find the shop PC**, then **Save**.
- A tablet or phone, the easy way: on the shop PC **Admin → Staff → Connect a device**, choose **Kitchen screen** or **Orders and
  bills**, and point the camera of the phone at the code. Nothing to type. The device must be in the same Wi-Fi.
- An Android TV or TV stick: install our Android app on it (the same one as for tablets). It finds the shop PC by itself: press **Open** with
  the name of your business, then type the 6 digits from the TV under **Admin → Staff → Pair kitchen screen**.
- By hand: open the address of the shop PC in the browser, for example `http://192.168.1.20`. You find the
  address on the shop PC under Windows **Settings → Network → Properties → IPv4 address**.
- In the router, give the shop PC a fixed address, so it never changes.
- Leave the shop PC on while the shop is open. It must not go to sleep: Windows **Settings → System → Power → Never**.

## Backups

- Give a USB disk the name `POSBACKUP`: in Windows Explorer right-click the disk, **Rename**. Leave it plugged in.
  Without a copy a yellow bar reminds you; **Later** puts it away for a week.
- Every night at 03:00, or when the PC is switched on again, the POS makes a backup and copies it to that disk. The disk keeps
  the last 14.
- **Admin → Licence → Make a backup**: choose **Every day**, **Every 2 days**, **Every week** or **Every month**. Every day is the safest:
  when the PC breaks, the bills since the last backup are lost.
- **Your own Google Drive or OneDrive**, with or without a USB disk: install **Google Drive for desktop** on the shop PC (OneDrive is already
  part of Windows), sign in to it, then choose it under **Admin → Licence → Copy also to**. The POS window copies each new backup into the
  folder `AllInOne POS backups`; Google Drive or OneDrive sends it to the internet. The last 14 stay. Do not share this folder: it holds all bills and customers.
- **Admin → Licence** shows the last copy and has **Back up now**: a moving bar shows that it is running, then it says how it went. A yellow bar appears when the copy is a day late.
- A backup only on the same PC does not help when the PC breaks. Take a second disk home once a week.

### A new PC

1. Install the Shop PC version on the new PC, with the same installer.
2. Plug in the USB disk. Right-click **Start**, choose **Terminal (Admin)** and type this on one line, with the newest file of
   the disk and the version you installed:
   `& "C:\Program Files\AllInOnePOS.Grocery.Shop\3.2.2\server\pos-shop.exe" restore "E:\pos-backups\pos-20261222-213000.dump"`
   From Google Drive or OneDrive: first copy the newest file from `AllInOne POS backups` to the folder `C:\Backup`, and use that path.
3. Sign in with your old email and password. Ask support to move the licence key to the new PC.

## Updates

When the PC has internet, the app says at the start that a new version is ready. Click **Yes** when no customer is waiting:
a small window shows how far the download is, and you can go on billing meanwhile. Then Windows asks for permission: press
**Yes** again (no question? click the shield at the bottom of the screen). Now billing stops for about 3 minutes. The bills are
backed up first. If the new version does not start, the old one is put back by itself.

Without internet: download the new installer somewhere else, copy it with a USB stick and open it on the shop PC.

## Good to know

- The POS runs in the background as soon as the PC is on, also before anyone signs in to Windows.
- After switching the PC on, the window may say **No connection to the POS** for up to a minute. It opens by itself.
- Removing the program (Windows **Settings → Apps**) keeps the bills on the PC. Installing it again brings them back.
- The shop PC works only inside your shop's network. Do not open it to the internet in the router.
- Something does not work? Send support the file `C:\ProgramData\AllInOnePOS\logs\setup.log`.
