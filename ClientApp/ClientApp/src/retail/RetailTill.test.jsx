// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailBillingPage from './RetailBillingPage';

vi.mock('../AuthContext', () => ({ useAuth: () => ({ user: { displayName: 'Ramesh', email: 'r@shop.local', roles: ['cashier'] } }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SALT = { id: 2, name: 'Salt 1 kg', localName: null, shortCode: 'SALT', unit: 'pack', mrp: 28, sellingPrice: 25, gstRate: 5, barcodes: ['8901000000019'] };
const OIL = { id: 3, name: 'Oil 1 l', localName: null, shortCode: null, unit: 'pack', mrp: 150, sellingPrice: 140, gstRate: 5, barcodes: ['8901000000026'] };
const STORE = { shopName: 'Shree Kirana', outletName: 'Main', address: null, phone: null, gstin: null, header: null, footer: null };
const PAID = {
  id: 50, number: 12, status: 'paid', holdName: null, mrpTotal: 28, gross: 25, discountName: null, discount: 0, roundOff: 0, total: 25, saving: 3, cash: 50, upi: 0, change: 25,
  paidAt: '2026-12-22T06:30:00Z', lines: [{ productId: 2, name: 'Salt 1 kg', localName: null, hsn: '2501', gstRate: 5, unit: 'pack', quantity: 1, mrp: 28, price: 25, total: 25, saving: 3 }], hsn: [],
};

function mockApi({ discounts = [{ id: 4, name: 'Senior', percent: 5, maxAmount: null, isActive: true }] } = {}) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url.split('?')[0]}`;
    const body = options?.body ? JSON.parse(options.body) : null;
    calls.push({ key, body });
    const routes = {
      'GET /api/retail/discounts': discounts,
      'GET /api/retail/store': STORE,
      'GET /api/retail/sales/held': [],
      'GET /api/retail/products/code/SALT': SALT,
      'GET /api/retail/products/code/OIL': OIL,
      'POST /api/retail/sales': body?.hold ? { id: 5, status: 'held', holdName: 'Bill 1' } : PAID,
    };
    const answer = routes[key];
    return answer ? { ok: true, status: 200, json: async () => answer } : { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailBillingPage /></ToastProvider></I18nProvider>);
const scanBox = () => screen.findByLabelText('Scan barcode or type code or name', {}, { timeout: 5000 });
async function add(code, id) {
  const box = await scanBox();
  fireEvent.change(box, { target: { value: code } });
  fireEvent.submit(box.closest('form'));
  return screen.findByTestId(`retail-line-${id}`);
}
const press = async (key) => fireEvent.keyDown(await scanBox(), { key });

describe('GROCUI2 grocery till', () => {
  it('shows the table before the first scan, the cashier, and a code and number for each line', async () => {
    mockApi();
    show();
    await scanBox();
    const lines = screen.getByRole('region', { name: 'Items on this bill' });
    expect(within(lines).getByRole('columnheader', { name: 'Code' })).toBeInTheDocument();
    expect(within(lines).getByText('Scan the first item to start the bill.')).toBeInTheDocument();
    expect(screen.getByTestId('retail-till-info')).toHaveTextContent(/^Ramesh · \d/);

    const salt = await add('SALT', 2);
    expect(within(salt).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['1', 'SALT']);
    const oil = await add('OIL', 3);
    expect(within(oil).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['2', '8901000000026']);
    expect(oil).toHaveAttribute('aria-current', 'true');
    expect(screen.queryByText('Scan the first item to start the bill.')).not.toBeInTheDocument();
  });

  it('arrows pick a line, F3 goes to its quantity, Enter goes back and Delete takes the line off', async () => {
    mockApi();
    show();
    await add('SALT', 2);
    await add('OIL', 3);
    await press('ArrowDown');
    expect(screen.getByTestId('retail-line-2')).toHaveAttribute('aria-current', 'true');
    await press('F3');
    const quantity = screen.getByLabelText('Quantity of Salt 1 kg');
    expect(quantity).toHaveFocus();
    fireEvent.change(quantity, { target: { value: '4' } });
    fireEvent.keyDown(quantity, { key: 'Delete' });
    expect(screen.getByTestId('retail-line-2')).toBeInTheDocument();
    fireEvent.keyDown(quantity, { key: 'Enter' });
    await waitFor(async () => expect(await scanBox()).toHaveFocus());
    expect(quantity).toHaveValue(4);
    await press('Delete');
    await waitFor(() => expect(screen.queryByTestId('retail-line-2')).not.toBeInTheDocument());
    expect(screen.getByTestId('retail-line-3')).toHaveAttribute('aria-current', 'true');
  });

  it('F10 asks for a second press; another key in between cancels it (negative)', async () => {
    mockApi();
    show();
    await add('SALT', 2);
    await press('F10');
    expect(screen.getByText('Press F10 again to clear the whole bill.')).toBeInTheDocument();
    await press('ArrowUp');
    await press('F10');
    expect(screen.getByTestId('retail-line-2')).toBeInTheDocument();
    await press('F10');
    await waitFor(() => expect(screen.queryByTestId('retail-line-2')).not.toBeInTheDocument());
  });

  it('F7 goes to the discount; F2 takes payment and F9 prints the last bill', async () => {
    const print = vi.fn();
    mockApi();
    vi.stubGlobal('print', print);
    show();
    await add('SALT', 2);
    await press('F9');
    expect(print).not.toHaveBeenCalled();
    await press('F7');
    expect(screen.getByLabelText('Shop discount')).toHaveFocus();
    await press('F2');
    fireEvent.change(await screen.findByLabelText('Cash'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save bill' }));
    const last = await screen.findByRole('region', { name: 'Last bill' });
    expect(within(last).getByText('Give back ₹25.00')).toHaveClass('retail-change');
    await press('F9');
    expect(print).toHaveBeenCalledTimes(1);
  });

  it('keys do nothing on an empty bill, in the pay window, or Delete with text in the scan box (negative)', async () => {
    const calls = mockApi({ discounts: [] });
    show();
    for (const key of ['F2', 'F3', 'F4', 'F7', 'F10', 'Delete']) await press(key);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    for (const name of ['Quantity', 'Hold bill', 'Discount', 'Print last bill', 'Clear bill', 'Remove item']) expect(screen.getByRole('button', { name })).toBeDisabled();
    await add('SALT', 2);
    fireEvent.change(await scanBox(), { target: { value: 'oi' } });
    await press('Delete');
    expect(screen.getByTestId('retail-line-2')).toBeInTheDocument();
    await press('F2');
    await screen.findByRole('dialog');
    fireEvent.keyDown(window, { key: 'F4' });
    expect(calls.some((c) => c.key === 'POST /api/retail/sales')).toBe(false);
  });
});
