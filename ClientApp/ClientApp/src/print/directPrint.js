import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { deviceLayout, getPrinter, setPrinterStatus } from './printerSetting';
import { receiptBytes } from './receiptBytes';
import { androidAppRoute, buildHtmlDocument, inlineImages } from './routes/androidApp';
import { bleRoute } from './routes/ble';
import { serialRoute } from './routes/serial';
import { shopPcRoute } from './routes/shopPc';
import { appRoute, preferAppRoute } from './routes/app';
import { preferWindowsRoute, windowsRoute } from './routes/windowsApp';
import { onPhoneAlone } from '../phone/where';
import { billCopies, settingFor } from './kotPrinter';
import BillReceipt from './BillReceipt';
import KotTicket from './KotTicket';
import CreditNoteReceipt from './CreditNoteReceipt';
import DayReport from './DayReport';
import TestReceipt from './TestReceipt';

const routes = new Map();
routes.set('android-app', androidAppRoute);
routes.set('ble', bleRoute);
routes.set('serial', serialRoute);
routes.set('shop-pc', shopPcRoute);
routes.set('app', appRoute);
routes.set('windows-app', windowsRoute);

// PRN5b: a printer that dropped its connection gets one quiet retry before the error toast.
// These routes reconnect inside send (BLE gatt.connect, serial re-opens the remembered port, the app re-opens the socket).
export const PRINT_RETRY_MS = 1500;
const RECONNECT_ROUTES = new Set(['ble', 'serial', 'app']);
// Setup problems, and a printer that stopped in the middle: trying again cannot help, so the toast shows at once.
const SETUP_CODES = new Set(['notFound', 'serialNotFound', 'usbBusy', 'shopNoPrinter', 'shopNoUsb', 'appNoPrinter', 'appStopped', 'tooBig', 'windowsNoPrinter', 'windowsOffline']);

export function registerRoute(name, handler) {
  if (!name || !handler) return;
  routes.set(name, handler);
}

export function unregisterRoute(name) {
  routes.delete(name);
}

export function availableRoutes(t = (k) => k) {
  // OFFA8: the offline Android app has no print window and no helper app: only its own Bluetooth printer.
  const phone = onPhoneAlone();
  const list = phone ? [] : [{ name: 'browser', label: t('printer.route.browser') }];
  for (const [name, handler] of routes.entries()) {
    if (phone && name !== 'app') continue;
    try {
      if (handler?.available?.()) {
        const translated = handler.labelKey ? t(handler.labelKey) : null;
        const label = translated && translated !== handler.labelKey ? translated : (handler.label ?? name);
        list.push({ name, label });
      }
    } catch {
      // route availability check failed; keep browser fallback available
    }
  }
  return list;
}

