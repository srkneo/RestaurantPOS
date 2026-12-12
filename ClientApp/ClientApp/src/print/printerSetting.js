const KEY = 'pos.printer';
const STATUS_KEY = 'pos.printer.lastOk';
const DEFAULT_SETTING = { route: 'browser', widthMm: null };
// BILL1b3: a device may print in its own bill language; anything else (or nothing) means the shop setting.
const DEVICE_LANGS = new Set(['en', 'gu', 'hi']);

// PRN5b: other parts of the page (the POS header status chip) listen for this event after every direct print.
export const PRINTER_STATUS_EVENT = 'pos-printer-status';

export function getPrinter() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTING };
    const parsed = JSON.parse(raw);
    const widthMm = parsed?.widthMm === 58 || parsed?.widthMm === 80 ? parsed.widthMm : null;
    const route = typeof parsed?.route === 'string' && parsed.route ? parsed.route : 'browser';
    const setting = { ...DEFAULT_SETTING, ...parsed, route, widthMm };
    if (!DEVICE_LANGS.has(setting.lang)) delete setting.lang;
    return setting;
  } catch {
    return { ...DEFAULT_SETTING };
  }
}

export function setPrinter(next) {
  const merged = { ...getPrinter(), ...(next ?? {}) };
  try {
    localStorage.setItem(KEY, JSON.stringify(merged));
  } catch {
    // storage blocked: keep the caller running without throwing
  }
  return merged;
}

// BILL1b3: the paper width and the bill language this device prints with: its own choice when it has one, else the
// shop's print settings (each one on its own), else 80 mm and English.
export function deviceLayout(settings, setting = getPrinter()) {
  const widthMm = setting?.widthMm ?? settings?.paperWidth ?? 80;
  const lang = setting?.lang ?? settings?.printLanguage ?? 'en';
  return { widthMm, lang };
}

// PRN5b: true after the last direct print worked, false after it failed, null before the first one on this device.
export function getPrinterStatus() {
  try {
    const value = localStorage.getItem(STATUS_KEY);
    if (value === 'true') return true;
    if (value === 'false') return false;
    return null;
  } catch {
    return null;
  }
}

export function setPrinterStatus(ok) {
  try {
    localStorage.setItem(STATUS_KEY, ok ? 'true' : 'false');
  } catch {
    // storage blocked: the status chip simply shows no colour
  }
  try {
    window.dispatchEvent(new Event(PRINTER_STATUS_EVENT));
  } catch {
    // no window (tests without jsdom): nothing listens
  }
}
