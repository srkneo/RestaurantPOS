// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import PrinterSettingsCard from './PrinterSettingsCard';
import { availableRoutes, printDocument } from './directPrint';
import { getPrinter, setPrinter } from './printerSetting';
import { APP_PRINT_LIMIT_MS, listPaired, preferAppRoute, sendApp } from './routes/app';

vi.mock('html-to-image', () => ({
  toCanvas: vi.fn(async () => ({
    width: 16,
    height: 2,
    getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(16 * 2 * 4).fill(0) }) }),
  })),
}));

// APP1a1: the page inside the AllInOne POS Android app prints through window.AioPrinter.
const ROUTE = "This app's printer";
const PAIRED = JSON.stringify([{ name: 'SHREYANS-588', address: '00:11:22:33:44:55' }, { name: 'Kitchen 80mm', address: 'AA:BB:CC:DD:EE:FF' }]);

function fakeApp({ paired = PAIRED, result = 'ok' } = {}) {
  const bridge = { listPaired: vi.fn(() => paired), print: vi.fn(() => result) };
  window.AioPrinter = bridge;
  return bridge;
}

function stubFetch() {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    if (url === '/api/print-settings') return { ok: true, json: async () => ({ paperWidth: 58, printLanguage: 'en' }) };
    if (url === '/api/about') return { ok: true, json: async () => ({ productName: 'AllInOne POS' }) };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
}

const renderCard = () => render(<I18nProvider><ToastProvider><PrinterSettingsCard /></ToastProvider></I18nProvider>);

beforeEach(() => { localStorage.clear(); });
afterEach(() => { cleanup(); delete window.AioPrinter; vi.unstubAllGlobals(); localStorage.clear(); });

describe('APP1a1 this app\'s printer', () => {
  it('is listed only inside the app (window.AioPrinter)', () => {
    expect(availableRoutes((k) => k).some((r) => r.name === 'app')).toBe(false);
    fakeApp();
    expect(availableRoutes((k) => k).some((r) => r.name === 'app')).toBe(true);
  });

  it('lists the printers paired in Android and saves the chosen one on this device', () => {
    fakeApp();
    setPrinter({ route: 'app' });
    renderCard();
    expect(within(screen.getByLabelText('Print with')).getByRole('option', { name: ROUTE })).toBeInTheDocument();
    const pick = screen.getByLabelText('Choose a paired printer');
    expect(within(pick).getByRole('option', { name: 'SHREYANS-588' })).toBeInTheDocument();
    fireEvent.change(pick, { target: { value: 'AA:BB:CC:DD:EE:FF' } });
    expect(getPrinter().appPrinter).toBe('AA:BB:CC:DD:EE:FF');
  });

  it('no paired printers: says to pair the printer in Android first', () => {
    fakeApp({ paired: '[]' });
    setPrinter({ route: 'app' });
    renderCard();
    expect(screen.getByText('No paired printers. Pair the printer in Android Bluetooth settings first.')).toBeInTheDocument();
  });

  it('a broken answer from the app gives an empty list, not an error', () => {
    fakeApp({ paired: 'not json' });
    expect(listPaired()).toEqual([]);
    fakeApp({ paired: JSON.stringify({ address: 'x' }) });
    expect(listPaired()).toEqual([]);
  });

  it('sends the base64 of the bytes to the chosen printer', async () => {
    const app = fakeApp();
    await sendApp(new Uint8Array([27, 64, 65]), { setting: { appPrinter: '00:11:22:33:44:55' } });
    expect(app.print).toHaveBeenCalledWith('00:11:22:33:44:55', 'G0BB');
  });

  it('no printer chosen in the app fails with code appNoPrinter', async () => {
    fakeApp();
    await expect(sendApp(new Uint8Array([1]), { setting: {} })).rejects.toMatchObject({ code: 'appNoPrinter' });
  });

  it('"error:..." from the app shows the print failed toast with Use print window', async () => {
    fakeApp({ result: 'error:Printer is off' });
    stubFetch();
    setPrinter({ route: 'app', appPrinter: '00:11:22:33:44:55' });
    const showToast = vi.fn();
    const res = await printDocument({ kind: 'test', showToast, t: (k) => k });
    expect(res.ok).toBe(false);
    expect(res.error.message).toBe('Printer is off');
    expect(showToast).toHaveBeenCalledWith('Could not print. Check the printer is on and paired.', 'error', expect.objectContaining({ label: 'Use print window' }));
  });

  it('inside the app the app printer is chosen on first use, but not over a saved choice', () => {
    fakeApp();
    preferAppRoute();
    expect(getPrinter().route).toBe('app');
    localStorage.clear();
    setPrinter({ route: 'browser' });
    preferAppRoute();
    expect(getPrinter().route).toBe('browser');
    delete window.AioPrinter;
    localStorage.clear();
    preferAppRoute();
    expect(getPrinter().route).toBe('browser');
  });
});

// PRNWAIT1: the new app prints beside the page and answers later.
describe('PRNWAIT1 the page never waits for the printer', () => {
  const setting = { appPrinter: '00:11:22:33:44:55' };
  const newApp = () => {
    const app = { ...fakeApp(), startPrint: vi.fn() };
    window.AioPrinter = app;
    return app;
  };
  afterEach(() => { vi.useRealTimers(); delete window.aioPrinted; });

  it('gives the print to the app and is ready when the app says ok', async () => {
    const app = newApp();
    const first = sendApp(new Uint8Array([27, 64, 65]), { setting });
    const second = sendApp(new Uint8Array([1]), { setting });
    expect(app.print).not.toHaveBeenCalled();
    expect(app.startPrint.mock.calls[0].slice(1)).toEqual(['00:11:22:33:44:55', 'G0BB']);
    const [a, b] = app.startPrint.mock.calls.map((c) => c[0]);
    expect(a).not.toBe(b);
    window.aioPrinted(b, 'error:Bluetooth is off.');
    window.aioPrinted(a, 'ok');
    window.aioPrinted('print-unknown', 'ok');
    await expect(first).resolves.toBeUndefined();
    await expect(second).rejects.toMatchObject({ code: 'appFailed', message: 'Bluetooth is off.' });
  });

  it('a printer that stopped is said in clear words and not tried again', async () => {
    const app = newApp();
    app.startPrint.mockImplementation((id) => setTimeout(() => window.aioPrinted(id, 'stopped:No paper'), 0));
    stubFetch();
    setPrinter({ route: 'app', appPrinter: '00:11:22:33:44:55' });
    const showToast = vi.fn();
    const result = await printDocument({ kind: 'test', showToast, t: (k) => k, retryDelayMs: 0 });
    expect(result.ok).toBe(false);
    expect(app.startPrint).toHaveBeenCalledTimes(1);
    expect(showToast.mock.calls[0][0]).toBe('The printer stopped. Check the paper and the lid, then print again.');
  });

  it('an app that never answers does not leave the print open for ever', async () => {
    vi.useFakeTimers();
    newApp();
    const print = expect(sendApp(new Uint8Array([1]), { setting })).rejects.toMatchObject({ code: 'appStopped' });
    await vi.advanceTimersByTimeAsync(APP_PRINT_LIMIT_MS + 1);
    await print;
  });
});
