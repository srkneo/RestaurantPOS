// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import RetailReportsPage from './RetailReportsPage';

// RTL09b (Mahesh, 15 Dec 2026): the grocery reports screen for the owner and manager.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const REPORT = {
  from: '2026-12-15', to: '2026-12-15', bills: 3, sales: 594, discount: 0, saving: 2, cash: 200, upi: 236, khata: 158,
  returnCount: 1, returns: 40, returnCash: 40, returnUpi: 0, returnKhata: 0, khataPaidCash: 100, khataPaidUpi: 0,
  netSales: 554, cashIn: 260, upiIn: 236,
  byRate: [{ hsn: null, rate: 5, taxable: 190.48, cgst: 4.76, sgst: 4.76, tax: 9.52, total: 200 }, { hsn: null, rate: 18, taxable: 300, cgst: 27, sgst: 27, tax: 54, total: 354 }],
  byHsn: [{ hsn: '1905', rate: 18, taxable: 300, cgst: 27, sgst: 27, tax: 54, total: 354 }, { hsn: null, rate: 5, taxable: 190.48, cgst: 4.76, sgst: 4.76, tax: 9.52, total: 200 }],
  days: [{ date: '2026-12-15', bills: 3, sales: 594, returns: 40 }],
  topProducts: [{ productId: 2, name: 'Good Day Biscuit', unit: 'pack', quantity: 3, amount: 354 }, { productId: 4, name: 'Toor Dal', unit: 'kg', quantity: 1.5, amount: 210 }],
};
const STOCK = { products: 2, noCost: 1, costValue: 300, sellingValue: 872, mrpValue: 930 };

function mockApi({ report = REPORT, refuse = null } = {}) {
  const urls = [];
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    urls.push(url);
    if (url === '/api/retail/reports/stock-value') return { ok: true, status: 200, json: async () => STOCK };
    if (refuse) return { ok: false, status: 400, json: async () => ({ message: refuse }) };
    const q = new URLSearchParams(url.split('?')[1] ?? '');
    return { ok: true, status: 200, json: async () => (q.get('from') ? { ...report, from: q.get('from'), to: q.get('to'), days: [] } : report) };
  }));
  return urls;
}

const show = () => render(<I18nProvider initialLang="en"><RetailReportsPage /></I18nProvider>);

describe('Grocery reports page', () => {
  it('shows today\'s sales, money in, GST, best sellers and stock value', async () => {
    mockApi();
    show();
    expect(await screen.findByTestId('retail-report-net')).toHaveTextContent('₹554.00');
    expect(screen.getByTestId('retail-report-bills')).toHaveTextContent('3');
    expect(screen.getByTestId('retail-report-cash-in')).toHaveTextContent('₹260.00');
    expect(screen.getByTestId('retail-report-upi-in')).toHaveTextContent('₹236.00');
    expect(screen.getByTestId('retail-report-khata')).toHaveTextContent('₹158.00');
    expect(screen.getByTestId('retail-report-refund-cash')).toHaveTextContent('₹40.00');
    // Rows that are 0 are left out, the main two never are.
    expect(screen.queryByTestId('retail-report-refund-upi')).not.toBeInTheDocument();
    expect(screen.getByText('1905')).toBeInTheDocument();
    expect(screen.getByText('No HSN')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download GST (CSV)' })).toHaveAttribute('href', '/api/retail/reports/gst.csv?from=2026-12-15&to=2026-12-15');
    expect(screen.getByText('1.500')).toBeInTheDocument();
    expect(screen.getByLabelText('From')).toHaveValue('2026-12-15');
    expect(await screen.findByTestId('retail-report-stock-cost')).toHaveTextContent('₹300.00');
    expect(screen.getByTestId('retail-report-no-cost')).toHaveTextContent('Products with stock but no cost price: 1. The cost value leaves them out.');
  });

  it('asks the server for the picked days and checks them first', async () => {
    const urls = mockApi();
    show();
    await screen.findByTestId('retail-report-net');
    fireEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));
    await waitFor(() => expect(urls).toContain('/api/retail/reports/sales?from=2026-12-09&to=2026-12-15'));

    // An end before the start is refused on the screen (negative).
    // P6-02b: the counter report below reads its own lists, so only the sales reads are counted here.
    const salesReads = () => urls.filter((url) => url.startsWith('/api/retail/reports/sales')).length;
    const before = salesReads();
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The end date is before the start date.');
    expect(salesReads()).toBe(before);
  });

  it('says so when nothing was sold and shows the server\'s refusal', async () => {
    mockApi({ report: { ...REPORT, bills: 0, returnCount: 0, byRate: [], byHsn: [], topProducts: [] } });
    show();
    expect(await screen.findByTestId('retail-report-none')).toHaveTextContent('No bills or returns on these days.');
    expect(screen.getByText('No GST on these days.')).toBeInTheDocument();
    expect(screen.queryByText('Best sellers')).not.toBeInTheDocument();
    cleanup();

    mockApi({ refuse: 'Pick at most 92 days.' });
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent('Pick at most 92 days.');
  });
});
