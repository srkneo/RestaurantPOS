// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import { PrintBillPage } from './PrintPages';
import { documentUrl, printDocument } from './directPrint';
import POSMenu from '../components/POSMenu';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Read the stylesheet from disk, as the other print CSS tests do (a ?raw import is empty in this test setup).
const printCss = readFileSync(resolve(__dirname, 'print.css'), 'utf8');

vi.mock('@microsoft/signalr', () => import('../test/signalr-mock'));

// BUGFIX5: KOT and bill in the print window prints the KOT first, then the bill, in one print; 58 mm bill columns keep a gap.
const BILL = {
  id: 7, invoiceNumber: 'INV/26-27/000007', taxMode: 'None', taxNote: null, issuedAt: '2026-11-15T06:30:00Z', status: 'Unpaid',
  orderLabel: 'Takeaway', tokenNumber: 12, itemsTotal: 190, discount: 0, taxableValue: 190, cgst: 0, sgst: 0, roundOff: 0, total: 190,
  amountDue: 190, printCount: 0, store: { restaurantName: 'Anand Thali House' },
  lines: [{ itemName: 'Paneer Butter Masala', quantity: 1, unitPrice: 190, amount: 190 }], taxSummary: [], payments: [],
};
const ORDER = {
  id: 21, tokenNumber: 12, orderType: 'Takeaway', customerName: 'Ravi', createdAt: '2026-11-15T06:30:00Z',
  items: [{ id: 1, itemName: 'Paneer Butter Masala', quantity: 1, round: 1 }, { id: 2, itemName: 'Lassi', quantity: 2, round: 2 }],
};

function mockPrintApi({ orderStatus = 200 } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, method: options?.method ?? 'GET' });
    if (url === '/api/print-settings') return { ok: true, json: async () => ({ paperWidth: 58, printLanguage: 'en', upiReady: false }) };
    if (url === '/api/bills/7') return { ok: true, status: 200, json: async () => BILL };
    if (url === '/api/bills/7/printed') return { ok: true, json: async () => ({ printCount: 1 }) };
    if (url === '/api/orders/21') return { ok: orderStatus === 200, status: orderStatus, json: async () => ORDER };
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

const renderBillPage = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <I18nProvider initialLang="en">
      <Routes>
        <Route path="/print/bill/:id" element={<PrintBillPage />} />
      </Routes>
    </I18nProvider>
  </MemoryRouter>,
);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('BUGFIX5 print window address', () => {
  it('adds the KOT of the order to the bill address, with its round when above 1', () => {
    expect(documentUrl({ kind: 'bill', id: 7, kot: 21 })).toBe('/print/bill/7?auto=1&kot=21');
    expect(documentUrl({ kind: 'bill', id: 7, kot: 21, kotRound: 3 })).toBe('/print/bill/7?auto=1&kot=21&round=3');
    expect(documentUrl({ kind: 'bill', id: 7, kot: 21, kotRound: 1 })).toBe('/print/bill/7?auto=1&kot=21');
  });

  it('leaves a bill without a KOT as before, and ignores a KOT that is not a number (negative)', () => {
    expect(documentUrl({ kind: 'bill', id: 7 })).toBe('/print/bill/7?auto=1');
    expect(documentUrl({ kind: 'bill', id: 7, auto: false })).toBe('/print/bill/7');
    expect(documentUrl({ kind: 'bill', id: 7, kot: 'abc', kotRound: 2 })).toBe('/print/bill/7?auto=1');
    expect(documentUrl({ kind: 'bill', id: 7, kotRound: 2 })).toBe('/print/bill/7?auto=1');
  });

  it('opens one print window with the KOT and the bill when there is no direct printer', async () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);
    const result = await printDocument({ kind: 'bill', id: 7, kot: 21, kotRound: 2 });
    expect(result.route).toBe('browser');
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('/print/bill/7?auto=1&kot=21&round=2', '_blank', 'noopener');
  });
});

describe('BUGFIX5 bill print page with the KOT', () => {
  it('shows the KOT first, then the bill on its own page, and prints once', async () => {
    const calls = mockPrintApi();
    const print = vi.fn();
    vi.stubGlobal('print', print);
    renderBillPage('/print/bill/7?auto=1&kot=21');

    const kot = await screen.findByTestId('kot-ticket');
    const bill = screen.getByTestId('bill-receipt');
    expect(kot.compareDocumentPosition(bill) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId('bill-page')).toHaveClass('kot-break');
    expect(kot).toHaveTextContent('Lassi');
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(calls.filter((c) => c.url === '/api/bills/7/printed' && c.method === 'POST')).toHaveLength(1));
  });

  it('prints only the new round on the KOT of a running table', async () => {
    mockPrintApi();
    vi.stubGlobal('print', vi.fn());
    renderBillPage('/print/bill/7?auto=1&kot=21&round=2');

    const kot = await screen.findByTestId('kot-ticket');
    expect(kot).toHaveTextContent('Lassi');
    expect(kot).not.toHaveTextContent('Paneer Butter Masala');
  });

  it('still prints the bill when the KOT cannot be loaded (negative)', async () => {
    mockPrintApi({ orderStatus: 500 });
    const print = vi.fn();
    vi.stubGlobal('print', print);
    renderBillPage('/print/bill/7?auto=1&kot=21');

    expect(await screen.findByTestId('bill-receipt')).toBeInTheDocument();
    expect(screen.queryByTestId('kot-ticket')).not.toBeInTheDocument();
    expect(screen.getByTestId('bill-page')).not.toHaveClass('kot-break');
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  });

  it('never loads an order for a KOT value that is not a number (negative)', async () => {
    const calls = mockPrintApi();
    vi.stubGlobal('print', vi.fn());
    renderBillPage('/print/bill/7?auto=1&kot=21x');

    expect(await screen.findByTestId('bill-receipt')).toBeInTheDocument();
    expect(calls.some((c) => c.url.startsWith('/api/orders/'))).toBe(false);
    expect(screen.queryByTestId('kot-ticket')).not.toBeInTheDocument();
  });

  it('a bill without a KOT prints as before (negative)', async () => {
    const calls = mockPrintApi();
    vi.stubGlobal('print', vi.fn());
    renderBillPage('/print/bill/7?auto=1');

    expect(await screen.findByTestId('bill-receipt')).toBeInTheDocument();
    expect(screen.queryByTestId('kot-ticket')).not.toBeInTheDocument();
    expect(calls.some((c) => c.url.startsWith('/api/orders/'))).toBe(false);
  });
});

