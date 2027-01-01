# AllInOne POS Android app

A small Android app that opens the business's POS full screen and prints to Bluetooth printers itself, so a shop needs no other app. It is not on Google Play (no store fee until there is a real client): it is installed from an APK file.

## What it does

- Start screen: **POS address** (cloud `https://vyompos.in`, or the shop PC address like `http://192.168.1.20`), then **Open**. The address is saved; the app opens it every time.
- **Find my shop PC** (TVFIND1): the app asks the Wi-Fi which shop PC is there (UDP port 47815, the same question as the Windows app, answered by `ShopAnswer.cs`) and shows a button **Open <business name>**: no address to type. It looks by itself when nothing is saved yet, and when the saved address of a shop PC no longer answers but another one does (the router gave it a new address). Code: `ShopSearch.kt` (JUnit `ShopSearchTest`), `start.html`. Needs a Windows shop PC of v3.2.2 or newer on the same Wi-Fi; the cloud address is typed as before.
- The POS runs inside the app exactly as in Chrome (offline queue included). Links to other sites open in the phone's browser.
- The page keeps clear of the phone's status bar, gesture bar and camera cutout (FIX14; Android 15 draws apps edge to edge).
- Printing: the app gives the page `window.AioPrinter`, used by **Print with → This app's printer** (web side: APP1a1, `src/print/routes/app.js`). It prints to printers paired in Android Bluetooth settings: Bluetooth Classic (SPP) and Bluetooth LE. The bridge answers only on the saved POS address.
- Choose file (FILEPICK1): a button that takes a file (photo of a dish, logo, menu from a photo, bill photo, product list) opens Android's own window for pictures and files, in both apps (`FilePicker.kt`). Without it such a button did nothing.

## Install the debug APK (APP1a2)

1. GitHub → Actions → **Android** → latest run on master → download the `app-debug` artifact and unzip it.
2. Copy `app-debug.apk` to the tablet or phone and open it. Allow "Install unknown apps" for the file manager or browser when Android asks.
3. Pair the printer in Android **Settings → Bluetooth** first (PIN often `0000` or `1234`).
4. Open **AllInOne POS**, type the POS address, tap **Open**, sign in.
5. **Printer on this device**: **Print with** is **This app's printer**; pick the printer under **Choose a paired printer**; tap **Test print**.

## Status

- APP1a1 (web side): done with this change.
- APP1a2: done with this change. The app is a small native Android project in `mobile/android` (Kotlin, plain WebView, no Capacitor: nothing generated, every file is in the repo): `MainActivity.kt` (start screen, WebView, other sites open in the browser), `AioPrinter.kt` (Bluetooth Classic SPP printing in 4 KB parts, socket kept 30 s), `PrintLogic.kt` (host check, address, chunks; JUnit tests in `app/src/test`). Bluetooth LE-only printers answer "use the Android printer app or the print window" (BLE inside the app can come later).
- Build: `.github/workflows/android.yml` (Gradle 8.11.1, Android Gradle Plugin 8.7.3, Kotlin 2.1.0, JDK 17, compileSdk/targetSdk 35, minSdk 26) runs the unit tests and builds `app-debug.apk` on every change under `mobile/`. Since SQ3c it also builds the unsigned release APK, so a broken shrink rule shows up on the pull request.
- Release build (SQ3c, Sonar kotlin:S7204): `isMinifyEnabled = true` with `app/proguard-rules.pro`. R8 shrinks and obfuscates the release APK; every method marked `@JavascriptInterface` (the `AioPrinter` and `AioApp` bridges the web pages call by name) keeps its name. A new bridge method only needs the `@JavascriptInterface` annotation. The debug APK is not shrunk. `RestaurantPOS.Tests/AndroidMinifyTests.cs` checks these rules.
- Releases (APP1b1): every release tag vX.Y.Z also builds the app (`.github/workflows/android-release.yml`) with versionName X.Y.Z and versionCode X*10000 + Y*100 + Z, and attaches it to the GitHub release: `allinone-pos-X.Y.Z.apk` when signed, `allinone-pos-X.Y.Z-debug.apk` until the keystore is set up (a notice says so; the release never fails for this). Release candidates get no app.
- APP1b2: server download, About page link and the "new version" bar in the app (see below). Google Play: not now (Mahesh, 8 Dec 2026).

