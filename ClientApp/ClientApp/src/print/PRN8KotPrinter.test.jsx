// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { printDocument, printReceiptElement } from './directPrint';
import { billCopies, settingFor } from './kotPrinter';
import KotPrinterPick from './KotPrinterPick';
import { setPrinter } from './printerSetting';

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
  vi.stubGlobal('fetch', vi.fn(async (url) => ({ ok: true, json: async () => {
    const u = String(url);
    if (u.includes('print-settings')) return { paperWidth: 80 };
    if (u.includes('/api/orders/')) return { id: 5, tokenNumber: 12, orderType: 'Takeaway', status: 'Received', createdAt: '2026-12-24T10:00:00Z', items: [{ itemName: 'Thali', quantity: 1, unitPrice: 100 }] };
    return { productName: 'POS' };
  } })));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  delete window.allInOnePos;
  delete window.chrome;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const KITCHEN = { name: 'Kitchen RP', isDefault: false, receipt: true };

// PRN8 (owner, 24 Dec 2026)
describe('PRN8 kitchen printer and copies', () => {
  it('the kitchen ticket goes to the kitchen printer on its own paper, everything else to the counter', async () => {
    inApp([RP, HP, KITCHEN]);
    setPrinter({ route: 'windows-app', windowsPrinter: 'RP-80 Printer', windowsReceipt: true, kotWindowsPrinter: 'Kitchen RP', kotWindowsReceipt: true, kotWidthMm: 58 });
    expect((await printDocument({ kind: 'kot', id: 5 })).ok).toBe(true);
    expect(sent[0]).toMatchObject({ type: 'print', printer: 'Kitchen RP', widthMm: 58 });
    await printDocument({ kind: 'test' });
    expect(sent[1]).toMatchObject({ printer: 'RP-80 Printer', widthMm: 80 });
  });

  it('without a kitchen printer, or on a route with one printer, nothing changes (negative)', () => {
    const one = { route: 'windows-app', windowsPrinter: 'A' };
    expect(settingFor('kot', one)).toBe(one);
    expect(settingFor('bill', { ...one, kotWindowsPrinter: 'B' }).windowsPrinter).toBe('A');
    const ble = { route: 'ble', kotWindowsPrinter: 'B', kotAppPrinter: 'C' };
    expect(settingFor('kot', ble)).toBe(ble);
    expect(settingFor('kot', { route: 'app', appPrinter: 'x', kotAppPrinter: 'y' }).appPrinter).toBe('y');
  });

  it('a grocery bill prints as many copies as asked; a wrong number is one copy (negative)', async () => {
    inApp();
    setPrinter({ route: 'windows-app', windowsPrinter: 'HP LaserJet', windowsReceipt: false });
    const element = document.createElement('div');
    element.className = 'retail-receipt';
    element.textContent = 'Bill 5';
    await printReceiptElement({ element, css: '', openWindow: () => {}, copies: 2 });
    expect(sent).toHaveLength(2);
    expect(sent[1].html).toBe(sent[0].html);
    expect([undefined, 0, -1, 1.5, 'x', 2, 9].map((n) => billCopies({ billCopies: n }))).toEqual([1, 1, 1, 1, 1, 2, 3]);
  });

  it('the Printer card offers copies and the kitchen printer; a grocery shop only copies (negative)', () => {
    inApp([RP, KITCHEN]);
    const onChange = vi.fn();
    const setting = { route: 'windows-app', windowsPrinter: 'RP-80 Printer' };
    const show = (props) => render(<I18nProvider initialLang="en"><KotPrinterPick setting={setting} onChange={onChange} {...props} /></I18nProvider>);
    show({ showKot: true });
    fireEvent.change(screen.getByLabelText('Copies of every bill'), { target: { value: '2' } });
    expect(onChange).toHaveBeenLastCalledWith({ billCopies: 2 });
    fireEvent.change(screen.getByLabelText('Printer for the kitchen ticket (KOT)'), { target: { value: 'Kitchen RP' } });
    expect(onChange).toHaveBeenLastCalledWith({ kotWindowsPrinter: 'Kitchen RP', kotWindowsReceipt: true });
    expect(screen.queryByLabelText('Paper of the kitchen printer')).not.toBeInTheDocument();
    cleanup();
    show({ showKot: false });
    expect(screen.queryByLabelText('Printer for the kitchen ticket (KOT)')).not.toBeInTheDocument();
    cleanup();
    render(<I18nProvider initialLang="en"><KotPrinterPick setting={{ route: 'ble' }} onChange={onChange} showKot /></I18nProvider>);
    expect(screen.queryByLabelText('Printer for the kitchen ticket (KOT)')).not.toBeInTheDocument();
  });
});