describe('BUGFIX5 KOT and bill on the POS with auto-print KOT', () => {
  const COUNTER = {
    timeZone: 'Asia/Kolkata', businessDayStartHour: 4, dineInEnabled: false, takeawayEnabled: true, defaultOrderType: 'Takeaway',
    takeawayNeedsName: false, maxItemQuantity: 99, firstToken: 1, kitchenScreenEnabled: true,
  };

  it('does not print the KOT twice when this device already prints it by itself (negative)', async () => {
    localStorage.setItem('pos.printer', JSON.stringify({ route: 'ble', widthMm: 58, autoPrintKot: true }));
    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
      const method = options?.method ?? 'GET';
      if (url === '/api/auth/me') return { ok: true, status: 200, json: async () => ({ email: 'cashier@test.local', roles: ['cashier'] }) };
      if (url === '/api/menuitems') return { ok: true, json: async () => [{ id: 3, name: 'Fries', price: 90, category: 'Sides', isVeg: true }] };
      if (url === '/api/tables') return { ok: true, json: async () => [] };
      if (url === '/api/store/settings') return { ok: true, json: async () => COUNTER };
      if (url === '/api/print-settings') return { ok: true, status: 200, json: async () => ({ upiReady: false }) };
      if (url === '/api/orders' && method === 'POST') return { ok: true, status: 200, json: async () => ({ orderId: 21, tokenNumber: 4 }) };
      if (url === '/api/orders/21/bill' && method === 'POST') return { ok: true, status: 200, json: async () => ({ id: 77, amountDue: 90 }) };
      return { ok: false, status: 404, json: async () => ({}) };
    }));
    const open = vi.fn();
    vi.stubGlobal('open', open);
    render(
      <MemoryRouter initialEntries={['/pos']}>
        <I18nProvider><AuthProvider><ToastProvider><POSMenu /></ToastProvider></AuthProvider></I18nProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(localStorage.getItem('pos-last-user')).toContain('cashier'), { timeout: 5000 });
    fireEvent.click(await screen.findByRole('button', { name: 'Add Fries' }, { timeout: 5000 }));
    fireEvent.click(screen.getByRole('button', { name: 'KOT & print bill' }));

    await waitFor(() => expect(open.mock.calls.some(([u]) => String(u).startsWith('/print/bill/77'))).toBe(true));
    const billUrls = open.mock.calls.map(([u]) => String(u)).filter((u) => u.startsWith('/print/bill/'));
    expect(billUrls).toEqual(['/print/bill/77?auto=1']);
  });
});

describe('BUGFIX5 58 mm bill columns', () => {
  it('keeps a gap before every number column and room at the paper edges', () => {
    expect(printCss).toMatch(/\.receipt th\.num, \.receipt td\.num \{ padding-left: 1\.5mm; \}/);
    expect(printCss).toMatch(/\.receipt-58 th\.num, \.receipt-58 td\.num \{ padding-left: 1mm; \}/);
    expect(printCss).toMatch(/box-sizing: border-box;/);
    const printBlock = printCss.slice(printCss.indexOf('@media print'));
    expect(printBlock).toContain('.receipt-58 { padding: 0 2mm; }');
  });

  it('wraps long receipt-row values inside 58 mm paper and never uses white-space nowrap on :last-child (negative)', () => {
    expect(printCss).toMatch(/\.receipt-row \{[^}]*flex-wrap: wrap;/);
    expect(printCss).toMatch(/\.receipt-row > :last-child \{[^}]*overflow-wrap: anywhere;/);
    expect(printCss).not.toMatch(/\.receipt-row > :last-child \{[^}]*white-space: nowrap;/);
  });

  it('never prints a receipt right up to the paper edge (negative)', () => {
    const printBlock = printCss.slice(printCss.indexOf('@media print'));
    expect(printBlock).not.toMatch(/\.receipt \{ padding: 0; \}/);
    expect(printCss).not.toMatch(/\.receipt-58 \{ padding: 2mm 0;/);
  });
});