## Signing key (Mahesh, once)

A signed app can be updated in place; a debug-signed one must be uninstalled first. On a PC with Java:

1. `keytool -genkeypair -v -keystore aio-release.jks -alias aio -keyalg RSA -keysize 2048 -validity 10000`
2. Back up `aio-release.jks` and both passwords (password manager plus a USB stick). Losing them means a new app: every tablet must uninstall and install again.
3. GitHub repo -> Settings -> Secrets and variables -> Actions -> New repository secret, four times: `ANDROID_KEYSTORE_B64` (PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("aio-release.jks"))`), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`aio`), `ANDROID_KEY_PASSWORD`. Never paste them in chat or files.
4. The next release attaches a signed `allinone-pos-X.Y.Z.apk`. To build one again for an existing tag: Actions -> Android release -> Run workflow -> version.

## Download from the POS server and the new-version bar (APP1b2)

- Only a **signed** app goes to the server (the signing key above must be set up). After each release tag, `.github/workflows/android-release.yml` (job `server`, GitHub environment production, the same DEPLOY_* secrets as the release) copies `allinone-pos-X.Y.Z.apk` to the server as `~/pos/app/allinone-pos.apk` and writes `~/pos/app/version.txt`; the app before it is kept as `~/pos/app/allinone-pos-previous.apk`. Debug-signed apps are never copied: every debug build has another key, so a tablet could not update over it.
- Caddy serves `https://<site>/app/allinone-pos.apk` from that folder (mounted read-only at `/srv/app`); 404 until a signed app was copied. `GET /api/app/android` (no sign-in, 30 a minute per address) answers `{ "version": "X.Y.Z", "url": "/app/allinone-pos.apk" }` from `version.txt` (folder `App:AndroidDir` = `/app/android` in the API container), 404 when there is no app or no release number. `deploy.sh` creates `~/pos/app`.
- Main page of the website, part **Download the app** (INSTMAIN1), and About page (the **About** link in the footer): an **Android app** button with the app's version, only when the server has one.
- In the app: when it opens and then at most once a day it asks its own POS address `/api/app/android`; a newer release than the installed one shows a green bar at the top: *A new version of the app is ready.* **Download** opens the APK in the phone's browser (install it over the old one; settings and the saved POS address stay), **Later** hides it. Texts in English, Gujarati and Hindi (`UpdateLogic.kt`, JUnit `UpdateLogicTest`). The app accepts only a release number and a download under `/app/` on the same address.
- Roll back the app: on the server `cd ~/pos/app && mv allinone-pos-previous.apk allinone-pos.apk` and write the older version in `version.txt` (tablets that already updated must uninstall first to go back).
- Shop PC edition: no app folder is filled there, so the About page shows no link (tablets in the shop update from the cloud site or the GitHub release).

## Install on an Android TV or TV stick (KDS3)

- The same APK installs on Android TV / Fire-style TV sticks running Android TV (no touch screen needed): copy it with a USB stick or a file-sharing app, allow unknown apps, open it. It shows on the TV home screen with the AllInOne POS banner. With a shop PC press **Find my shop PC** and then **Open <business name>**; nothing has to be typed.
- On a TV the app keeps the screen on, and when nobody is signed in the POS opens the **pairing code** screen (/pair). On the owner's phone: **Admin ▾ → Staff → Pair kitchen screen**, type the code: the TV becomes the kitchen screen. The TV remote works on it (arrows, OK, 1-9; KDS2).
- Google Play for TV: not now (STOP line APP1-publish).

## AllInOne POS Offline (OFFA2b)

