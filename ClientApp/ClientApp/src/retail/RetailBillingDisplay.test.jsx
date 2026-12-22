// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailBillingPage from './RetailBillingPage';
import { installFakeChannel } from '../test/fakeChannel';

// P6-03b (Mahesh, 15 Dec 2026): the counter keeps the customer screen up to date and offers the e-bill after payment.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SALT = { id: 2, name: 'Salt 1 kg', localName: null, shortCode: 'SALT', unit: 'pack', mrp: 28, sellingPrice: 25, gstRate: 5, barcodes: [] };
const STORE = { shopName: 'Shree Kirana', outletName: 'Main', address: null, phone: null, gstin: null, header: null, footer: null, upiReady: true };
const PAID = {
  id: 40, number: 5, billNo: 'INV/26-27/5', status: 'Paid', holdName: null, mrpTotal: 28, gross: 25, discountName: null, discount: 0, roundOff: 0, total: 25, saving: 3,
  hsn: [], cash: 30, upi: 0, change: 5, paidAt: '2026-12-15T05:00:00Z', lines: [{ productId: 2, name: 'Salt 1 kg', hsn: null, gstRate: 5, unit: 'pack', quantity: 1, mrp: 28, price: 25, total: 25, saving: 3 }],
};

function mockApi() {
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url.split('?')[0]}`;
    const routes = {
      'GET /api/retail/discounts': [200, []],
      'GET /api/retail/store': [200, STORE],
      'GET /api/retail/sales/held': [200, []],
      'GET /api/retail/products/code/SALT': [200, SALT],
      // A quote that can't be read: the counter uses its own total.
      'POST /api/retail/sales/quote': [500, {}],
      'GET /api/retail/khata/customers': [404, {}],
      'POST /api/retail/sales': [200, PAID],
    };
    const route = routes[key];
    if (!route) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: route[0] < 300, status: route[0], json: async () => route[1] };
  }));
}

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailBillingPage /></ToastProvider></I18nProvider>);
// Long enough for a message to go there and back on a busy computer.
const tick = () => act(() => new Promise((r) => setTimeout(r, 60)));

describe('Grocery counter and the customer screen', () => {
  it('sends the bill, the UPI amount and the thank-you, and answers a newly opened screen', async () => {
    const fake = installFakeChannel(vi);
    const display = fake.other();
    mockApi();
    show();
    const box = await screen.findByLabelText('Scan barcode or type code or name', {}, { timeout: 5000 });
    await tick();
    expect(display.received.at(-1)).toEqual({ type: 'idle', shop: 'Shree Kirana' });

    fireEvent.change(box, { target: { value: 'SALT' } });
    fireEvent.submit(box.closest('form'));
    await screen.findByTestId('retail-line-2');
    await tick();
    expect(display.received.at(-1)).toMatchObject({ type: 'bill', count: 1, total: 25, saving: 3, lines: [{ id: 2, name: 'Salt 1 kg', amount: 25 }] });

    fireEvent.click(screen.getByRole('button', { name: 'Take payment' }));
    fireEvent.change(await screen.findByLabelText('UPI'), { target: { value: '25' } });
    await tick();
    expect(display.received.at(-1)).toEqual({ type: 'pay', shop: 'Shree Kirana', total: 25, upi: 25 });

    // A screen opened now asks, and gets the same message again.
    const count = display.received.length;
    display.send({ type: 'hello' });
    await waitFor(() => expect(display.received.length).toBe(count + 1), { timeout: 5000 });
    expect(display.received.at(-1)).toEqual({ type: 'pay', shop: 'Shree Kirana', total: 25, upi: 25 });

    fireEvent.change(screen.getByLabelText('UPI'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Cash', { exact: true }), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save bill' }));
    expect(await screen.findByTestId('retail-receipt')).toBeInTheDocument();
    await tick();
    expect(display.received.at(-1)).toEqual({ type: 'paid', shop: 'Shree Kirana', billNo: 'INV/26-27/5', total: 25, change: 5, saving: 3 });
    expect(screen.getByLabelText('Customer mobile for the e-bill')).toHaveValue('');
  });

  it('opens the customer screen in its own window', async () => {
    installFakeChannel(vi);
    mockApi();
    const open = vi.fn();
    vi.stubGlobal('open', open);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Customer screen' }, { timeout: 5000 }));
    expect(open).toHaveBeenCalledWith('/retail/display', 'retail-customer-display', 'popup=yes,width=1024,height=768');
  });

  it('works as before without BroadcastChannel (negative)', async () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    mockApi();
    show();
    const box = await screen.findByLabelText('Scan barcode or type code or name', {}, { timeout: 5000 });
    fireEvent.change(box, { target: { value: 'SALT' } });
    fireEvent.submit(box.closest('form'));
    await waitFor(() => expect(screen.getByTestId('retail-line-2')).toBeInTheDocument());
  });
});
