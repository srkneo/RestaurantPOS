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

// PRNWAIT1: the app prints beside the page and answers later. A printer without paper used to stop the whole page for ever.
export const APP_PRINT_LIMIT_MS = 90_000;
const waiting = new Map();
let lastId = 0;

function printInApp(address, data) {
  const app = window.AioPrinter;
  // An app from before PRNWAIT1 has only the call that the page waits for.
  if (typeof app.startPrint !== 'function') return String(app.print(address, data) ?? '');
  window.aioPrinted = (id, result) => {
    waiting.get(id)?.(String(result ?? ''));
    waiting.delete(id);
  };
  return new Promise((resolve) => {
    lastId += 1;
    const id = `print-${lastId}`;
    const timer = setTimeout(() => { waiting.delete(id); resolve('stopped:No answer from the app'); }, APP_PRINT_LIMIT_MS);
    waiting.set(id, (result) => { clearTimeout(timer); resolve(result); });
    app.startPrint(id, address, data);
  });
}

export async function sendApp(bytes, ctx = {}) {
  const setting = ctx.setting ?? getPrinter();
  const address = setting.appPrinter;
  if (!address) {
    const err = new Error('No printer chosen in the app');
    err.code = 'appNoPrinter';
    throw err;
  }
  const result = await printInApp(address, toBase64(bytes));
  if (result === 'ok') return;
  if (result.startsWith('stopped:')) {
    const stopped = new Error(result.slice(8).trim() || 'The printer stopped');
    stopped.code = 'appStopped';
    throw stopped;
  }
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