export function documentUrl({ kind, id, round = null, date = '', auto = true, kot = null, kotRound = null }) {
  const autoQuery = auto ? 'auto=1' : '';
  if (kind === 'bill') {
    // BUGFIX5: KOT and bill in the print window: ?kot=<order id> puts that order's KOT first (its own page), then the bill, in one print.
    const params = [];
    if (autoQuery) params.push(autoQuery);
    if (kot != null && /^\d+$/.test(String(kot))) {
      params.push(`kot=${kot}`);
      if (kotRound && Number(kotRound) > 1) params.push(`round=${kotRound}`);
    }
    return `/print/bill/${id}${params.length ? `?${params.join('&')}` : ''}`;
  }
  if (kind === 'kot') {
    const params = [];
    if (autoQuery) params.push(autoQuery);
    if (round && Number(round) > 1) params.push(`round=${round}`);
    return `/print/kot/${id}${params.length ? `?${params.join('&')}` : ''}`;
  }
  if (kind === 'credit-note') return `/print/credit-note/${id}${autoQuery ? `?${autoQuery}` : ''}`;
  if (kind === 'day') {
    const params = [];
    if (date) params.push(`date=${encodeURIComponent(date)}`);
    if (autoQuery) params.push(autoQuery);
    return `/print/day${params.length ? `?${params.join('&')}` : ''}`;
  }
  if (kind === 'test') return `/print/test${autoQuery ? `?${autoQuery}` : ''}`;
  throw new Error(`Unknown print kind: ${kind}`);
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// PRN7b: the texts behind the bill's QR images, keyed by the image src; nothing when the server cannot give them.
async function qrTexts(id, { qrUrl, reviewQrUrl, feedbackQrUrl, billQrUrl }) {
  if (!qrUrl && !reviewQrUrl && !feedbackQrUrl && !billQrUrl) return {};
  const texts = await fetchJson(`/api/bills/${id}/qr-texts?origin=${encodeURIComponent(window.location.origin)}`).catch(() => null);
  const bySrc = {};
  const pairs = [[qrUrl, texts?.upi], [reviewQrUrl, texts?.review], [feedbackQrUrl, texts?.feedback], [billQrUrl, texts?.billLink]];
  for (const [src, value] of pairs) {
    if (src && typeof value === 'string' && value) bySrc[src] = value;
  }
  return bySrc;
}

// BILL1b3: this device's paper width and bill language (Printer on this device) win over the shop's print settings.
// PRN7b: bytesRoute = a printer that gets ESC/POS bytes. With Print logo and pictures on bills OFF (the default, also on
// an older server) such a print is plain English text without the logo, and the QR codes get their texts for GS ( k.
async function loadElementAndMeta({ kind, id, round, date }, setting, bytesRoute = false) {
  const settings = await fetchJson('/api/print-settings');
  const { widthMm, lang } = deviceLayout(settings, setting);
  const pictures = settings?.picturesOnBill === true || !bytesRoute;
  const printLang = pictures ? lang : 'en';

  if (kind === 'bill') {
    const bill = await fetchJson(`/api/bills/${id}`);
    const showQr = settings.upiReady && bill.status === 'Unpaid' && Number(bill.amountDue) > 0;
    const qrUrl = showQr ? `/api/bills/${id}/upi-qr.svg?due=${bill.amountDue}` : null;
    const reviewQrUrl = settings.reviewReady && bill.status !== 'Void' ? '/api/review-qr.svg' : null;
    const feedbackQrUrl = settings.feedbackReady && bill.status !== 'Void'
      ? `/api/bills/${id}/feedback-qr.svg?origin=${encodeURIComponent(window.location.origin)}` : null;
    // BILL1b2: the outlet logo and the QR of the WhatsApp bill link, when the owner turned them on.
    const logoUrl = pictures && settings.logoOnBill ? '/api/store/logo' : null;
    const billQrUrl = settings.billQrOnBill && bill.status !== 'Void'
      ? `/api/bills/${id}/bill-qr.svg?origin=${encodeURIComponent(window.location.origin)}` : null;
    const qrBySrc = pictures ? {} : await qrTexts(id, { qrUrl, reviewQrUrl, feedbackQrUrl, billQrUrl });
    return {
      widthMm,
      lang,
      pictures,
      qrBySrc,
      node: React.createElement(BillReceipt, {
        bill,
        lang: printLang,
        width: widthMm,
        duplicate: bill.printCount > 0,
        qrUrl,
        reviewQrUrl,
        feedbackQrUrl,
        bigToken: settings.tokensReady,
        logoUrl,
        billQrUrl,
      }),
    };
  }
  if (kind === 'kot') {
    const order = await fetchJson(`/api/orders/${id}`);
    return { widthMm, lang, pictures, qrBySrc: {}, node: React.createElement(KotTicket, { order, lang: printLang, width: widthMm, round }) };
  }
  if (kind === 'credit-note') {
    const note = await fetchJson(`/api/credit-notes/${id}`);
    return { widthMm, lang, pictures, qrBySrc: {}, node: React.createElement(CreditNoteReceipt, { note, lang: printLang, width: widthMm }) };
  }
  if (kind === 'day') {
    const query = date ? `?date=${encodeURIComponent(date)}` : '';
    const report = await fetchJson(`/api/reports/day${query}`);
    return { widthMm, lang, pictures, qrBySrc: {}, node: React.createElement(DayReport, { report, lang: printLang, width: widthMm }) };
  }
  const about = await fetchJson('/api/about').catch(() => ({}));
  return { widthMm, lang, pictures, qrBySrc: {}, node: React.createElement(TestReceipt, { businessName: about?.productName || 'AllInOne POS', width: widthMm }) };
}

// PRN5ad: wait (at most 1 s) for the receipt fonts so html-to-image draws the real letters.
async function waitForFonts(timeoutMs = 1000) {
  try {
    if (typeof document === 'undefined' || !document.fonts) return;
    await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, timeoutMs))]);
  } catch {
    // no fonts API: print with the fonts already loaded
  }
}

