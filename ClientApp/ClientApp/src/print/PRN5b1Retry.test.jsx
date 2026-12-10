// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { PRINT_RETRY_MS, printDocument, registerRoute, unregisterRoute } from './directPrint';
import { getPrinterStatus, setPrinter } from './printerSetting';
import { autoPrintAllowed, claimBillAutoPrint, forgetAutoPrints } from './autoPrint';

vi.mock('html-to-image', () => ({
  toCanvas: vi.fn(async () => ({
    width: 16,
    height: 2,
    getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(16 * 2 * 4).fill(0) }) }),
  })),
}));

// PRN5b1: one quiet retry for app, BLE and USB printers, the last print saved as ok/failed, and the auto-print rules.
const ADDRESS = '00:11:22:33:44:55';
const FAILED = 'Could not print. Check the printer is on and paired.';

function fakeApp(...answers) {
  const queue = [...answers];
  const app = {
    listPaired: vi.fn(() => JSON.stringify([{ name: 'E2E-58', address: ADDRESS }])),
    print: vi.fn(() => (queue.length > 1 ? queue.shift() : queue[0])),
  };
  window.AioPrinter = app;
  return app;
}

function stubFetch() {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/print-settings') return { ok: true, json: async () => ({ paperWidth: 58, printLanguage: 'en' }) };
    if (url === '/api/about') return { ok: true, json: async () => ({ productName: 'AllInOne POS' }) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

beforeEach(() => {
  localStorage.clear();
  forgetAutoPrints();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete window.AioPrinter;
  unregisterRoute('prn5b-fake');
  localStorage.clear();
});

describe('PRN5b1 quiet retry and printer status', () => {
  it('waits 1.5 s by default before the one retry', () => {
    expect(PRINT_RETRY_MS).toBe(1500);
  });

  it('a send that fails once and then works shows no toast and saves the status as ok', async () => {
    const app = fakeApp('error:Connection lost', 'ok');
    stubFetch();
    setPrinter({ route: 'app', appPrinter: ADDRESS });
    const showToast = vi.fn();
    const res = await printDocument({ kind: 'test', showToast, t: (k) => k, retryDelayMs: 10 });
    expect(res.ok).toBe(true);
    expect(app.print).toHaveBeenCalledTimes(2);
    expect(showToast).not.toHaveBeenCalled();
    expect(getPrinterStatus()).toBe(true);
  });

  it('negative: a send that fails twice shows the toast with Use print window and saves the status as failed', async () => {
    const app = fakeApp('error:Paper out');
    stubFetch();
    setPrinter({ route: 'app', appPrinter: ADDRESS });
    const showToast = vi.fn();
    const res = await printDocument({ kind: 'test', showToast, t: (k) => k, retryDelayMs: 10 });
    expect(res.ok).toBe(false);
    expect(app.print).toHaveBeenCalledTimes(2);
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith(FAILED, 'error', expect.objectContaining({ label: 'Use print window' }));
    expect(getPrinterStatus()).toBe(false);
  });

  it('negative: a setup problem (no printer chosen in the app) is not retried', async () => {
    const app = fakeApp('ok');
    stubFetch();
    setPrinter({ route: 'app' });
    const showToast = vi.fn();
    const res = await printDocument({ kind: 'test', showToast, t: (k) => k, retryDelayMs: 10 });
    expect(res.ok).toBe(false);
    expect(app.print).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('No printer chosen in the app. Choose a paired printer.', 'error', expect.objectContaining({ label: 'Use print window' }));
    expect(getPrinterStatus()).toBe(false);
  });

  it('negative: a route that does not reconnect is sent only once', async () => {
    stubFetch();
    const send = vi.fn(async () => { throw new Error('printer offline'); });
    registerRoute('prn5b-fake', { available: () => true, wants: 'bytes', send });
    setPrinter({ route: 'prn5b-fake' });
    const res = await printDocument({ kind: 'test', showToast: vi.fn(), t: (k) => k, retryDelayMs: 10 });
    expect(res.ok).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('the browser print window does not change the printer status', async () => {
    vi.stubGlobal('open', vi.fn());
    const res = await printDocument({ kind: 'bill', id: 7 });
    expect(res.route).toBe('browser');
    expect(getPrinterStatus()).toBe(null);
  });
});

describe('PRN5b1 auto-print rules', () => {
  it('is off until the device setting is ticked', () => {
    setPrinter({ route: 'app', appPrinter: ADDRESS });
    expect(autoPrintAllowed('bill', ['cashier'])).toBe(false);
    expect(autoPrintAllowed('kot', ['cashier'])).toBe(false);
  });

  it('prints bills and KOTs for cashier, manager and owner when ticked with a direct printer', () => {
    setPrinter({ route: 'app', appPrinter: ADDRESS, autoPrintBill: true, autoPrintKot: true });
    for (const role of ['cashier', 'manager', 'admin']) {
      expect(autoPrintAllowed('bill', [role])).toBe(true);
      expect(autoPrintAllowed('kot', [role])).toBe(true);
    }
  });

  it('bill and KOT are separate choices', () => {
    setPrinter({ route: 'ble', autoPrintBill: true });
    expect(autoPrintAllowed('bill', ['cashier'])).toBe(true);
    expect(autoPrintAllowed('kot', ['cashier'])).toBe(false);
  });

  it('negative: never with the browser print window', () => {
    setPrinter({ route: 'browser', autoPrintBill: true, autoPrintKot: true });
    expect(autoPrintAllowed('bill', ['admin'])).toBe(false);
    expect(autoPrintAllowed('kot', ['admin'])).toBe(false);
  });

  it('negative: never for waiter or kitchen logins', () => {
    setPrinter({ route: 'app', appPrinter: ADDRESS, autoPrintBill: true, autoPrintKot: true });
    expect(autoPrintAllowed('bill', ['waiter'])).toBe(false);
    expect(autoPrintAllowed('kot', ['waiter'])).toBe(false);
    expect(autoPrintAllowed('bill', ['kitchen'])).toBe(false);
    expect(autoPrintAllowed('bill', [])).toBe(false);
    expect(autoPrintAllowed('bill', undefined)).toBe(false);
  });

  it('a bill is auto-printed only once, also when it is opened again', () => {
    expect(claimBillAutoPrint(41)).toBe(true);
    expect(claimBillAutoPrint(41)).toBe(false);
    expect(claimBillAutoPrint(42)).toBe(true);
    expect(claimBillAutoPrint(null)).toBe(false);
  });
});