- A second app from the same project (owner, 28 Dec 2026): the phone itself is the POS, without a PC and without internet. Flavor `offline` (`in.vyompos.offline`) beside `online` (`in.vyompos.app`); both get the version number of the release. The owner sets it up in 2 minutes (name, kind of shop, mobile, PIN) and then opens it with the PIN; reports, day close and expenses are not in it yet, so it is only for testing.
- `OfflineActivity.kt` shows the POS pages that are packed in the app (`assets/web`, from `npm run build`); `LocalPages.kt` says which address is inside the app, everything else opens in the phone's browser. `ShopDb.kt` is `window.AioDb`: the shop's data in SQLite in the app's private storage, which Android encrypts with the phone's lock. `EngineCall.kt` asks the engine from outside the page (pictures under /api, and the kitchen screen on a second phone).
- The rules of the POS (menu, order, bill, payment, bill numbers) are in `ClientApp/ClientApp/src/phone`, see its `NOTES.md`.
- Build: `npm run build` in `ClientApp/ClientApp` first, then `gradle assembleDebug` in `mobile/android`; the result is `app/build/outputs/apk/offline/debug/app-offline-debug.apk`. On GitHub: Actions, Android, `offline-app-debug`. A release attaches `allinone-pos-offline-X.Y.Z.apk`.
- Drawer, expenses and reports (OFFA5, OFFA6): **Day close**, **Expenses**, **Day report** and **Sales reports** with GST, as in the online version, with the same sums. The files for Excel, Tally and GSTR-1 open the share list of Android (WhatsApp, mail, Google Drive).
- Khata (OFFA5b): **Pay later (due)** in the bill window and the page **Dues** show who owes how much; take the money later, also in parts, in cash or by UPI. The backup and the move to a new phone keep it.
- Sizes and extras (OFFA7a): on **Menu**, More, **Sizes & extras** gives a dish sizes with their own price and extras; **Add-on groups** (Crust, Toppings) are made once for many dishes. A dish can be sold by kg or litre; the counter asks how much. As in the online version, with the same prices and texts.
- Combos (OFFA7c), photos of dishes and the shop's logo (OFFA7d) work as in the online version; the logo prints on the bill when it is turned on under Billing. The pictures are in the phone and in its backup.
- Returns and tips (OFFA14a): a bill of an earlier day gets a **credit note** with its own number and the money given back; the day report, GST, GSTR-1 and Tally show it. **Tips** stand beside the bill, never in its total or GST.
- Guests (OFFA14b): the page **Customers** keeps the guests who agreed, with their loyalty points, birthday, earlier orders and **Order again**, as in the online version.
- Backup and new phone (OFFA4): **Admin → Backup and new phone**. The owner chooses Google Drive once; the app writes the backup there by itself. **Move to a new phone** makes one file and stops the shop on the old phone; on the new one **I already have my shop** takes it over. `ShareProvider.kt` gives only the file that is being sent to the app she chose.
- Kitchen screen (OFFA12): **Admin → Kitchen screen → Turn on**, then the hotspot of the shop phone; the kitchen phone joins that Wi-Fi, scans the code with its camera and shows the orders in its browser. No internet and nothing to install there; up to 5 phones. A small web server in the app (`KitchenServer.kt`, port 47820 to 47829) answers only phones in the own hotspot or Wi-Fi that typed or scanned the code (it works once and for 15 minutes; five wrong tries close it for a minute). It gives out dishes, quantities, notes and tokens, never prices, customers or bills. The connection inside the hotspot is http, because no phone trusts a certificate made by another phone. Permissions: foreground service (connected device), network state, wake lock and notifications. The Play Console asks why the foreground service is needed: "shows the restaurant's orders on a second phone in the kitchen over the local network". Turning it off stops all of it. The page of the kitchen phone stays black or empty: it is on another Wi-Fi. The Kitchen screen page says whether a phone came through, makes a code that connects a phone to the hotspot (name and password typed once), and asks which network the kitchen phone is on when the shop phone has two (KITCHEN2).
- Tests: `KitchenTest`, `LocalPagesTest`, `ShopFileTest`, `ShopDbTest` (Android's own SQLite of Android 8, with Robolectric). `scripts/try-offline-app.sh` starts a simulated phone on GitHub without internet, sells a tea, closes the app and looks whether the bill is still there; its pictures are in `offline-app-pictures`. It only warns for now.
- The pages need Android System WebView 111 or newer; an older one gets a page that says to update it in the Play Store.

### Payment with Google Play (OFFA9b)

It is built in and off. No code has to be changed: do these steps once, after the app is in the Play Console (a closed test is enough).

1. **Play Console → Setup → Payments profile**: make the payments profile with the bank account of the business. Google sends the money there every month and keeps 15%.
2. **Play Console → AllInOne POS Offline → Monetise → Subscriptions → Create**: product ID `offline_pos`. Add two base plans that renew by themselves: `monthly` (1 month) and `yearly` (1 year). Set the price for India (Rs 120 a month) and press **Activate** at both. No free trial there: the app gives 30 days itself.
3. **Google Cloud (console.cloud.google.com)**: make a project, switch on **Google Play Android Developer API**, make a **service account** and add a key of the kind JSON. The browser downloads one file. Keep it like a password: never send it to anybody.
4. **Play Console → Users and permissions → Invite new users**: the e-mail address of the service account. Allow **View financial data** and **Manage orders and subscriptions**. It can take a day until Google lets it in.
5. **vyompos.in/platform/licences → Payment for the offline phone app**: open the JSON file, copy all of it into the key field, press **Save**, then **Test**. The test names every mistake (a wrong name, a plan that is not active). Then press **Save and switch on**.
6. **Play Console → Setup → License testing**: add your own Google account; a payment of it costs nothing and a month lasts 5 minutes. Install the app from the test link, open **Admin → Licence** and pay once.

Good to know: the price of the app from the Play Store is changed in the Play Console, the price for a phone that pays by UPI at /platform/licences. A shop stops its payment in Google Play and can use the app until the end of the paid time. The names of the product and the plans can never be used again in the Play Console after they are deleted.

## Same version everywhere (SAMEVER1)

After every release the workflow **Same version everywhere** (`versions.yml`, `scripts/check-versions.mjs`) looks whether the online version, the Windows app, the Shop PC and both Android apps have the same number: the live website, its download list (every installer must open) and the apps on the GitHub release. It starts when the last of the three release workflows is done and sends one Telegram message: all the same, or which one is behind. Without a signing key the Android apps "wait for the signing key" and are no alarm. By hand: Actions, Same version everywhere, Run workflow.

## Fingerprint lock (APP2)

- Start screen (press Back on the POS to reach it): **Lock the app with fingerprint** and **Lock after** 1, 5 (default), 15 or 30 minutes. Switching it on asks for the fingerprint once first, so nobody locks themselves out; a phone with no screen lock is told to set one up first.
- When the app opens, and when it comes back after being away (in the background or screen off) for the chosen time, the POS is covered by *AllInOne POS is locked* and Android's own prompt asks for a fingerprint, face unlock or the phone's PIN/pattern. Cancel or a wrong finger keeps it locked; **Unlock** asks again; Back while locked sends the app to the background. The POS stays signed in behind the cover (an order being typed is kept).
- What it is NOT: Android only says that a finger saved on this phone matched, not whose finger. It is not a staff sign-in and does not replace the manager PIN (discounts, reprints). Anyone whose finger is saved on the phone, or who knows the phone's PIN, can open the app.
- Per phone, off by default. Android 10 or newer (the Android 9 prompt cannot offer the phone PIN, so a phone without a fingerprint could lock itself out); never on an Android TV (the option is hidden). If the phone's screen lock is removed later, the app lock switches itself off.
- Code: `AppLockLogic.kt` (when to lock, minutes, texts in en/gu/hi; JUnit `AppLockLogicTest`), `MainActivity.kt` (cover, `BiometricPrompt` with BIOMETRIC_WEAK or DEVICE_CREDENTIAL, on Android 10 `setDeviceCredentialAllowed`), `assets/start.html` (setting through `window.AioApp.lockInfo/setLock`, answered only on the start screen), manifest `USE_BIOMETRIC`. No server change.

## Manual test (Mahesh)

New-version bar (APP1b2): with the signing key set, after the next release check `https://<site>/app/allinone-pos.apk` downloads and About shows **Android app vX.Y.Z**; an older app on a phone shows the green bar after opening, **Download** starts the download, **Later** hides it.

Install the APK, open the cloud address and the shop PC address, print an English and a Gujarati bill to the 58 mm Bluetooth printer.

Fingerprint lock (APP2): switch it on (the fingerprint is asked once), close the app and open it again: fingerprint asked; a wrong finger: stays locked; the phone PIN works; leave the app 5 minutes in the background: locked again; on the TV the option is not shown.
