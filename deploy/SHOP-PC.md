# POS on a shop PC

**Windows PC?** Since v3.2.2 there is an installer without Docker: see `docs/user-guide/17-windows-shop-pc.md` (for the shop)
and `docs/windows-app.md` (how it works). This page is about a mini PC with Ubuntu.

The whole POS (tills, kitchen screen, database) runs on one small PC inside the restaurant.
Billing keeps working without internet, and the bills stay in the shop.

## What you need
- A mini PC with Ubuntu 24.04 (4 GB RAM or more, SSD), plugged into the shop's router with a cable.
- Internet for the setup and for updates only.
- Tills, tablets and the kitchen screen on the same network or Wi-Fi.

## Recommended hardware
| Item | What to buy | Rough price (check before buying) |
|---|---|---|
| Mini PC | Intel N100 or N150, 8 GB RAM (16 GB better), 256 GB or bigger NVMe SSD, a wired network port, 2 or more USB ports. For example Beelink Mini S12 Pro, EQ12 or EQ14, GMKtec G3 or G5, ASUS NUC 14 Essential. Or a refurbished office mini PC (Lenovo ThinkCentre Tiny, HP EliteDesk Mini, Dell OptiPlex Micro with a 6th-gen Core i5 or newer, 8 GB, SSD). | New: about Rs 15,000-25,000. Refurbished: about Rs 10,000-15,000. Some imported listings cost far more; compare a few sellers. |
| UPS | 600 VA line-interactive, for the mini PC and the router (e.g. APC BX600C-IN). Keeps billing going through short cuts and lets the PC run until power is back. | About Rs 3,300-4,000 |
| Backup disk | Any USB pen drive of 32 GB or more, or a USB hard disk, formatted exFAT and named POSBACKUP. Two disks if the owner wants to take one home each week. | About Rs 500-1,500 each |
| Network cable | From the router to the mini PC (Cat 6). | About Rs 200 |
| Receipt printer | 80 mm or 58 mm thermal printer that works with the browser (USB or network). | About Rs 5,000-9,000 |

Settings on the mini PC:
- Firmware (Del or F2 at start): **Restore on AC power loss = Power On**, so the PC starts by itself after a power cut. The POS then starts by itself (all parts restart unless stopped).
- One PC per restaurant, used for nothing else.

For a setup visit, print `deploy/SHOP-VISIT.md`.

## Set up (about 10 minutes)
On the mini PC, open a terminal:
```
curl -fsSLO https://raw.githubusercontent.com/srkneo/RestaurantPOS/master/deploy/shop-install.sh
sudo bash shop-install.sh
```
It asks for the owner's email and a password, installs Docker, starts the POS and shows the link for the tills,
for example `http://192.168.1.20`. Sign in there as the owner and set up Store, Menu, Tables and Staff as usual.

In the router, give the mini PC a fixed address (DHCP reservation), so the link never changes.

## Licence
- Each shop PC needs a licence key from support, like `POS-7KQ2M-X4TNB-C9WRD-3HFZ6`. The installer asks for it. You can also enter it later: sign in as the owner and open **Licence**.
- The first 30 days are a free trial. After that the licence is yearly.
- The PC renews its licence by itself whenever it is online. Without internet it keeps working for 7 days.
- When the licence ends, the PC has been offline for more than 7 days, or its clock is set wrong, new orders and bills stop. Signing in and viewing or printing old bills stay open. Connect the PC to the internet, or contact support.
- A key works on one PC. For a new PC, ask support to reset the key.

## Update
The PC updates itself every night at 03:30 to the newest release, when it has internet. Without internet it simply
stays on its version; billing is not affected. Support can pause updates for a shop, or keep it on one version.
Log: `/root/pos/backups/auto-update.log`.

To update right away:
```
sudo bash shop-install.sh
```
The database is backed up first (`/root/pos/backups`), settings are kept.
If the new version does not start within 3 minutes, the old version is put back by itself, with the database as it was just before the update.

## Backups
- Every night at 03:00 a backup is written to `/root/pos/backups/nightly` (7 days are kept).
- Right after, it is copied off the PC, because a backup that sits only on the same PC does not survive a broken disk:
  - **USB disk** (easiest): format a USB disk as exFAT with the name `POSBACKUP` (on Windows: right-click the drive, Format,
    Volume label POSBACKUP) and leave it plugged into the mini PC. The 14 newest backups are kept on it.
  - **NAS or another disk**: mount it (for example through `/etc/fstab`) and add `BACKUP_COPY_DIR=/the/folder` to `/root/pos/.env`.
- The owner sees the last copy on the **Licence** page and can press **Back up now**. When no copy was made for more than
  2 days, a yellow bar asks to plug in the backup disk.
- To restore on a new PC: install the POS, then follow "Restoring for real" in `deploy/README.md` with the newest file from the disk.

## Good to know
- The link is plain `http://` and works only inside the shop's network. Do not open the PC to the internet.
- Offline order saving in the browser is not needed here (the server is in the shop) and is off on `http://` links.
- Files and settings are in `/root/pos`. Logs: `cd /root/pos && docker compose --env-file .env --env-file version.env -f docker-compose.prod.yml logs --tail 50 api`
