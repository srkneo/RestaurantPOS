// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailBillingPage from './RetailBillingPage';

// RTL04 (Mahesh, 15 Dec 2026): the scan-first grocery counter.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ATTA = { id: 1, name: 'Atta 5 kg', localName: null, shortCode: 'ATTA5', unit: 'pack', mrp: 310, sellingPrice: 289, gstRate: 5, barcodes: ['8901030865275'] };
const SUGAR = { id: 3, name: 'Sugar loose', localName: 'ખાંડ', shortCode: 'SUG', unit: 'kg', mrp: 52, sellingPrice: 52, gstRate: 5, barcodes: [] };
const SUGAR_PACK = { id: 4, name: 'Sugar 1 kg pack', localName: null, shortCode: 'SUG1', unit: 'pack', mrp: 55, sellingPrice: 50, gstRate: 5, barcodes: [] };
const BY_CODE = { '8901030865275': ATTA, ATTA5: ATTA, SUG: SUGAR };
const STORE = { shopName: 'Shree Kirana', outletName: 'Main', address: 'Station Road', phone: null, gstin: '24ABCDE1234F1Z5', header: null, footer: null };
const DISCOUNTS = [{ id: 2, name: 'Senior citizen', percent: 5, maxAmount: null, isActive: true }];

function paidBill(body) {
  return {
    id: 50, number: 12, status: 'paid', holdName: null, mrpTotal: 620, gross: 578, discountName: null, discount: 0, roundOff: 0, total: 578, saving: 42,
    cash: body.cash, upi: body.upi, change: body.cash + body.upi - 578, paidAt: '2026-12-15T06:30:00Z',
    lines: [{ productId: 1, name: 'Atta 5 kg', localName: null, hsn: '1101', gstRate: 5, unit: 'pack', quantity: 2, mrp: 310, price: 289, total: 578, saving: 42 }],
    hsn: [{ hsn: '1101', gstRate: 5, taxable: 550.48, cgst: 13.76, sgst: 13.76 }],
  };
}

// routes: { 'GET /api/...': (url, body) => [status, body] }; the key has no query. Unknown routes give 404.
function mockApi(extra = {}) {
  const calls = [];
  const routes = {
    'GET /api/retail/discounts': () => [200, DISCOUNTS],
    'GET /api/retail/store': () => [200, STORE],
    'GET /api/retail/sales/held': () => [200, []],
    'GET /api/retail/products': (url) => {
      const q = decodeURIComponent(url.split('q=')[1] ?? '').toLowerCase();
      return [200, [ATTA, SUGAR, SUGAR_PACK].filter((p) => p.name.toLowerCase().includes(q))];
    },
    'POST /api/retail/sales': (url, body) => (body.hold ? [200, { id: 5, status: 'held', holdName: 'Bill 1' }] : [200, paidBill(body)]),
    ...extra,
  };
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const path = url.split('?')[0];
    const codeMatch = /^\/api\/retail\/products\/code\/(.+)$/.exec(path);
    const key = codeMatch ? 'GET /api/retail/products/code' : `${options?.method ?? 'GET'} ${path}`;
    const body = options?.body ? JSON.parse(options.body) : undefined;
    calls.push({ key, url, body });
    if (codeMatch && !routes[key]) {
      const product = BY_CODE[decodeURIComponent(codeMatch[1])];
      return product ? { ok: true, status: 200, json: async () => product } : { ok: false, status: 404, json: async () => ({ message: 'No product has this barcode or short code.' }) };
    }
    const route = routes[key];
    if (!route) return { ok: false, status: 404, json: async () => ({}) };
    const [status, answer] = route(url, body);
    return { ok: status < 300, status, json: async () => answer };
  }));
  return calls;
}

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailBillingPage /></ToastProvider></I18nProvider>);

async function scan(text) {
  const box = await screen.findByLabelText('Scan barcode or type code or name', {}, { timeout: 5000 });
  fireEvent.change(box, { target: { value: text } });
  fireEvent.submit(box.closest('form'));
}

