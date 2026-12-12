// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import ReportsPage from './ReportsPage';

// GST1b2: the GST section of the Reports page loads GET /api/reports/gst for the days the sales report shows and
// offers the GSTR-1 downloads (JSON needs the outlet GSTIN, CSV always) of a month picked as YYYY-MM.

const SALES = {
  from: '2026-12-01', to: '2026-12-12', billCount: 3, itemsTotal: 1000, discount: 0, taxableValue: 1000, cgst: 25, sgst: 25, total: 1050,
  creditTotal: 105, netSales: 945,
  days: [], items: [], categories: [{ category: 'Mains', quantity: 3, amount: 1000 }], payments: [], hours: [], staff: [], taxSummary: [],
  expenses: [], expenseTotal: 0,
};

const GST = {
  from: '2026-12-01', to: '2026-12-12', gstin: '24AAACC1206D1ZM', gstBillCount: 3, taxableValue: 1000, cgst: 25, sgst: 25, total: 1050,
  byRate: [{ taxRate: 5, taxableValue: 1000, cgst: 25, sgst: 25 }],
  b2cByRate: [{ taxRate: 5, taxableValue: 600, cgst: 15, sgst: 15 }],
  b2b: [{ invoiceNumber: '2627/000002', date: '2026-12-05', buyerGstin: '27AAACC1206D1ZK', buyerName: 'Acme Foods', taxableValue: 400, cgst: 10, sgst: 10, total: 420, rates: [5] }],
  creditNotes: [{ number: 'CN2627/0001', date: '2026-12-06', billNumber: '2627/000001', buyerGstin: null, reason: 'Refund', taxableValue: 100, cgst: 2.5, sgst: 2.5, total: 105 }],
  creditTaxableValue: 100, creditCgst: 2.5, creditSgst: 2.5, netTaxableValue: 900, netCgst: 22.5, netSgst: 22.5,
  outsideGstBillCount: 1, outsideGstTotal: 300, compositionBillCount: 0, compositionTotal: 0,
  documents: [
    { kind: 'Invoices', first: '2627/000001', last: '2627/000004', issued: 4, cancelled: 1 },
    { kind: 'Credit notes', first: 'CN2627/0001', last: 'CN2627/0001', issued: 1, cancelled: 0 },
  ],
};

function stub(gst = GST, gstStatus = 200) {
  const urls = [];
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    urls.push(url);
    if (url.startsWith('/api/reports/gst?')) return { ok: gstStatus === 200, status: gstStatus, json: async () => gst };
    return { ok: true, status: 200, json: async () => SALES };
  }));
  return urls;
}

const renderPage = () => render(<I18nProvider><ReportsPage /></I18nProvider>);
const gstRegion = () => screen.findByRole('region', { name: 'GST report' }, { timeout: 5000 });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('GST1b2 GST report on the Reports page', () => {
  it('GST1b2 shows GST, net GST, B2B bills, B2C by rate, credit notes and the bill series for the days of the sales report', async () => {
    const urls = stub();
    renderPage();
    const region = await gstRegion();
    expect(await within(region).findByText('GSTIN 24AAACC1206D1ZM', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(urls).toContain('/api/reports/gst?from=2026-12-01&to=2026-12-12');
    expect(within(region).getByText('₹1000.00')).toBeInTheDocument();
    expect(within(region).getByText('₹5.00')).toBeInTheDocument();
    expect(within(region).getByText('₹45.00')).toBeInTheDocument();
    expect(within(region).getByText('₹300.00 (1)')).toBeInTheDocument();
    expect(within(region).queryByText('Bills of supply (composition)')).not.toBeInTheDocument();

    const b2b = screen.getByRole('region', { name: 'B2B bills (customer GSTIN)' });
    expect(within(b2b).getByText('27AAACC1206D1ZK')).toBeInTheDocument();
    expect(within(b2b).getByText('Acme Foods')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'B2C (no customer GSTIN) by rate' })).getByText('₹600.00')).toBeInTheDocument();
    const credit = screen.getByRole('region', { name: 'Credit notes' });
    expect(within(credit).getByText('CN2627/0001')).toBeInTheDocument();
    expect(within(credit).getByText('Refund')).toBeInTheDocument();
    const series = screen.getByRole('region', { name: 'Bill and credit note numbers' });
    expect(within(series).getByText('2627/000004')).toBeInTheDocument();
    expect(within(series).getByText('Bills')).toBeInTheDocument();
  });

  it('GST1b2 GSTR-1 downloads follow the month picker, starting at the month of the shown days', async () => {
    stub();
    renderPage();
    const region = await gstRegion();
    await within(region).findByText('GSTIN 24AAACC1206D1ZM', {}, { timeout: 5000 });
    expect(within(region).getByRole('link', { name: 'Download GSTR-1 (JSON)' })).toHaveAttribute('href', '/api/reports/gstr1.json?month=2026-12');
    expect(within(region).getByRole('link', { name: 'Download GSTR-1 (Excel CSV)' })).toHaveAttribute('href', '/api/reports/gstr1.csv?month=2026-12');
    fireEvent.change(within(region).getByLabelText('GSTR-1 month'), { target: { value: '2026-11' } });
    expect(within(region).getByRole('link', { name: 'Download GSTR-1 (Excel CSV)' })).toHaveAttribute('href', '/api/reports/gstr1.csv?month=2026-11');
    expect(within(region).getByRole('link', { name: 'Download GSTR-1 (JSON)' })).toHaveAttribute('href', '/api/reports/gstr1.json?month=2026-11');
    expect(within(region).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('GST1b2 a cleared month shows a message and turns both downloads off (negative)', async () => {
    stub();
    renderPage();
    const region = await gstRegion();
    await within(region).findByText('GSTIN 24AAACC1206D1ZM', {}, { timeout: 5000 });
    fireEvent.change(within(region).getByLabelText('GSTR-1 month'), { target: { value: '' } });
    expect(within(region).getByRole('alert')).toHaveTextContent('Pick a month to download GSTR-1.');
    expect(within(region).queryByRole('link', { name: 'Download GSTR-1 (Excel CSV)' })).not.toBeInTheDocument();
    expect(within(region).getByRole('button', { name: 'Download GSTR-1 (Excel CSV)' })).toBeDisabled();
    expect(within(region).getByRole('button', { name: 'Download GSTR-1 (JSON)' })).toBeDisabled();
  });

  it('GST1b2 without an outlet GSTIN the JSON download is off and the Store message shows (negative)', async () => {
    stub({ ...GST, gstin: null, b2b: [] });
    renderPage();
    const region = await gstRegion();
    expect(await within(region).findByText('Add your GSTIN in Store first: GSTR-1 is filed for a GSTIN.', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(within(region).getByRole('button', { name: 'Download GSTR-1 (JSON)' })).toBeDisabled();
    expect(within(region).getByRole('link', { name: 'Download GSTR-1 (Excel CSV)' })).toHaveAttribute('href', '/api/reports/gstr1.csv?month=2026-12');
    expect(within(screen.getByRole('region', { name: 'B2B bills (customer GSTIN)' })).getByText('No bills with a customer GSTIN in these days.')).toBeInTheDocument();
  });

  it('GST1b2 a refused GST report shows the server message and keeps the sales report (negative)', async () => {
    stub({ message: 'Choose at most 92 days.' }, 400);
    renderPage();
    const region = await gstRegion();
    expect(await within(region).findByText('Choose at most 92 days.', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Sales by category' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'B2B bills (customer GSTIN)' })).not.toBeInTheDocument();
  });
});
