// PRN8 (owner, 24 Dec 2026): the kitchen ticket on another printer than the bill, and more than one copy of a bill. Both are settings of
// this device. A second printer is possible where the device knows its printers by name: the Windows app and the Android app.
export const MAX_COPIES = 3;

export function billCopies(setting) {
  const n = Number(setting?.billCopies);
  return Number.isInteger(n) && n > 1 ? Math.min(n, MAX_COPIES) : 1;
}

export const hasKotPrinter = (route) => route === 'windows-app' || route === 'app';

// The printer setting for this kind of print: the KOT printer when one is chosen, else the printer of this device.
export function settingFor(kind, setting) {
  if (kind !== 'kot') return setting;
  const own = setting.route === 'windows-app' && setting.kotWindowsPrinter
    ? { windowsPrinter: setting.kotWindowsPrinter, windowsReceipt: setting.kotWindowsReceipt }
    : setting.route === 'app' && setting.kotAppPrinter ? { appPrinter: setting.kotAppPrinter } : null;
  if (!own) return setting;
  return { ...setting, ...own, widthMm: setting.kotWidthMm === 58 || setting.kotWidthMm === 80 ? setting.kotWidthMm : setting.widthMm };
}
