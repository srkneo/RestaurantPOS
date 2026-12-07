// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { gunzipSync } from 'node:zlib';
import { I18nProvider, useT } from '../i18n/I18nContext';
import { ToastProvider, useToast } from '../ui/ToastContext';
import PrinterSettingsCard from './PrinterSettingsCard';
import { printDocument, availableRoutes } from './directPrint';
import { setPrinter } from './printerSetting';
import { isAndroidAvailable } from './routes/androidApp';

const realLocation = window.location;
const realUA = navigator.userAgent;

function setUA(ua) {
  Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
}

function setVisibility(state) {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
}

function decodeIntentContent(intentUrl) {
  const m = /^intent:\/\/#Intent;scheme=print-intent;S\.content=([^;]+);end$/.exec(intentUrl);
  if (!m) throw new Error(`Bad intent URL: ${intentUrl}`);
  const b64 = decodeURIComponent(m[1]);
  const gz = Buffer.from(b64, 'base64');
  const json = gunzipSync(gz).toString('utf8');
  return JSON.parse(json);
}

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  setUA(realUA);
  setVisibility('visible');
  Object.defineProperty(window, 'location', { value: realLocation, writable: true, configurable: true });
});

describe('PRN1 Android printer app route', () => {
  it('is available only on Android user agents with CompressionStream', () => {
    setUA('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/122.0.0.0');
    expect(isAndroidAvailable()).toBe(false);
    expect(availableRoutes().map((r) => r.name)).not.toContain('android-app');

    setUA('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)');
    expect(isAndroidAvailable()).toBe(false);

    setUA('Mozilla/5.0 (Linux; Android 13; Pixel 6) Chrome/120.0.0.0 Mobile Safari/537.36');
    expect(typeof window.CompressionStream).toBe('function');
    expect(isAndroidAvailable()).toBe(true);
    expect(availableRoutes().map((r) => r.name)).toContain('android-app');

    const prevCS = window.CompressionStream;
    try {
      Object.defineProperty(window, 'CompressionStream', { value: undefined, configurable: true });
      expect(isAndroidAvailable()).toBe(false);
    } finally {
      Object.defineProperty(window, 'CompressionStream', { value: prevCS, configurable: true });
    }
  });

  it('lists Android printer app in PrinterSettingsCard on Android and hides it on desktop', () => {
    setUA('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/122.0.0.0');
    const desktop = render(<I18nProvider><ToastProvider><PrinterSettingsCard /></ToastProvider></I18nProvider>);
    expect(screen.queryByRole('option', { name: 'Android printer app (Open ESC/POS Print Service)' })).not.toBeInTheDocument();
    desktop.unmount();

    setUA('Mozilla/5.0 (Linux; Android 13; Pixel 6) Chrome/120.0.0.0 Mobile Safari/537.36');
    render(<I18nProvider><ToastProvider><PrinterSettingsCard /></ToastProvider></I18nProvider>);
    const select = screen.getByLabelText('Print with');
    expect(screen.getByRole('option', { name: 'Android printer app (Open ESC/POS Print Service)' })).toBeInTheDocument();

    fireEvent.change(select, { target: { value: 'android-app' } });
    expect(JSON.parse(localStorage.getItem('pos.printer'))).toEqual({ route: 'android-app', widthMm: null });
    expect(screen.getByText(/Install the free Open ESC\/POS Print Service app/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download Open ESC/POS Print Service (GitHub)' })).toHaveAttribute(
      'href',
      'https://github.com/farminos/open-escpos-print-service/releases',
    );
  });

  it('builds a gzipped base64 HTML intent with data: images and posts bill printed count', async () => {
    setUA('Mozilla/5.0 (Linux; Android 13; Pixel 6) Chrome/120.0.0.0 Mobile Safari/537.36');
    setPrinter({ route: 'android-app', widthMm: 58 });
    const assign = vi.fn();
    Object.defineProperty(window, 'location', { value: { ...realLocation, assign }, writable: true, configurable: true });

    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
      calls.push({ url, method: options?.method ?? 'GET' });
      if (url === '/api/bills/7') {
        return {
          ok: true,
          json: async () => ({
            id: 7, invoiceNumber: 'INV/42', tokenNumber: 12, orderType: 'Takeaway',
            issuedAt: '2026-12-07T01:00:00Z', status: 'Unpaid', printCount: 0,
            total: 125, taxableValue: 125, cgst: 0, sgst: 0, roundOff: 0, amountPaid: 0, amountDue: 125,
            lines: [{ itemName: 'Tea', quantity: 1, unitPrice: 125, amount: 125 }],
            payments: [], store: { restaurantName: 'Anand Tea' },
          }),
        };
      }
      if (url === '/api/print-settings') return { ok: true, json: async () => ({ paperWidth: 80, printLanguage: 'en', upiReady: true, tokensReady: true }) };
      if (String(url).startsWith('/api/bills/7/upi-qr.svg')) {
        return {
          ok: true,
          headers: { get: () => 'image/svg+xml' },
          arrayBuffer: async () => new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>').buffer,
        };
      }
      if (url === '/api/bills/7/printed') return { ok: true, json: async () => ({}) };
      return { ok: false, status: 404, json: async () => ({}) };
    }));

    const res = await printDocument({ kind: 'bill', id: 7 });
    expect(res.ok).toBe(true);
    expect(res.route).toBe('android-app');
    expect(assign).toHaveBeenCalledTimes(1);

    const intentUrl = assign.mock.calls[0][0];
    expect(intentUrl.startsWith('intent://#Intent;scheme=print-intent;S.content=')).toBe(true);
    const docs = decodeIntentContent(intentUrl);
    expect(docs).toHaveLength(1);
    expect(docs[0]).toContain('INV/42');
    expect(docs[0]).toContain('125.00');
    expect(docs[0]).toContain('data:image/svg+xml;base64,');
    expect(calls.filter((c) => c.url === '/api/bills/7/printed' && c.method === 'POST')).toHaveLength(1);
  });

  it('shows missing-app toast after 1.5s only when document remains visible', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    setUA('Mozilla/5.0 (Linux; Android 13; Pixel 6) Chrome/120.0.0.0 Mobile Safari/537.36');
    setPrinter({ route: 'android-app', widthMm: 58 });
    const assign = vi.fn();
    const open = vi.fn();
    Object.defineProperty(window, 'location', { value: { ...realLocation, assign }, writable: true, configurable: true });
    vi.stubGlobal('open', open);
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/bills/7') {
        return {
          ok: true,
          json: async () => ({
            id: 7, invoiceNumber: 'INV/42', tokenNumber: 12, orderType: 'Takeaway',
            issuedAt: '2026-12-07T01:00:00Z', status: 'Unpaid', printCount: 0,
            total: 50, taxableValue: 50, cgst: 0, sgst: 0, roundOff: 0, amountPaid: 0, amountDue: 50,
            lines: [{ itemName: 'Tea', quantity: 1, unitPrice: 50, amount: 50 }],
            payments: [], store: { restaurantName: 'Anand Tea' },
          }),
        };
      }
      if (url === '/api/print-settings') return { ok: true, json: async () => ({ paperWidth: 58, printLanguage: 'en', upiReady: false }) };
      if (url === '/api/bills/7/printed') return { ok: true, json: async () => ({}) };
      return { ok: false, status: 404, json: async () => ({}) };
    }));

    let lastPrint = null;
    function Trigger() {
      const { showToast } = useToast();
      const t = useT();
      return (
        <button
          type="button"
          onClick={() => {
            lastPrint = printDocument({ kind: 'bill', id: 7, showToast, t });
          }}
        >
          Print
        </button>
      );
    }

    // Case 1: visibility stays visible -> shows missing-app toast with Use print window
    setVisibility('visible');
    const first = render(<I18nProvider><ToastProvider><Trigger /></ToastProvider></I18nProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    await vi.advanceTimersByTimeAsync(10);
    await lastPrint;
    expect(assign).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(screen.getByText('Printer app not found. Install Open ESC/POS Print Service, or use the print window.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use print window' }));
    expect(open).toHaveBeenCalledWith('/print/bill/7?auto=1', '_blank', 'noopener');
    first.unmount();

    // Case 2: app opened (visibility hidden) -> no missing-app toast
    setVisibility('hidden');
    render(<I18nProvider><ToastProvider><Trigger /></ToastProvider></I18nProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    await vi.advanceTimersByTimeAsync(10);
    await lastPrint;
    expect(assign).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(screen.queryByText('Printer app not found. Install Open ESC/POS Print Service, or use the print window.')).not.toBeInTheDocument();
  });
});