async function renderOffScreen(node) {
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-10000px';
  host.style.top = '0';
  document.body.appendChild(host);
  const root = createRoot(host);
  // PRN5ad: render now, not on React's next task, so the receipt is in the page before it becomes an image.
  flushSync(() => root.render(node));
  await waitForFonts();
  await new Promise((r) => setTimeout(r, 0));
  return {
    element: host.firstElementChild || host,
    cleanup: () => {
      root.unmount();
      host.remove();
    },
  };
}

// PRN5b: send once; if a reconnecting route fails for a reason other than its setup, wait and send the same data once more.
async function sendWithRetry(route, routeName, payload, ctx, retryDelayMs) {
  try {
    await route.send(payload, ctx);
  } catch (err) {
    if (!RECONNECT_ROUTES.has(routeName) || SETUP_CODES.has(err?.code)) throw err;
    await new Promise((r) => setTimeout(r, retryDelayMs));
    await route.send(payload, ctx);
  }
}

// WIN1b: the direct printer of this device ({ setting, route }), or no route when it prints through the browser print window.
export function directPrinter() {
  preferAppRoute();
  preferWindowsRoute();
  const setting = getPrinter();
  const route = setting.route !== 'browser' ? routes.get(setting.route) : null;
  return { setting, route: route?.available?.() ? route : null };
}

const wantsHtml = (route, setting) => (typeof route.wants === 'function' ? route.wants(setting) : route.wants) === 'html';

// PRN5b: a print that failed marks the printer red and says why, with the print window as the way out.
function printFailed(err, setting, { showToast, t, openWindow }) {
  setPrinterStatus(false);
  // PRN5ad: say why printing failed in the console; the toast for the shop stays short.
  console.error(`[print] route=${setting.route} code=${err?.code ?? ''} ${err?.message ?? String(err)}`);
  if (showToast) {
    const known = {
      notFound: ['printer.notFound', 'No Bluetooth printer chosen. Tap Choose printer.'],
      tooBig: ['printer.tooBig', 'This print is too big for the Bluetooth printer. Use the print window.'],
      serialNotFound: ['printer.serialNotFound', 'No printer chosen on this computer. Tap Choose printer.'],
      usbBusy: ['printer.usbBusy', 'Windows is using this USB printer. Use the print window, or pick a USB-serial printer.'],
      shopNoPrinter: ['printer.shopNoPrinter', 'No printer is set up on the shop PC.'],
      shopNoAnswer: ['printer.shopNoAnswer', 'Printer did not answer.'],
      shopNoUsb: ['printer.shopNoUsb', 'USB printer not found on the shop PC.'],
      appNoPrinter: ['printer.appNoPrinter', 'No printer chosen in the app. Choose a paired printer.'],
      appStopped: ['printer.appStopped', 'The printer stopped. Check the paper and the lid, then print again.'],
      windowsNoPrinter: ['printer.windowsNoPrinter', 'This printer is not in Windows any more. Choose a printer on the Printer page.'],
      windowsOffline: ['printer.windowsOffline', 'The printer is off or not connected to this PC.'],
    };
    const [key, fallback] = (err && Object.hasOwn(known, err.code) && known[err.code])
      || ['printer.failed', 'Could not print. Check the printer is on and paired.'];
    const msg = t(key);
    const phone = onPhoneAlone();
    const actionLabel = t(phone ? 'printer.choose' : 'printer.useWindow');
    showToast(
      msg === key ? fallback : msg,
      'error',
      {
        label: actionLabel === 'printer.useWindow' ? 'Use print window' : actionLabel,
        onClick: phone ? () => window.location.assign('/printer') : openWindow,
      },
    );
  }
}

