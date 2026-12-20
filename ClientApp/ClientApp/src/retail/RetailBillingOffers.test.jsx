// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailBillingPage from './RetailBillingPage';

// RTL11c (Mahesh, 15 Dec 2026): the counter shows the offer on a line and takes it off the live total; the printed
// bill shows the offer under its line.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SOAP = { id: 2, name: 'Lux Soap 100 g', localName: null, shortCode: 'LUX', unit: 'piece', mrp: 40, sellingPrice: 35, gstRate: 18, barcodes: [] };
const STORE = { shopName: 'Shree Kirana', outletName: 'Main', address: 'Station Road', phone: null, gstin: null, header: null, footer: null };
const OFFER = { id: 5, name: 'Buy 2 get 1', kind: 'buyget', productId: 2, productName: 'Lux Soap 100 g', unit: 'piece', sellingPrice: 35, buy: 2, free: 1, price: null, isActive: true };

function paidBill(body) {
  return {
    id: 51, number: 13, status: 'paid', holdName: null, mrpTotal: 120, gross: 70, discountName: null, discount: 0, roundOff: 0, total: 70, saving: 50,
    cash: body.cash, upi: body.upi, khata: 0, customerId: null, change: body.cash - 70, paidAt: '2026-12-15T06:40:00Z',
    lines: [{ productId: 2, name: 'Lux Soap 100 g', localName: null, hsn: '3401', gstRate: 18, unit: 'piece', quantity: 3, mrp: 40, price: 35, total: 70, saving: 50, offerName: 'Buy 2 get 1', offerSaving: 35 }],
    hsn: [{ hsn: '3401', gstRate: 18, taxable: 59.32, cgst: 5.34, sgst: 5.34 }],
  };
}

function mockApi(offers) {
  const calls = [];
  const routes = {
    'GET /api/retail/discounts': () => [200, []],
    'GET /api/retail/store': () => [200, STORE],
    'GET /api/retail/sales/held': () => [200, []],
    'GET /api/retail/offers': () => (offers ? [200, offers] : [500, {}]),
    'GET /api/retail/products/code/LUX': () => [200, SOAP],
    'GET /api/retail/khata/customers': () => [200, []],
    'POST /api/retail/sales': (url, body) => [200, paidBill(body)],
  };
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

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailBillingPage /></ToastProvider></I18nProvider>);

async function scan(text) {
  const box = await screen.findByLabelText('Scan barcode or type code or name', {}, { timeout: 5000 });
  fireEvent.change(box, { target: { value: text } });
  fireEvent.submit(box.closest('form'));
  return screen.findByTestId('retail-line-2');
}

describe('offers at the grocery counter', () => {
  it('takes the offer off the line once there are enough pieces and prints it on the bill', async () => {
    const calls = mockApi([OFFER]);
    show();
    const line = await scan('2*LUX');
    expect(line).toHaveTextContent('₹70.00');
    expect(screen.queryByTestId('retail-offer-tag-2')).not.toBeInTheDocument();

    fireEvent.change(within(line).getByLabelText('Quantity of Lux Soap 100 g'), { target: { value: '3' } });
    expect(await screen.findByTestId('retail-offer-tag-2')).toHaveTextContent('Buy 2 get 1: you save ₹35.00');
    expect(screen.getByTestId('retail-line-2')).toHaveTextContent('₹70.00');

    fireEvent.click(screen.getByRole('button', { name: 'Take payment' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Cash'), { target: { value: '100' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save bill' }));
    expect(await screen.findByTestId('retail-receipt')).toHaveTextContent('Offer Buy 2 get 1: -35.00');
    // The server prices the bill again: only the product and quantity are sent.
    expect(calls.find((c) => c.key === 'POST /api/retail/sales').body.lines).toEqual([{ productId: 2, quantity: 3 }]);
  });

  it('still bills at the full price when the offers cannot be read (negative)', async () => {
    mockApi(null);
    show();
    const line = await scan('3*LUX');
    expect(line).toHaveTextContent('₹105.00');
    expect(screen.queryByTestId('retail-offer-tag-2')).not.toBeInTheDocument();
  });
});
