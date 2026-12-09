# AllInOne POS Android app

A small Android app that opens the business's POS full screen and prints to Bluetooth printers itself, so a shop needs no other app. It is not on Google Play (no store fee until there is a real client): it is installed from an APK file.

## What it does

- Start screen: **POS address** (cloud `https://vyompos.in`, or the shop PC address like `http://192.168.1.20`), then **Open**. The address is saved; the app opens it every time.
- The POS runs inside the app exactly as in Chrome (offline queue included). Links to other sites open in the phone's browser.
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
- Signed releases: APP1b. Google Play: not now (Mahesh, 8 Dec 2026).

## Manual test (Mahesh)

Install the APK, open the cloud address and the shop PC address, print an English and a Gujarati bill to the 58 mm Bluetooth printer.
