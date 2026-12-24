import { askWindows, windowsApp } from '../../windows/windowsApp';
import { getPrinter, setPrinter } from '../printerSetting';
import { toBase64 } from './shopPc';

// WIN1b (22 Dec 2026): inside the AllInOne POS app for Windows every printer installed in Windows prints without a print
// window. A receipt printer (paper roll) gets ESC/POS bytes, as on every other direct route; an office printer gets the
// page through its own Windows driver. In a browser this route is never listed.
const SETTING_KEY = 'pos.printer';

const clean = (list) => (Array.isArray(list) ? list : [])
  .filter((p) => p && typeof p.name === 'string' && p.name)
  .map((p) => ({ name: p.name, receipt: p.receipt === true, isDefault: p.isDefault === true }));

// The printers Windows had when the app started; refreshWindowsPrinters asks again (a printer plugged in later).
export function windowsPrinters() {
  return clean(windowsApp()?.printers);
}

export async function refreshWindowsPrinters() {
  return clean((await askWindows('printers')).printers);
}

export function isReceiptPrinter(setting = getPrinter()) {
  return setting.windowsReceipt !== false;
}

// First use inside the app: a receipt printer that Windows already knows is chosen, unless this PC already has a choice.
export function preferWindowsRoute() {
  const found = windowsPrinters().find((p) => p.receipt);
  if (!found) return;
  try {
    if (localStorage.getItem(SETTING_KEY) === null) setPrinter({ route: 'windows-app', windowsPrinter: found.name, windowsReceipt: true });
  } catch {
    // storage blocked: keep the browser print window
  }
}

export async function sendWindows(payload, ctx = {}) {
  const setting = ctx.setting ?? getPrinter();
  if (!setting.windowsPrinter) {
    const err = new Error('No printer chosen on this PC');
    err.code = 'windowsNoPrinter';
    throw err;
  }
  const what = isReceiptPrinter(setting) ? { bytes: toBase64(payload) } : { html: payload[0] };
  await askWindows('print', { printer: setting.windowsPrinter, widthMm: ctx.widthMm ?? 80, ...what });
}

export const windowsRoute = {
  labelKey: 'printer.route.windowsApp',
  label: 'Printer on this Windows PC',
  wants: (setting) => (isReceiptPrinter(setting) ? 'bytes' : 'html'),
  available: () => windowsApp() !== null,
  send: sendWindows,
};
