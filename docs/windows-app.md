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

## Installers and updates (WIN1c)

- `windows/installer/pos.iss` (Inno Setup, one script for both editions) and `windows/installer/build.ps1 -Version 3.2.1`, which builds both installers and `windows.json`.
- For this Windows user only, no administrator: the program goes to `%LOCALAPPDATA%\Programs\AllInOnePOS.<Edition>`. Clicks: Next, Install, Finish. The same file installs and updates. WebView2 comes from Microsoft when the PC does not have it.
- Without windows: `AllInOnePOS-Grocery-Setup-3.2.1.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART` (add `/open=no` to not start the app).
- Every release tag builds both (`.github/workflows/windows-release.yml`), attaches them to the GitHub release and copies them to the production server (`~/pos/app/windows/`, the version before is kept). Caddy serves `/app/windows/<file>`; `GET /api/app/windows` names the newest version (404 when there is none); the About page shows the downloads.
- The app asks that address once at each start, only over https, and offers a newer version of its own edition. It downloads it, checks the SHA-256 and lets it replace itself. After **No** the version stays in the tray menu.
- The installers are not signed with a certificate yet (it costs money every year; decide after the first paying customers), so Windows shows **Windows protected your PC** at the first start.
- To give a shop an older version: run its installer from the GitHub release page.

## Shop PC: the server on Windows (WIN2a)

- The same server program runs as a Windows service with `--shop <data folder>` (`Modules/Platform/ShopHost.cs`). Settings are in `<data folder>\shop.json` (the same keys as in Docker, for example `ConnectionStrings:DefaultConnection`), logs in `<data folder>\logs`.
- It sends the screens itself from `Shop:WebRoot`, with the same rules as `nginx.conf` (a test compares the page policy). Without `--shop` nothing changes for the cloud and the Docker shop PC.
- First start: `/setup` asks for the business name, the type, the owner's name, email and password. It answers only on that PC and only while there is no owner (`Shop:Setup`, `Modules/Platform/ShopSetup.cs`). `Shop:Edition` decides the types: `grocery` or everything else.
- Licence: a Windows shop PC asks for a lease for the whole paid time (`Offline` in the renewal), so it needs the internet once, to enter the licence key, and again when the licence is renewed. The Docker shop PC keeps its 7 days.
- Try it on Linux or Windows: `dotnet RestaurantPOS.dll --shop /tmp/shop` with a `shop.json` in that folder.

## GitHub

`.github/workflows/windows.yml` runs on a real Windows machine when `windows/` changes: Core tests, vulnerable packages, both editions built, and both started against a small test page. It also builds the installers and tries them. The start step and the installer step only warn until they have been seen green once; then remove `continue-on-error` from them.

## Status

- WIN1a: the app, two editions, tests.
- WIN1b: printing without a print window, for grocery bills too.
- WIN1c: the two installers, updates, downloads on the About page, user guide page.
- WIN2a: the server without Docker and nginx, first-start page, licence for the paid time.
