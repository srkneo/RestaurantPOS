// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailBillingPage from './RetailBillingPage';

// RTL08e (Mahesh, 15 Dec 2026): the counter can put part of a bill on the khata of a customer the owner added.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ATTA = { id: 1, name: 'Atta 5 kg', localName: null, shortCode: 'ATTA5', unit: 'pack', mrp: 310, sellingPrice: 289, gstRate: 5, barcodes: [] };
const STORE = { shopName: 'Shree Kirana', outletName: 'Main', address: 'Station Road', phone: null, gstin: null, header: null, footer: null };
const RAMESH = { id: 3, name: 'Ramesh Patel', phone: '9825012345', creditLimit: 500, isActive: true, note: null, balance: 100, available: 400 };

function paidBill(body) {
  return {
    id: 50, number: 12, status: 'paid', holdName: null, mrpTotal: 620, gross: 578, discountName: null, discount: 0, roundOff: 0, total: 578, saving: 42,
    cash: body.cash, upi: body.upi, khata: body.khata ?? 0, customerId: body.customerId ?? null, change: 0, paidAt: '2026-12-15T06:30:00Z',
    lines: [{ productId: 1, name: 'Atta 5 kg', localName: null, hsn: '1101', gstRate: 5, unit: 'pack', quantity: 2, mrp: 310, price: 289, total: 578, saving: 42 }],
    hsn: [{ hsn: '1101', gstRate: 5, taxable: 550.48, cgst: 13.76, sgst: 13.76 }],
  };
}

function mockApi(customers) {
  const calls = [];
  const routes = {
    'GET /api/retail/discounts': () => [200, []],
    'GET /api/retail/store': () => [200, STORE],
    'GET /api/retail/sales/held': () => [200, []],
    'GET /api/retail/products/code/ATTA5': () => [200, ATTA],
    'GET /api/retail/khata/customers': () => [200, customers],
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

async function billTwoAtta() {
  const box = await screen.findByLabelText('Scan barcode or type code or name', {}, { timeout: 5000 });
  fireEvent.change(box, { target: { value: '2*ATTA5' } });
  fireEvent.submit(box.closest('form'));
  await screen.findByTestId('retail-line-1');
  fireEvent.click(screen.getByRole('button', { name: 'Take payment' }));
  return screen.findByRole('dialog');
}

describe('khata at the grocery counter', () => {
  it('puts the rest of the bill on the khata and shows it on the printed bill', async () => {
    const calls = mockApi([RAMESH]);
    show();
    const dialog = await billTwoAtta();
    fireEvent.change(within(dialog).getByLabelText('Cash'), { target: { value: '178' } });
    const pick = await within(dialog).findByLabelText('Khata customer');
    expect(within(pick).getByRole('option', { name: 'Ramesh Patel (can take ₹400.00)' })).toBeInTheDocument();
    fireEvent.change(pick, { target: { value: '3' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rest on khata' }));
    expect(within(dialog).getByLabelText('On khata')).toHaveValue('400');
    expect(within(dialog).getByTestId('retail-pay-check')).toHaveTextContent('Give back ₹0.00');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save bill' }));
    expect(await screen.findByTestId('retail-receipt')).toHaveTextContent('On khata');
    const post = calls.find((c) => c.key === 'POST /api/retail/sales');
    expect(post.body).toEqual({ lines: [{ productId: 1, quantity: 2 }], discountId: null, heldSaleId: null, cash: 178, upi: 0, khata: 400, customerId: 3 });
  });

  it('refuses khata past what the customer can take (negative)', async () => {
    const calls = mockApi([RAMESH]);
    show();
    const dialog = await billTwoAtta();
    fireEvent.change(await within(dialog).findByLabelText('Khata customer'), { target: { value: '3' } });
    fireEvent.change(within(dialog).getByLabelText('On khata'), { target: { value: '578' } });
    expect(within(dialog).getByTestId('retail-pay-check')).toHaveTextContent('This customer can take only ₹400.00 more on khata.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save bill' }));
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('This customer can take only ₹400.00 more on khata.'));
    expect(calls.some((c) => c.key === 'POST /api/retail/sales')).toBe(false);
  });

  it('shows no khata choice while the shop has no khata customers', async () => {
    const calls = mockApi([]);
    show();
    const dialog = await billTwoAtta();
    await waitFor(() => expect(calls.some((c) => c.key === 'GET /api/retail/khata/customers')).toBe(true));
    expect(within(dialog).queryByLabelText('Khata customer')).not.toBeInTheDocument();
  });
});
