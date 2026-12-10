# AllInOne POS Android app

A small Android app that opens the business's POS full screen and prints to Bluetooth printers itself, so a shop needs no other app. It is not on Google Play (no store fee until there is a real client): it is installed from an APK file.

## What it does

- Start screen: **POS address** (cloud `https://vyompos.in`, or the shop PC address like `http://192.168.1.20`), then **Open**. The address is saved; the app opens it every time.
- The POS runs inside the app exactly as in Chrome (offline queue included). Links to other sites open in the phone's browser.
- The page keeps clear of the phone's status bar, gesture bar and camera cutout (FIX14; Android 15 draws apps edge to edge).
- Printing: the app gives the page `window.AioPrinter`, used by **Print with → This app's printer** (web side: APP1a1, `src/print/routes/app.js`). It prints to printers paired in Android Bluetooth settings: Bluetooth Classic (SPP) and Bluetooth LE. The bridge answers only on the saved POS address.

## Install the debug APK (APP1a2)

1. GitHub → Actions → **Android** → latest run on master → download the `app-debug` artifact and unzip it.
2. Copy `app-debug.apk` to the tablet or phone and open it. Allow "Install unknown apps" for the file manager or browser when Android asks.
3. Pair the printer in Android **Settings → Bluetooth** first (PIN often `0000` or `1234`).
4. Open **AllInOne POS**, type the POS address, tap **Open**, sign in.
5. **Printer on this device**: **Print with** is **This app's printer**; pick the printer under **Choose a paired printer**; tap **Test print**.

## Status

- APP1a1 (web side): done with this change.
- APP1a2: done with this change. The app is a small native Android project in `mobile/android` (Kotlin, plain WebView, no Capacitor: nothing generated, every file is in the repo): `MainActivity.kt` (start screen, WebView, other sites open in the browser), `AioPrinter.kt` (Bluetooth Classic SPP printing in 4 KB parts, socket kept 30 s), `PrintLogic.kt` (host check, address, chunks; JUnit tests in `app/src/test`). Bluetooth LE-only printers answer "use the Android printer app or the print window" (BLE inside the app can come later).
- Build: `.github/workflows/android.yml` (Gradle 8.11.1, Android Gradle Plugin 8.7.3, Kotlin 2.1.0, JDK 17, compileSdk/targetSdk 35, minSdk 26) runs the unit tests and builds `app-debug.apk` on every change under `mobile/`.
- Releases (APP1b1): every release tag vX.Y.Z also builds the app (`.github/workflows/android-release.yml`) with versionName X.Y.Z and versionCode X*10000 + Y*100 + Z, and attaches it to the GitHub release: `allinone-pos-X.Y.Z.apk` when signed, `allinone-pos-X.Y.Z-debug.apk` until the keystore is set up (a notice says so; the release never fails for this). Release candidates get no app.
- Server download link, About page link and the "new version" bar in the app: APP1b2. Google Play: not now (Mahesh, 8 Dec 2026).

## Signing key (Mahesh, once)

A signed app can be updated in place; a debug-signed one must be uninstalled first. On a PC with Java:

1. `keytool -genkeypair -v -keystore aio-release.jks -alias aio -keyalg RSA -keysize 2048 -validity 10000`
2. Back up `aio-release.jks` and both passwords (password manager plus a USB stick). Losing them means a new app: every tablet must uninstall and install again.
3. GitHub repo -> Settings -> Secrets and variables -> Actions -> New repository secret, four times: `ANDROID_KEYSTORE_B64` (PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("aio-release.jks"))`), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`aio`), `ANDROID_KEY_PASSWORD`. Never paste them in chat or files.
4. The next release attaches a signed `allinone-pos-X.Y.Z.apk`. To build one again for an existing tag: Actions -> Android release -> Run workflow -> version.

## Install on an Android TV or TV stick (KDS3)

- The same APK installs on Android TV / Fire-style TV sticks running Android TV (no touch screen needed): copy it with a USB stick or a file-sharing app, allow unknown apps, open it. It shows on the TV home screen with the AllInOne POS banner.
- On a TV the app keeps the screen on, and when nobody is signed in the POS opens the **pairing code** screen (/pair). On the owner's phone: **Admin ▾ → Staff → Pair kitchen screen**, type the code: the TV becomes the kitchen screen. The TV remote works on it (arrows, OK, 1-9; KDS2).
- Google Play for TV: not now (STOP line APP1-publish).

## Manual test (Mahesh)

Install the APK, open the cloud address and the shop PC address, print an English and a Gujarati bill to the 58 mm Bluetooth printer.
