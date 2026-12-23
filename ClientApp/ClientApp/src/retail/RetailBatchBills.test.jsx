// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailPurchasesPage, { today } from './RetailPurchasesPage';
import RetailPurchaseOrdersPage from './RetailPurchaseOrdersPage';
import { addYears } from './retailBatches';

// P7-04b (Mahesh, 15 Dec 2026): batch number and expiry date on supplier bill lines and on goods received.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ATTA = { id: 7, name: 'Atta 5kg', unit: 'pack', mrp: 310, costPrice: 250 };
const NEXT_YEAR = addYears(today(), 1);
const ROW = { id: 3, number: 3, supplier: 'Shree Traders', status: 'sent', expectedOn: '2026-12-18', lineCount: 1, total: 6000, createdAt: '2026-12-15T05:00:00Z', sentAt: '2026-12-15T05:10:00Z' };
const ORDER = {
  id: 3, number: 3, supplier: 'Shree Traders', supplierPhone: '9876543210', expectedOn: '2026-12-18', note: null, status: 'sent',
  total: 6000, createdAt: '2026-12-15T05:00:00Z', createdBy: 'owner', sentAt: '2026-12-15T05:10:00Z', closedAt: null,
  lines: [{ productId: 7, name: 'Atta 5kg', unit: 'pack', quantity: 24, costPrice: 250, received: 0, left: 24, mrp: 310 }],
  deliveries: [], text: 'Purchase order PO-3',
};

function mockApi(routes) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url.split('?')[0]}`;
    const body = options?.body ? JSON.parse(options.body) : undefined;
    calls.push({ key, url, body });
    const route = routes[key];
    if (!route) return { ok: false, status: 404, json: async () => ({}) };
    const [status, answer] = route(url, body);
    return { ok: status < 300, status, json: async () => answer };
  }));
  return calls;
}

const wrap = (page) => render(<I18nProvider initialLang="en"><ToastProvider>{page}</ToastProvider></I18nProvider>);

describe('batches on supplier bills', () => {
  it('sends the batch and expiry typed on a bill line', async () => {
    const calls = mockApi({
      'GET /api/retail/purchases': () => [200, []],
      'GET /api/retail/products/code/8901': () => [200, ATTA],
      'POST /api/retail/purchases': (url, body) => [201, { id: 41, supplier: body.supplier, billNo: body.billNo, total: 500 }],
    });
    wrap(<RetailPurchasesPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Enter supplier bill' }, { timeout: 5000 }));
    fireEvent.change(screen.getByLabelText('Supplier'), { target: { value: 'Shree Traders' } });
    fireEvent.change(screen.getByLabelText('Bill number'), { target: { value: 'ST-101' } });
    fireEvent.change(screen.getByLabelText('Scan or type a product'), { target: { value: '8901' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.change(await screen.findByLabelText('Quantity of Atta 5kg'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Batch number of Atta 5kg'), { target: { value: ' AT-77 ' } });
    fireEvent.change(screen.getByLabelText('Expiry date of Atta 5kg'), { target: { value: NEXT_YEAR } });
    fireEvent.click(screen.getByRole('button', { name: 'Save bill' }));
    expect(await screen.findByText('Bill ST-101 from Shree Traders saved: ₹500.00.')).toBeInTheDocument();
    const post = calls.find((c) => c.key === 'POST /api/retail/purchases').body;
    expect(post.lines).toEqual([{ productId: 7, quantity: 2, costPrice: 250, mrp: 310, batchNo: 'AT-77', expiryDate: NEXT_YEAR }]);
  });

  it('refuses a batch without expiry or an expiry before the bill date (negative)', async () => {
    const calls = mockApi({
      'GET /api/retail/purchases': () => [200, []],
      'GET /api/retail/products/code/8901': () => [200, ATTA],
    });
    wrap(<RetailPurchasesPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Enter supplier bill' }, { timeout: 5000 }));
    fireEvent.change(screen.getByLabelText('Supplier'), { target: { value: 'Shree Traders' } });
    fireEvent.change(screen.getByLabelText('Bill number'), { target: { value: 'ST-102' } });
    fireEvent.change(screen.getByLabelText('Scan or type a product'), { target: { value: '8901' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.change(await screen.findByLabelText('Batch number of Atta 5kg'), { target: { value: 'AT-78' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save bill' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Line 1: Type the expiry date of this batch.'));
    fireEvent.change(screen.getByLabelText('Expiry date of Atta 5kg'), { target: { value: '2001-01-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save bill' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Line 1: The expiry date is before the bill date. Check the pack.'));
    expect(calls.some((c) => c.key === 'POST /api/retail/purchases')).toBe(false);
  });

  it('shows the batch on an opened bill', async () => {
    mockApi({
      'GET /api/retail/purchases': () => [200, [{ id: 41, supplier: 'Shree Traders', billNo: 'ST-101', billDate: '2026-12-14T00:00:00Z', lineCount: 1, total: 500, createdAt: '2026-12-14T08:00:00Z', createdBy: 'owner' }]],
      'GET /api/retail/purchases/41': () => [200, { id: 41, supplier: 'Shree Traders', billNo: 'ST-101', billDate: '2026-12-14T00:00:00Z', note: null, total: 500, lines: [
        { productId: 7, name: 'Atta 5kg', unit: 'pack', quantity: 2, costPrice: 250, mrp: 310, lineTotal: 500, batchNo: 'AT-77', expiryDate: '2027-06-30' },
      ] }],
    });
    wrap(<RetailPurchasesPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open bill ST-101 from Shree Traders' }, { timeout: 5000 }));
    expect(await screen.findByTestId('retail-purchase-detail-7')).toHaveTextContent('Batch AT-77, expiry');
  });

  it('sends the batch with goods received against an order', async () => {
    const calls = mockApi({
      'GET /api/retail/purchase-orders': () => [200, [ROW]],
      'GET /api/retail/purchase-orders/3': () => [200, ORDER],
      'POST /api/retail/purchase-orders/3/receive': () => [201, { id: 41, supplier: 'Shree Traders', billNo: 'ST-501', total: 6000 }],
    });
    wrap(<RetailPurchaseOrdersPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open PO-3 from Shree Traders' }, { timeout: 5000 }));
    fireEvent.click(await screen.findByRole('button', { name: 'Goods received' }));
    fireEvent.change(await screen.findByLabelText('Bill number'), { target: { value: 'ST-501' } });
    fireEvent.change(screen.getByLabelText('Expiry date of Atta 5kg'), { target: { value: NEXT_YEAR } });
    fireEvent.click(screen.getByRole('button', { name: 'Save supplier bill' }));
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/retail/purchase-orders/3/receive')).toBe(true));
    const post = calls.find((c) => c.key === 'POST /api/retail/purchase-orders/3/receive').body;
    expect(post.lines).toEqual([{ productId: 7, quantity: 24, costPrice: 250, mrp: 310, batchNo: null, expiryDate: NEXT_YEAR }]);
  });
});
