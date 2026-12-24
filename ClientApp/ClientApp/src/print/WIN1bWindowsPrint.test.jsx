// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { askWindows } from '../windows/windowsApp';
import { availableRoutes, printDocument, printReceiptElement } from './directPrint';
import { connectionChoices, detectDevice, recommendedRoutes } from './detectDevice';
import { getPrinter, setPrinter } from './printerSetting';
import { plainParts } from './plainText';
import { preferWindowsRoute, refreshWindowsPrinters, windowsPrinters } from './routes/windowsApp';
import WindowsPrinterPick from './WindowsPrinterPick';

vi.mock('./renderReceipt', () => ({ renderToCanvas: async () => ({ width: 8, height: 1, getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(32) }) }) }) }));

const RP = { name: 'RP-80 Printer', isDefault: false, receipt: true };
const HP = { name: 'HP LaserJet', isDefault: true, receipt: false };
let sent;
let listeners;
let answer;

// The app's side of the bridge: chrome.webview, as WebView2 gives it to the page.
function inApp(printers = [RP, HP]) {
  sent = [];
  listeners = new Set();
  answer = () => ({ ok: true });
  window.allInOnePos = { platform: 'windows', version: '3.2.1', edition: 'grocery', printers };
  window.chrome = {
    webview: {
      addEventListener: (_, f) => listeners.add(f),
      removeEventListener: (_, f) => listeners.delete(f),
      postMessage: (text) => {
        const message = JSON.parse(text);
        sent.push(message);
        const reply = answer(message);
        if (reply) setTimeout(() => [...listeners].forEach((f) => f({ data: { id: message.id, ...reply } })), 0);
      },
    },
  };
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async (url) => ({ ok: true, json: async () => (String(url).includes('print-settings') ? { paperWidth: 80 } : { productName: 'POS' }) })));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  delete window.allInOnePos;
  delete window.chrome;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('WIN1b printing in the Windows app', () => {
  it('offers the PC printers first in the app and never in a browser (neg)', () => {
    expect(availableRoutes().map((r) => r.name)).not.toContain('windows-app');
    expect(detectDevice({ userAgent: 'Windows NT 10.0' }, window).kind).toBe('desktop');
    inApp();
    const device = detectDevice({ userAgent: 'Windows NT 10.0' }, window);
    expect(device.kind).toBe('windows-app');
    const routes = recommendedRoutes(device, availableRoutes().map((r) => r.name));
    expect(routes).toEqual(['windows-app', 'browser']);
    expect(connectionChoices(device, routes)).toEqual(['windows-app', 'browser', 'unsure']);
  });

  it('chooses a receipt printer by itself once, never an office printer and never over a choice (neg)', () => {
    inApp([HP]);
    preferWindowsRoute();
    expect(getPrinter().route).toBe('browser');
    inApp();
    preferWindowsRoute();
    expect(getPrinter()).toMatchObject({ route: 'windows-app', windowsPrinter: 'RP-80 Printer', windowsReceipt: true });
    setPrinter({ route: 'browser' });
    preferWindowsRoute();
    expect(getPrinter().route).toBe('browser');
  });

  it('a receipt printer gets ESC/POS bytes, an office printer gets the page', async () => {
    inApp();
    setPrinter({ route: 'windows-app', windowsPrinter: 'RP-80 Printer', windowsReceipt: true, widthMm: 58 });
    expect(await printDocument({ kind: 'test' })).toEqual({ ok: true, route: 'windows-app' });
    expect(sent[0]).toMatchObject({ type: 'print', printer: 'RP-80 Printer', widthMm: 58 });
    expect(atob(sent[0].bytes).startsWith('\x1b@')).toBe(true);
    expect(sent[0]).not.toHaveProperty('html');
    setPrinter({ windowsPrinter: 'HP LaserJet', windowsReceipt: false });
    await printDocument({ kind: 'test' });
    expect(sent[1].html).toMatch(/^<!doctype html>/);
    expect(sent[1]).not.toHaveProperty('bytes');
  });

  it.each([
    ['windowsNoPrinter', 'This printer is not in Windows any more. Choose a printer on the Printer page.'],
    ['windowsOffline', 'The printer is off or not connected to this PC.'],
    ['windowsFailed', 'Could not print. Check the printer is on and paired.'],
  ])('%s says why, prints nothing twice and offers the print window (neg)', async (code, text) => {
    inApp();
    answer = () => ({ ok: false, code, message: 'x' });
    setPrinter({ route: 'windows-app', windowsPrinter: 'RP-80 Printer' });
    const showToast = vi.fn();
    expect((await printDocument({ kind: 'test', showToast })).ok).toBe(false);
    expect(sent).toHaveLength(1);
    expect(showToast).toHaveBeenCalledWith(text, 'error', expect.objectContaining({ label: 'Use print window' }));
  });

  it('nothing chosen is an error before anything is sent; no answer is an error after the time is up (neg)', async () => {
    inApp();
    setPrinter({ route: 'windows-app' });
    expect((await printDocument({ kind: 'test' })).error.code).toBe('windowsNoPrinter');
    expect(sent).toHaveLength(0);
    answer = () => null;
    await expect(askWindows('printers', {}, { timeoutMs: 5 })).rejects.toMatchObject({ code: 'windowsFailed' });
    expect(listeners.size).toBe(0);
    delete window.allInOnePos;
    await expect(askWindows('printers')).rejects.toMatchObject({ code: 'windowsFailed' });
  });

  it('only takes the answer with its own id and a clean printer list', async () => {
    inApp([RP, null, { name: 7 }, { name: '' }]);
    expect(windowsPrinters()).toEqual([RP]);
    answer = () => ({ ok: true, printers: [{ name: 'New TM-T82', receipt: true }, 'x'] });
    const wait = refreshWindowsPrinters();
    listeners.forEach((f) => f({ data: { id: 'someone-else', ok: true, printers: [HP] } }));
    listeners.forEach((f) => f({ data: 'text' }));
    expect(await wait).toEqual([{ name: 'New TM-T82', receipt: true, isDefault: false }]);
  });

  it('prints a grocery receipt with the paper class of this PC and leaves the page as it was', async () => {
    inApp();
    setPrinter({ route: 'windows-app', windowsPrinter: 'HP LaserJet', windowsReceipt: false, widthMm: 58 });
    document.body.innerHTML = '<div class="retail-receipt">Bill 7</div>';
    const element = document.querySelector('.retail-receipt');
    const classFor = (mm) => `retail-receipt retail-receipt-${mm}`;
    expect(await printReceiptElement({ element, css: '.retail-receipt{color:#000}', classFor })).toEqual({ ok: true, route: 'windows-app' });
    expect(sent[0].html).toContain('<div class="retail-receipt retail-receipt-58">Bill 7</div>');
    expect(sent[0].html).toContain('.retail-receipt{color:#000}');
    expect(document.body.innerHTML).toBe('<div class="retail-receipt">Bill 7</div>');
    delete window.allInOnePos;
    expect(await printReceiptElement({ element })).toEqual({ ok: false, route: 'browser' });
  });

  it('a grocery bill as plain text keeps its amounts beside the words and leaves Gujarati names out', () => {
    const root = document.createElement('div');
    root.innerHTML = '<div class="retail-receipt-head"><div>Shree Kirana</div></div><table><tbody><tr><td>Sugar<div class="retail-receipt-local">ખાંડ</div></td><td>1</td><td>44.00</td></tr></tbody></table>'
      + '<dl><div><dt>Total</dt><dd>₹44.00</dd></div></dl>';
    const lines = plainParts(root, 32).map((p) => p.line);
    expect(lines[0].trim()).toBe('Shree Kirana');
    expect(lines[0]).toMatch(/^ {8,}/);
    expect(lines[1]).toMatch(/^Sugar +1 44\.00$/);
    expect(lines[2]).toMatch(/^Total +Rs 44\.00$/);
  });

  it('the printer list: pick one, receipt printer ticked by itself, look again finds a new one', async () => {
    inApp();
    const onChange = vi.fn();
    const view = render(<I18nProvider initialLang="en"><WindowsPrinterPick id="t" value={{}} onChange={onChange} /></I18nProvider>);
    fireEvent.change(screen.getByLabelText('Choose a printer installed in Windows'), { target: { value: 'RP-80 Printer' } });
    expect(onChange).toHaveBeenLastCalledWith({ windowsPrinter: 'RP-80 Printer', windowsReceipt: true });
    fireEvent.change(screen.getByLabelText('Choose a printer installed in Windows'), { target: { value: 'HP LaserJet' } });
    expect(onChange).toHaveBeenLastCalledWith({ windowsPrinter: 'HP LaserJet', windowsReceipt: false });
    view.rerender(<I18nProvider initialLang="en"><WindowsPrinterPick id="t" value={{ windowsPrinter: 'HP LaserJet', windowsReceipt: false }} onChange={onChange} /></I18nProvider>);
    fireEvent.click(screen.getByLabelText('Receipt printer (58, 72 or 80 mm paper roll)'));
    expect(onChange).toHaveBeenLastCalledWith({ windowsPrinter: 'HP LaserJet', windowsReceipt: true });
    answer = () => ({ ok: true, printers: [{ name: 'New TM-T82', receipt: true }] });
    fireEvent.click(screen.getByRole('button', { name: 'Look again' }));
    await screen.findByRole('option', { name: 'New TM-T82' });
    // The chosen printer stays in the list although Windows does not have it any more.
    expect(screen.getByRole('option', { name: 'HP LaserJet' })).toBeInTheDocument();
    answer = () => ({ ok: false });
    fireEvent.click(screen.getByRole('button', { name: 'Look again' }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
  });
});
