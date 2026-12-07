// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider, useT } from '../i18n/I18nContext';
import { ToastProvider, useToast } from '../ui/ToastContext';
import { printDocument, registerRoute, unregisterRoute, availableRoutes } from './directPrint';
import { getPrinter, setPrinter } from './printerSetting';

vi.mock('html-to-image', () => ({
  toCanvas: vi.fn(async () => ({
    width: 16,
    height: 2,
    getContext: () => ({
      getImageData: () => ({ data: new Uint8ClampedArray(16 * 2 * 4).fill(0) }),
    }),
  })),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  unregisterRoute('fake-test');
  unregisterRoute('hidden-test');
});

describe('PRN0 directPrint and printerSetting', () => {
  it('opens the same print URLs on the default browser route', async () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);

    await printDocument({ kind: 'bill', id: 7 });
    await printDocument({ kind: 'kot', id: 3 });
    await printDocument({ kind: 'kot', id: 3, round: 2 });
    await printDocument({ kind: 'credit-note', id: 5 });
    await printDocument({ kind: 'day', date: '2026-11-15' });

    expect(open).toHaveBeenNthCalledWith(1, '/print/bill/7?auto=1', '_blank', 'noopener');
    expect(open).toHaveBeenNthCalledWith(2, '/print/kot/3?auto=1', '_blank', 'noopener');
    expect(open).toHaveBeenNthCalledWith(3, '/print/kot/3?auto=1&round=2', '_blank', 'noopener');
    expect(open).toHaveBeenNthCalledWith(4, '/print/credit-note/5?auto=1', '_blank', 'noopener');
    expect(open).toHaveBeenNthCalledWith(5, '/print/day?date=2026-11-15&auto=1', '_blank', 'noopener');
  });

  it('sends ESC/POS bytes to a registered route and marks bill printed once', async () => {
    const sent = [];
    const calls = [];
    registerRoute('fake-test', {
      available: () => true,
      label: 'Fake Printer',
      send: async (bytes, ctx) => sent.push({ bytes, ctx }),
    });
    setPrinter({ route: 'fake-test', widthMm: 58 });

    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
      calls.push({ url, method: options?.method ?? 'GET' });
      if (url === '/api/bills/7') {
        return {
          ok: true,
          json: async () => ({
            id: 7, invoiceNumber: 'INV/1', tokenNumber: 1, orderType: 'Takeaway',
            issuedAt: '2026-12-07T01:00:00Z', status: 'Unpaid', printCount: 0,
            total: 100, taxableValue: 100, cgst: 0, sgst: 0, roundOff: 0, amountPaid: 0, amountDue: 100,
            lines: [{ itemName: 'Tea', quantity: 1, unitPrice: 100, amount: 100 }],
            payments: [], store: { restaurantName: 'Anand Tea' },
          }),
        };
      }
      if (url === '/api/print-settings') return { ok: true, json: async () => ({ paperWidth: 80, printLanguage: 'en', upiReady: false }) };
      if (url === '/api/bills/7/printed') return { ok: true, json: async () => ({}) };
      return { ok: false, status: 404, json: async () => ({}) };
    }));

    const res = await printDocument({ kind: 'bill', id: 7 });
    expect(res.ok).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0].bytes).toBeInstanceOf(Uint8Array);
    expect(sent[0].bytes.length).toBeGreaterThan(8);
    expect(calls.filter((c) => c.url === '/api/bills/7/printed' && c.method === 'POST')).toHaveLength(1);
  });

  it('shows failure toast with Use print window fallback button when a direct route throws', async () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);
    registerRoute('fake-test', {
      available: () => true,
      label: 'Failing Printer',
      send: async () => { throw new Error('printer offline'); },
    });
    setPrinter({ route: 'fake-test', widthMm: null });

    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === '/api/bills/7') {
        return {
          ok: true,
          json: async () => ({
            id: 7, invoiceNumber: 'INV/1', tokenNumber: 1, orderType: 'Takeaway',
            issuedAt: '2026-12-07T01:00:00Z', status: 'Unpaid', printCount: 0,
            total: 100, taxableValue: 100, cgst: 0, sgst: 0, roundOff: 0, amountPaid: 0, amountDue: 100,
            lines: [], payments: [], store: { restaurantName: 'Anand Tea' },
          }),
        };
      }
      if (url === '/api/print-settings') return { ok: true, json: async () => ({ paperWidth: 80, printLanguage: 'en' }) };
      return { ok: false, status: 404, json: async () => ({}) };
    }));

    function Trigger() {
      const { showToast } = useToast();
      const t = useT();
      return React.createElement('button', { type: 'button', onClick: () => printDocument({ kind: 'bill', id: 7, showToast, t }) }, 'Go');
    }

    render(
      React.createElement(
        I18nProvider,
        null,
        React.createElement(ToastProvider, null, React.createElement(Trigger)),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));

    const fallbackBtn = await screen.findByRole('button', { name: 'Use print window' });
    expect(screen.getByText('Could not print. Check the printer is on and paired.')).toBeInTheDocument();
    fireEvent.click(fallbackBtn);
    await waitFor(() => expect(open).toHaveBeenCalledWith('/print/bill/7?auto=1', '_blank', 'noopener'));
  });

  it('hides unavailable routes and handles blocked localStorage safely', () => {
    registerRoute('fake-test', { available: () => true, label: 'Shown Route', send: async () => {} });
    registerRoute('hidden-test', { available: () => false, label: 'Hidden Route', send: async () => {} });
    const names = availableRoutes().map((r) => r.name);
    expect(names).toContain('browser');
    expect(names).toContain('fake-test');
    expect(names).not.toContain('hidden-test');

    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(getPrinter()).toEqual({ route: 'browser', widthMm: null });
  });
});