// WIN1b: prints a receipt that is already on the page (the grocery bill, credit note and shift report) on the direct printer
// of this device. The caller opens the print window itself when there is none. A Bluetooth (BLE) printer gets plain text
// unless Print logo and pictures on bills is on (PRN7b); the others get the receipt as it looks, with Gujarati and Hindi names.
export async function printReceiptElement({ element, css, classFor = () => '', openWindow, showToast = null, t = (k) => k, retryDelayMs = PRINT_RETRY_MS, copies = 1 }) {
  const { setting, route } = directPrinter();
  if (!route) return { ok: false, route: 'browser' };
  let host = null;
  try {
    const settings = await fetchJson('/api/print-settings').catch(() => null);
    const { widthMm, lang } = deviceLayout(settings, setting);
    const copy = element.cloneNode(true);
    copy.className = classFor(widthMm);
    // A picture of the receipt for the printer, not a second receipt on the page: nothing to read or find in it.
    for (const el of [copy, ...copy.querySelectorAll('[data-testid]')]) delete el.dataset.testid;
    host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-10000px;top:0;width:100mm';
    host.setAttribute('aria-hidden', 'true');
    host.appendChild(copy);
    document.body.appendChild(host);
    const ctx = { widthMm, lang, setting, showToast, t };
    let payload;
    if (wantsHtml(route, setting)) {
      await inlineImages(copy);
      payload = [buildHtmlDocument(copy, css)];
    } else {
      await waitForFonts();
      payload = await receiptBytes({ element: copy, widthMm, lang, pictures: setting.route !== 'ble' || settings?.picturesOnBill === true });
    }
    for (let n = 0; n < copies; n += 1) await sendWithRetry(route, setting.route, payload, ctx, retryDelayMs);
    setPrinterStatus(true);
    return { ok: true, route: setting.route };
  } catch (err) {
    printFailed(err, setting, { showToast, t, openWindow });
    return { ok: false, route: setting.route, error: err };
  } finally {
    host?.remove();
  }
}

// BUGFIX5: kot and kotRound are used only when the print window opens (no direct printer); a direct printer prints the bill alone.
export async function printDocument({
  kind, id = null, round = null, date = '', auto = true, kot = null, kotRound = null, showToast = null, t = (k) => k, retryDelayMs = PRINT_RETRY_MS,
}) {
  const url = documentUrl({ kind, id, round, date, auto });
  const printer = directPrinter();
  const { route } = printer;
  const setting = settingFor(kind, printer.setting);
  const copies = kind === 'bill' ? billCopies(setting) : 1;
  // OFFA8: a stall without a printer sells without a message about a kitchen slip each time.
  if (kind === 'kot' && onPhoneAlone() && !setting.appPrinter) return { ok: true, route: 'none' };
  if (!route) {
    window.open(kot == null ? url : documentUrl({ kind, id, round, date, auto, kot, kotRound }), '_blank', 'noopener');
    return { ok: true, route: 'browser' };
  }

  let unmount = null;
  try {
    const html = wantsHtml(route, setting);
    const { widthMm, lang, pictures, qrBySrc, node } = await loadElementAndMeta({ kind, id, round, date }, setting, !html);
    const rendered = await renderOffScreen(node);
    unmount = rendered.cleanup;
    if (html) {
      await inlineImages(rendered.element);
      const page = [buildHtmlDocument(rendered.element)];
      for (let n = 0; n < copies; n += 1) await sendWithRetry(route, setting.route, page, { kind, id, round, date, widthMm, lang, setting, url, showToast, t }, retryDelayMs);
    } else {
      const bytes = await receiptBytes({ element: rendered.element, widthMm, lang, pictures, qrBySrc });
      for (let n = 0; n < copies; n += 1) await sendWithRetry(route, setting.route, bytes, { kind, id, round, date, widthMm, lang, setting }, retryDelayMs);
    }
    setPrinterStatus(true);
    if (kind === 'bill' && id != null) {
      await fetch(`/api/bills/${id}/printed`, { method: 'POST' }).catch(() => {});
    }
    return { ok: true, route: setting.route };
  } catch (err) {
    printFailed(err, setting, { showToast, t, openWindow: () => window.open(url, '_blank', 'noopener') });
    return { ok: false, error: err };
  } finally {
    if (unmount) unmount();
  }
}
