import { getPrinter, setPrinter } from '../printerSetting';
import { toBase64 } from './shopPc';

// APP1a: inside the AllInOne POS Android app the page gets window.AioPrinter (a Kotlin bridge that answers only on the
// saved POS address). It lists the printers paired in Android Bluetooth settings and prints bytes to one of them.
// In a normal browser window.AioPrinter does not exist, so this route is never listed there.
const SETTING_KEY = 'pos.printer';

export function hasAppPrinter() {
  return typeof window !== 'undefined' && window.AioPrinter != null && typeof window.AioPrinter.print === 'function';
}

// [{ name, address }] from the app; anything unexpected gives an empty list.
export function listPaired() {
  if (!hasAppPrinter() || typeof window.AioPrinter.listPaired !== 'function') return [];
  try {
    const list = JSON.parse(window.AioPrinter.listPaired() || '[]');
    if (!Array.isArray(list)) return [];
    return list
      .filter((d) => d && typeof d.address === 'string' && d.address)
      .map((d) => ({ name: String(d.name || d.address), address: d.address }));
  } catch {
    return [];
  }
}

// First use inside the app: the app's printer is chosen unless this device already has a choice.
export function preferAppRoute() {
  if (!hasAppPrinter()) return;
  try {
    if (localStorage.getItem(SETTING_KEY) === null) setPrinter({ route: 'app' });
  } catch {
    // storage blocked: keep the browser print window
  }
}

export async function sendApp(bytes, ctx = {}) {
  const setting = ctx.setting ?? getPrinter();
  const address = setting.appPrinter;
  if (!address) {
    const err = new Error('No printer chosen in the app');
    err.code = 'appNoPrinter';
    throw err;
  }
  const result = String(window.AioPrinter.print(address, toBase64(bytes)) ?? '');
  if (result === 'ok') return;
  const err = new Error(result.startsWith('error:') ? result.slice(6).trim() || 'App print failed' : 'App print failed');
  err.code = 'appFailed';
  throw err;
}

export const appRoute = {
  labelKey: 'printer.route.app',
  label: "This app's printer",
  wants: 'bytes',
  available: hasAppPrinter,
  send: sendApp,
};
