# AllInOne POS for Windows

A Windows app that opens the business's POS in its own window. There are two editions with their own name, icon and first screen: **AllInOne POS Restaurant** and **AllInOne POS Grocery**. It is not a second POS: every screen, price and rule is the web app's own.

## One app, one test

- The app shows the pages of the POS server. A fix on the web is in the Windows app at the next start, and a web test counts for Windows too.
- The app puts `window.allInOnePos` (`platform`, `version`, `edition`, `shop`, `printers`) on the pages of its own server only. In the web app only `src/windows/windowsApp.js` reads it; `windowsApp.test.jsx` fails when any other file does.
- What Windows needs of its own is in `windows/` and has its own tests.

## Folders

| Folder | What |
| --- | --- |
| `windows/AllInOnePOS.Core` | Rules without a screen: editions, server address, settings, texts (English, Gujarati, Hindi). Runs and is tested on any computer. |
| `windows/AllInOnePOS.Windows` | The window itself (WinForms + WebView2). Builds on Linux too, runs only on Windows. |
| `windows/AllInOnePOS.Core.Tests` | xUnit tests for Core: `dotnet test windows/AllInOnePOS.Core.Tests` |
| `windows/tests` | PowerShell checks for the build machine (start the real app and look inside its window). |

`RestaurantPOS.csproj`, the server's Docker image and SonarCloud leave `windows/` out.

## Build on your own PC

`dotnet publish windows/AllInOnePOS.Windows -c Release --self-contained -p:PosEdition=grocery -o out/grocery` (or `restaurant`), then start `out/grocery/AllInOnePOS.exe`.

- Icons are kept as text (`icons/*.ico.txt`, base64) and written to `obj` by the build.
- Settings: `%LOCALAPPDATA%\AllInOnePOS.Grocery\settings.json` (server address, language, start with Windows).

## Rules of the window

- Only `https` addresses, except this PC and addresses inside the shop's own network.
- Links to other sites open in the normal browser. The app never puts anything on a page of another site.
- A second click on the shortcut brings the open window to the front.
- No internet and nothing saved: a page in the chosen language with **Try again** and **Change address**.
- The wrong edition for the business still works; a small note offers the right one (`WindowsEditionNote.jsx`).

## Printing (WIN1b)

- **Print with → Printer on this Windows PC** (`src/print/routes/windowsApp.js`). The page asks the app with `chrome.webview.postMessage({ type: 'printers' | 'print', id, printer, widthMm, bytes | html })` and gets `{ id, ok, code? }` back.
- A receipt printer gets ESC/POS bytes through the Windows print spooler (`RawPrinter.cs`). Any other printer gets the page through its own driver (`PagePrinter.cs`). The tick **Receipt printer** decides; it is set by the printer's name.
- A receipt printer that Windows already knows is chosen on the first start, so bills print with one click without any set-up.
- `PrintMessage.cs` accepts only these two messages, only from the POS server's own pages, and only a printer that Windows has.
- Codes: `windowsNoPrinter` (not in Windows), `windowsOffline` (off or unplugged), `windowsFailed`. The cashier gets the reason and **Use print window**.

## GitHub

`.github/workflows/windows.yml` runs on a real Windows machine when `windows/` changes: Core tests, vulnerable packages, both editions built, and both started against a small test page. The start step only warns until it has been seen green once; then remove `continue-on-error` from it.

## Status

- WIN1a: the app, two editions, tests.
- WIN1b: printing without a print window, for grocery bills too.
