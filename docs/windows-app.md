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
- Licence: a Windows shop PC (`Offline` in the renewal) gets a lease of 45 days, a month and 15 days of grace, and renews it whenever it is online (SELF1, owner 25 Dec 2026). The free trial (`/api/licence/trial`), the price (`/pay`) and "I have paid" (`/claim`) need no key typing; code: `LicenceSelfService.cs` (cloud), `LicenceDesk.cs` (shop PC). While a payment can still be rejected (7 days) the lease is 10 days. The Docker shop PC keeps its 7 days.
- The installer runs the server once with `--prepare`: it brings the database up to its version and stops. Windows gives a service only 30 seconds to start, and the first set-up takes longer on a slow PC.
- Try it on Linux or Windows: `dotnet RestaurantPOS.dll --shop /tmp/shop` with a `shop.json` in that folder.

## Shop PC: database, services and backups (WIN2b)

- `windows/AllInOnePOS.ShopPc` makes `pos-shop.exe`, which the installer runs as administrator. The steps are in `windows/AllInOnePOS.Core/Shop/ShopInstaller.cs` and tested on any computer; `WindowsPc.cs` and `ServiceManager.cs` are the thin Windows part.
- `pos-shop install --edition grocery` installs, updates and repairs; `pos-shop restore <backup file>` puts a backup back; `pos-shop uninstall --edition grocery` removes the services and keeps the data (`--delete-data` does not); it leaves a shop of the other edition alone.
- Program folder: one folder for each version (`server`, `pgsql`, `app`), this one and the one before. Data folder: `C:\ProgramData\AllInOnePOS` with `shop.json` (random passwords, ports), `database`, `backups`, `keys`, `logs` (`setup.log` says what the installer did), `update`. Only administrators and the two services can read it.
- Services: `AllInOnePOS-Database` (PostgreSQL, only reachable from this PC) and `AllInOnePOS`, both as NetworkService, started with Windows and again after a crash. The firewall lets only the shop's own network in.
- Update: back up, stop, point the services to the new version, prepare the data, start, wait until the POS answers. If it does not, the version before runs again with the data of before. A new main version of PostgreSQL is refused; that needs its own task.
- Backups: `Modules/Platform/ShopBackupWorker.cs` inside the server, every night at 03:00 (or when the PC is on again) and with **Back up now**; 7 days on the PC, 14 on the USB disk named `POSBACKUP`. The Licence page shows them as on a Docker shop PC.

## Shop PC: the installers (WIN2c)

- `windows/installer/shop.iss` and `build-shop.ps1` make `AllInOnePOS-Restaurant-ShopPC-Setup-<version>.exe` and `AllInOnePOS-Grocery-ShopPC-Setup-<version>.exe` (about 100 MB each): the server with the screens, PostgreSQL 17 (the official Windows build), `pos-shop.exe` and the app. Next, Install, Finish; Windows asks for the administrator.
- Silent: `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART`. Exit code 0: done, 11: failed (see `C:\ProgramData\AllInOnePOS\logs\setup.log`), 12: the update did not start and the version before runs again.
- The same file installs, updates and repairs, also from a USB disk without internet. The app on the shop PC offers a new version when the PC is online, like the cloud app.
- The app there opens only that PC's own server (`address.txt` in the program folder).
- **Find the shop PC**: the normal Windows app on another till has this button under **POS address**. It asks the shop's network (UDP 47815, `ShopSearch.cs`) and the shop PC answers with its name and port (`Modules/Platform/ShopAnswer.cs`).
- Removing it keeps the bills; deleting them needs Yes twice.
- Known limits: no second edition on the same PC; the licence does not know the edition yet; a PC without WebView2 needs the internet once for the window (the browser works at once).

## Shop PC: help with AI (HELP2)

- The Help box works without it. With it, a small model on the PC picks the right ready answer for a question in the user's own words. It gives back only the id of an answer (llama.cpp grammar), never a text. Nothing leaves the PC.
- **Off until it was measured.** Everything about it is in `Modules/Platform/help-ai.json`: the program (llama.cpp, MIT) and the model (Apache-2.0 or MIT) with address, size and SHA-256, memory, disk, seconds and the instructions. Steps to release it:
  1. Unpack the llama.cpp zip for Windows (CPU) and put the model in one folder. Measure: `node windows\tools\help-ai-test\help-ai-test.mjs --folder C:\help-ai --show`. Goal: 95 of 100 right, and no answer to a question about something else. Try `--titles 40` and a bigger model before anything else.
  2. `--file-info` prints size and SHA-256. Write them and both https addresses into `help-ai.json`. Use addresses that never change (a release of llama.cpp, a commit on Hugging Face).
  3. `"released": true`. `HelpAiTests` then checks that nothing is missing, and the next installers have the tick.
- The tick is on the page before **Install**, on by default, only with 8 GB memory and 10 GB free disk, and only the first time. Later: **Admin > Licence > Help with AI** adds or removes it. Silent: `/helpai=yes`.
- The server downloads after the POS works, in the background, goes on after a break and checks the SHA-256 (`HelpAiFiles.cs`, folder `C:\ProgramData\AllInOnePOS\help-ai`). On a mobile hotspot, or when Windows does not know, it waits for a yes in Admin. Without internet: put both files next to the installer on the USB disk.
- It runs only while Help is used (closed after 10 minutes), with low priority and half of the processor. An order, a bill or a payment stops it at once for 3 seconds (`HelpAiPause`).
- An update keeps the files; only another model in `help-ai.json` is downloaded again. Removing the POS removes them.

## GitHub

`.github/workflows/windows.yml` runs on a real Windows machine when `windows/` changes: Core tests, vulnerable packages, both editions built, and both started against a small test page. It also builds the installers and tries them. The job `shop-pc` builds both shop PC installers, installs each one and uses it (`windows/tests/try-shop-installers.ps1`). These parts only warn until they have been seen green once; then remove `continue-on-error` from them. The release workflow leaves shop PC installers out that fail the same test; the two normal apps still go out.

## Tried without a Windows PC

Everything above was also run on Linux with Wine 9 before it was written down here (22 Dec 2026): the app with WebView2 109 and a printer, both kinds of installers, the services, PostgreSQL, set-up, sign in, backup, repair, a broken update going back, restore and removal. Not possible there and first seen on GitHub or a real PC: printing through a printer driver without ESC/POS, the administrator question, the rights on the data folder and the firewall.

## Status

- WIN1a: the app, two editions, tests.
- WIN1b: printing without a print window, for grocery bills too.
- WIN1c: the two installers, updates, downloads on the About page, user guide page.
- WIN2a: the server without Docker and nginx, first-start page, licence for the paid time.
- WIN2b: database, services, updates with a way back, backups and restore.
- WIN2c: the two shop PC installers, updates on the shop PC, Find the shop PC.
- WIN2d: real install test on GitHub.
