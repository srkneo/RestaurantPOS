# The offline Android app (src/phone)

Owner, 28 Dec 2026: the POS on one Android phone or tablet, without a PC and without internet. It is a second app in the Play Store, **AllInOne POS Offline** (Rs 100 a month or Rs 1,000 a year); the online app stays as it is. Same repo, same screens.

- **How it works**: the screens call the same `/api` addresses as always. `engine.js` answers them on the phone, with the same fields and messages as the server; the data is in SQLite (`store.js`).
- **Files**: `money.js` (bill money, whole paise), `menu.js`, `orders.js`, `bills.js`, `shop.js` (settings, business day), `backup.js` (bill numbers after a move or a restore), `refuse.js` (answers that say no).
- **Start** (OFFA3): `PhoneGate.jsx` shows the first set-up (name, kind of shop, mobile, PIN, starter menu), then asks for the PIN each time the app is opened; Sign out locks it. `pin.js` works out a proof (PBKDF2), the PIN itself is never kept. `owner.js` keeps the proof and the waiting time after wrong tries. Forgot the PIN: Android asks for the lock of the phone (`OfflineActivity.confirmOwner`). While the app is locked the engine answers 401.
- **Pages**: `where.js` lists the pages this app has; add one when the engine can answer it. Texts of this app only are in `words.js` (en, gu, hi).
- **Backup and move** (OFFA4): `PhoneDataPage.jsx`, `HaveShop.jsx`, `PhoneBackupBanner.jsx`; `files.js` talks to `window.AioFiles` (`ShopFiles.kt`). Android copies the database into one file `.aiopos` (ZIP with about.json and shop.db, `ShopFile.kt`); the owner chooses the place once in Android's own window (Google Drive, folder), so there is no Google sign-in in the app. The backup runs every hour while something is sold, and when the app goes to the background. A new table must be added to the list in `ShopFile.kt` too, or the import refuses the file.
- **Money must equal the server**: `money-cases.json` has 500 bills. `money.test.js` and `RestaurantPOS.Tests/PhoneMoneyCasesTests.cs` check the same file. Change `BillCalculator.cs` and `money.js` together.
- **Same fields as the server**: `server-answers.json` is what the server answered for one bill; `engine.test.js` compares the phone with it.
- **Bill numbers**: no gaps, a new series on 1 April. "Move to a new phone" goes on with the next number and stops the old phone. A backup of a lost phone goes on with a new series (INV becomes INVB), because the lost phone can have made bills after the backup. A bill is never deleted, only voided.
- **In the app** (`mobile/android/app/src/offline`): Kotlin gives the page `window.AioDb` (`phoneDb.js` says how it answers); `main.jsx` then loads `install.js`, which sends every /api call to the engine. Without `AioDb` nothing of this folder is loaded.
- **Not here**: tables, kitchen screen, recipes and stock, staff rights, several devices, accounts.
- **SQLite on Android 8 is 3.18**: no UPSERT, RETURNING or window functions.