describe('Grocery billing page', () => {
  it('adds a scanned product, adds to the same line on the next scan and shows MRP saving', async () => {
    mockApi();
    show();
    await scan('8901030865275');
    expect(await screen.findByTestId('retail-line-1')).toHaveTextContent('Atta 5 kg');
    await scan('ATTA5');
    await waitFor(() => expect(screen.getByLabelText('Quantity of Atta 5 kg')).toHaveValue(2));
    expect(screen.getByTestId('retail-total')).toHaveTextContent('₹578.00');
    expect(screen.getByTestId('retail-saving')).toHaveTextContent('Customer saves ₹42.00');
  });

  it('takes a loose quantity with a star and searches by name when the code is unknown', async () => {
    mockApi();
    show();
    await scan('0.5*SUG');
    expect(await screen.findByTestId('retail-line-3')).toHaveTextContent('ખાંડ');
    expect(screen.getByLabelText('Quantity of Sugar loose')).toHaveValue(0.5);
    await scan('sugar');
    const list = await screen.findByRole('listbox', { name: 'Which product?' });
    expect(screen.getByLabelText('Scan barcode or type code or name')).toHaveValue('sugar');
    fireEvent.click(within(list).getByRole('option', { name: /Sugar 1 kg pack/ }));
    expect(await screen.findByTestId('retail-line-4')).toBeInTheDocument();
  });

  it('says when nothing is found and refuses half a packet (negative)', async () => {
    mockApi();
    show();
    await scan('9999999999999');
    expect(await screen.findByRole('alert')).toHaveTextContent('Nothing found for 9999999999999.');
    await scan('1.5*ATTA5');
    expect(await screen.findByText('Atta 5 kg is sold in whole packs.')).toBeInTheDocument();
    expect(screen.queryByTestId('retail-line-1')).not.toBeInTheDocument();
  });

  it('takes cash and UPI, shows the change and the printed bill', async () => {
    const calls = mockApi();
    show();
    await scan('2*ATTA5');
    await screen.findByTestId('retail-line-1');
    fireEvent.click(screen.getByRole('button', { name: 'Take payment' }));
    fireEvent.change(await screen.findByLabelText('Cash'), { target: { value: '400' } });
    fireEvent.change(screen.getByLabelText('UPI'), { target: { value: '200' } });
    expect(screen.getByTestId('retail-pay-check')).toHaveTextContent('Give back ₹22.00');
    fireEvent.click(screen.getByRole('button', { name: 'Save bill' }));
    expect(await screen.findByTestId('retail-receipt')).toBeInTheDocument();
    expect(screen.getByText('Bill 12 paid: ₹578.00')).toBeInTheDocument();
    expect(screen.getByTestId('retail-saved')).toHaveTextContent('You saved ₹42.00');
    const post = calls.find((c) => c.key === 'POST /api/retail/sales');
    expect(post.body).toEqual({ lines: [{ productId: 1, quantity: 2 }], discountId: null, heldSaleId: null, cash: 400, upi: 200 });
    expect(screen.getByText('Scan the first item to start the bill.')).toBeInTheDocument();
  });

  it('refuses UPI above the bill and a short payment without saving (negative)', async () => {
    const calls = mockApi();
    show();
    await scan('ATTA5');
    await screen.findByTestId('retail-line-1');
    fireEvent.click(screen.getByRole('button', { name: 'Take payment' }));
    fireEvent.change(await screen.findByLabelText('UPI'), { target: { value: '500' } });
    expect(screen.getByTestId('retail-pay-check')).toHaveTextContent('UPI cannot be more than the bill.');
    fireEvent.change(screen.getByLabelText('UPI'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Cash'), { target: { value: '200' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save bill' }));
    expect(await screen.findByText('₹89.00 more is needed.', { selector: '[role=alert]' })).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /api/retail/sales')).toBe(false);
  });

  it('holds a bill, opens it again and pays it with the held bill id and the discount', async () => {
    const calls = mockApi({
      'GET /api/retail/sales/held': () => [200, [{ id: 5, holdName: 'Bill 1', lines: 1, total: 289, createdAt: '2026-12-15T06:00:00Z' }]],
      'GET /api/retail/sales/5': () => [200, { id: 5, status: 'held', lines: [{ productId: 1, name: 'Atta 5 kg', localName: null, unit: 'pack', quantity: 1, mrp: 310, price: 289 }] }],
    });
    show();
    await scan('ATTA5');
    await screen.findByTestId('retail-line-1');
    fireEvent.click(screen.getByRole('button', { name: 'Hold bill' }));
    expect(await screen.findByText('Bill held as Bill 1.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/retail/sales').body).toMatchObject({ hold: true, lines: [{ productId: 1, quantity: 1 }] });
    await waitFor(() => expect(screen.queryByTestId('retail-line-1')).not.toBeInTheDocument());

    fireEvent.click(await screen.findByRole('button', { name: 'Held bills (1)' }));
    const held = await screen.findByTestId('retail-held-5');
    fireEvent.click(within(held).getByRole('button', { name: 'Open' }));
    expect(await screen.findByTestId('retail-line-1')).toBeInTheDocument();
    expect(screen.getByText('Held bill opened')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Shop discount'), { target: { value: '2' } });
    expect(screen.getByTestId('retail-total')).toHaveTextContent('₹275.00');
    fireEvent.click(screen.getByRole('button', { name: 'Take payment' }));
    fireEvent.click(await screen.findByRole('button', { name: 'All UPI' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save bill' }));
    await screen.findByTestId('retail-receipt');
    const pay = calls.filter((c) => c.key === 'POST /api/retail/sales').pop();
    expect(pay.body).toEqual({ lines: [{ productId: 1, quantity: 1 }], discountId: 2, heldSaleId: 5, cash: 0, upi: 275 });
  });

  // GAP03b (Mahesh, 15 Dec 2026): gap fixes on the counter.
  it('refuses a scan that would take the line past 9999 and keeps the line as it was (negative)', async () => {
    mockApi();
    show();
    await scan('9999*ATTA5');
    await waitFor(() => expect(screen.getByLabelText('Quantity of Atta 5 kg')).toHaveValue(9999));
    await scan('ATTA5');
    expect(await screen.findByText('Check the quantity of Atta 5 kg.')).toBeInTheDocument();
    expect(screen.getByLabelText('Quantity of Atta 5 kg')).toHaveValue(9999);
  });

  it('shows the server reason when a held bill cannot be deleted, and a gone bill leaves the list (negative)', async () => {
    let held = [{ id: 5, holdName: 'Bill 1', lines: 1, total: 289, createdAt: '2026-12-15T06:00:00Z' }, { id: 6, holdName: 'Bill 2', lines: 1, total: 50, createdAt: '2026-12-15T06:05:00Z' }];
    mockApi({
      'GET /api/retail/sales/held': () => [200, held],
      'DELETE /api/retail/sales/5': () => [409, { message: 'A paid bill cannot be removed.' }],
      'DELETE /api/retail/sales/6': () => { held = held.filter((h) => h.id !== 6); return [404, null]; },
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Held bills (2)' }, { timeout: 5000 }));
    fireEvent.click(within(await screen.findByTestId('retail-held-5')).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('A paid bill cannot be removed.')).toBeInTheDocument();
    fireEvent.click(within(screen.getByTestId('retail-held-6')).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('This held bill is no longer there. The list is updated.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId('retail-held-6')).not.toBeInTheDocument());
    expect(screen.getByTestId('retail-held-5')).toBeInTheDocument();
  });

  it('says in the pay window when the khata customers do not load, and stays quiet when khata is not set up', async () => {
    mockApi({ 'GET /api/retail/khata/customers': () => [500, null] });
    show();
    await scan('ATTA5');
    await screen.findByTestId('retail-line-1');
    fireEvent.click(screen.getByRole('button', { name: 'Take payment' }));
    expect(await screen.findByTestId('retail-khata-failed')).toHaveTextContent('The khata customers could not be loaded. Take cash or UPI, or close and press Pay again.');
    cleanup();
    mockApi();
    show();
    await scan('ATTA5');
    await screen.findByTestId('retail-line-1');
    fireEvent.click(screen.getByRole('button', { name: 'Take payment' }));
    await screen.findByLabelText('Cash');
    expect(screen.queryByTestId('retail-khata-failed')).not.toBeInTheDocument();
  });

  it('shows the server message when grocery billing is not switched on (negative)', async () => {
    mockApi({ 'GET /api/retail/discounts': () => [403, { message: 'Grocery billing is not switched on for this shop.' }] });
    show();
    expect(await screen.findByRole('alert', {}, { timeout: 5000 })).toHaveTextContent('Grocery billing is not switched on for this shop.');
    expect(screen.queryByLabelText('Scan barcode or type code or name')).not.toBeInTheDocument();
  });
});
