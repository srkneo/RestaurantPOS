// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailReturnsPage from './RetailReturnsPage';

// P7-05b (Mahesh, 15 Dec 2026): each grocery return is a credit note to open and print, and a CSV for the accountant.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ROW = { id: 6, saleNumber: 12, amount: 103.5, refund: 'cash', reason: 'Damaged pack', lineCount: 2, createdAt: '2026-12-15T06:00:00Z', createdBy: 'owner', creditNoteNo: 'CN/26-27/1' };
const OLD = { ...ROW, id: 3, saleNumber: 9, creditNoteNo: null };
const NOTE = {
  id: 6, creditNoteNo: 'CN/26-27/1', createdAt: '2026-12-15T06:00:00Z', billNo: 'INV/26-27/12', saleNumber: 12, billDate: '2026-12-14T05:30:00Z',
  customer: 'Ramesh Patel', customerPhone: '9876500001', refund: 'cash', reason: 'Damaged pack', createdBy: 'owner',
  lines: [
    { position: 1, name: 'Lifebuoy Soap', hsn: '3401', gstRate: 5, unit: 'pack', quantity: 1, taxable: 34.29, cgst: 0.86, sgst: 0.85, amount: 36 },
    { position: 2, name: 'Kolam Rice loose', hsn: '1006', gstRate: 5, unit: 'kg', quantity: 1.25, taxable: 64.29, cgst: 1.61, sgst: 1.6, amount: 67.5 },
  ],
  taxes: [{ gstRate: 5, taxable: 98.58, cgst: 2.47, sgst: 2.45 }], taxable: 98.58, cgst: 2.47, sgst: 2.45, total: 103.5,
};
const STORE = { shopName: 'Shree Kirana', outletName: 'Shree Kirana', address: 'Station Road, Anand', phone: '9876543210', gstin: '24ABCDE1234F1Z5', footer: 'Thank you' };

function mockApi(routes) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url.split('?')[0]}`;
    calls.push({ key, url });
    const route = routes[key];
    if (!route) return { ok: false, status: 404, json: async () => ({}) };
    const [status, answer] = route(url);
    return { ok: status < 300, status, json: async () => answer };
  }));
  return calls;
}

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailReturnsPage /></ToastProvider></I18nProvider>);

describe('Grocery credit notes', () => {
  it('lists each return with its credit note, and an older return with none', async () => {
    mockApi({ 'GET /api/retail/returns': () => [200, [ROW, OLD]] });
    show();
    const row = await screen.findByTestId('retail-return-6', {}, { timeout: 5000 });
    expect(row).toHaveTextContent('CN/26-27/1');
    expect(screen.getByTestId('retail-return-3')).toHaveTextContent('None (older return)');
    expect(screen.queryByRole('button', { name: 'Open credit note null' })).not.toBeInTheDocument();
  });

  it('opens the credit note with the shop, the bill, the GST by rate, and prints it', async () => {
    const calls = mockApi({
      'GET /api/retail/returns': () => [200, [ROW]],
      'GET /api/retail/returns/6/credit-note': () => [200, NOTE],
      'GET /api/retail/store': () => [200, STORE],
    });
    const print = vi.fn();
    vi.stubGlobal('print', print);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Open credit note CN/26-27/1' }, { timeout: 5000 }));
    const note = await screen.findByTestId('retail-credit-note');
    expect(note).toHaveClass('retail-receipt');
    expect(screen.getByTestId('retail-credit-note-number')).toHaveTextContent('Credit note no. CN/26-27/1');
    expect(note).toHaveTextContent('Against bill INV/26-27/12');
    expect(note).toHaveTextContent('Customer: Ramesh Patel');
    expect(await screen.findByText('Shree Kirana')).toBeInTheDocument();
    expect(note).toHaveTextContent('GSTIN 24ABCDE1234F1Z5');
    expect(note).toHaveTextContent('1.250');
    expect(screen.getByTestId('retail-credit-note-total')).toHaveTextContent('₹103.50');
    expect(screen.getByRole('table', { name: 'GST taken back by rate' })).toHaveTextContent('98.58');
    expect(note).toHaveTextContent('Reason: Damaged pack');
    expect(calls.some((c) => c.key === 'GET /api/retail/returns/6/credit-note')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Print credit note' }));
    expect(print).toHaveBeenCalledTimes(1);
    expect(document.body).not.toHaveClass('retail-printing');
    fireEvent.click(screen.getByRole('button', { name: 'Back to returns' }));
    expect(await screen.findByTestId('retail-return-6')).toBeInTheDocument();
  });

  it('still opens the credit note when the shop details fail, and says so when the note fails (negative)', async () => {
    mockApi({
      'GET /api/retail/returns': () => [200, [ROW, { ...ROW, id: 7, creditNoteNo: 'CN/26-27/2' }]],
      'GET /api/retail/returns/6/credit-note': () => [200, NOTE],
      'GET /api/retail/returns/7/credit-note': () => [404, { message: 'No return has this number at this shop.' }],
      'GET /api/retail/store': () => [500, {}],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Open credit note CN/26-27/2' }, { timeout: 5000 }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No return has this number at this shop.');
    expect(screen.queryByTestId('retail-credit-note')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open credit note CN/26-27/1' }));
    expect(await screen.findByTestId('retail-credit-note')).toHaveTextContent('Credit note no. CN/26-27/1');
    expect(screen.queryByText('Shree Kirana')).not.toBeInTheDocument();
  });

  it('downloads the credit notes CSV for the dates picked, and refuses wrong dates (negative)', async () => {
    mockApi({ 'GET /api/retail/returns': () => [200, [ROW]] });
    show();
    const from = await screen.findByLabelText('Credit notes from', {}, { timeout: 5000 });
    fireEvent.change(from, { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('Up to'), { target: { value: '2026-12-15' } });
    expect(screen.getByRole('link', { name: 'Download credit notes (CSV)' }))
      .toHaveAttribute('href', '/api/retail/returns/credit-notes/csv?from=2026-12-01&to=2026-12-15');
    fireEvent.change(from, { target: { value: '2026-12-20' } });
    expect(screen.getByText('The end date is before the start date.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Download credit notes (CSV)' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download credit notes (CSV)' })).toBeDisabled();
    fireEvent.change(from, { target: { value: '2026-01-01' } });
    expect(screen.getByText('Pick at most 92 days.')).toBeInTheDocument();
  });
});
