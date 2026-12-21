// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailBillingPage from './RetailBillingPage';
import { isQuote, pricesFromQuote } from './retailBill';

// GAP01b (Mahesh, 15 Dec 2026): the counter asks the server for today's prices before the pay window opens and when a
// held bill is opened; a held bill opens with its discount; the cashier can name a held bill.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ATTA = { id: 1, name: 'Atta 5 kg', localName: null, shortCode: 'ATTA5', unit: 'pack', mrp: 310, sellingPrice: 289, gstRate: 5, barcodes: [] };
const STORE = { shopName: 'Shree Kirana', outletName: 'Main', address: 'Station Road', phone: null, gstin: null, header: null, footer: null };
const SENIOR = { id: 2, name: 'Senior citizen', percent: 5, maxAmount: null, isActive: true };
const quoteLine = (price, quantity = 2, mrp = 310) => ({ productId: 1, name: 'Atta 5 kg', localName: null, unit: 'pack', quantity, mrp, price, total: price * quantity });
const quoteOf = (price, total, quantity = 2) => ({ id: null, status: 'held', lines: [quoteLine(price, quantity)], total, discount: 0, roundOff: 0, hsn: [] });

function paidBill(body, total) {
  return {
    id: 50, number: 12, status: 'paid', holdName: null, mrpTotal: 620, gross: total, discountName: null, discount: 0, roundOff: 0, total, saving: 620 - total,
    cash: body.cash, upi: body.upi, khata: 0, customerId: null, change: body.cash + body.upi - total, paidAt: '2026-12-15T06:30:00Z',
    lines: [{ productId: 1, name: 'Atta 5 kg', localName: null, hsn: '1101', gstRate: 5, unit: 'pack', quantity: 2, mrp: 310, price: total / 2, total, saving: 620 - total }],
    hsn: [],
  };
}

function mockApi(extra = {}) {
  const calls = [];
  const routes = {
    'GET /api/retail/discounts': () => [200, [SENIOR]],
    'GET /api/retail/store': () => [200, STORE],
    'GET /api/retail/offers': () => [200, []],
    'GET /api/retail/sales/held': () => [200, []],
    'GET /api/retail/products/code/ATTA5': () => [200, ATTA],
    'GET /api/retail/khata/customers': () => [200, []],
    'POST /api/retail/sales/quote': () => [200, quoteOf(289, 578)],
    'POST /api/retail/sales': (url, body) => (body.hold ? [200, { id: 5, status: 'held', holdName: body.holdName ?? 'Held bill 1' }] : [200, paidBill(body, 578)]),
    ...extra,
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

async function twoAtta() {
  const box = await screen.findByLabelText('Scan barcode or type code or name', {}, { timeout: 5000 });
  fireEvent.change(box, { target: { value: '2*ATTA5' } });
  fireEvent.submit(box.closest('form'));
  return screen.findByTestId('retail-line-1');
}

describe('today\'s prices at the grocery counter', () => {
  it('reads helper answers: a quote needs lines and a numeric total, prices move by product', () => {
    expect(isQuote(quoteOf(289, 578))).toBe(true);
    expect(isQuote([])).toBe(false);
    expect(isQuote({ lines: [], total: '578' })).toBe(false);
    expect(isQuote(null)).toBe(false);
    const cart = [{ productId: 1, name: 'Atta 5 kg', unit: 'pack', mrp: 310, price: 289, quantity: 2 }, { productId: 9, name: 'Salt', unit: 'pack', mrp: 28, price: 25, quantity: 1 }];
    expect(pricesFromQuote(cart, quoteOf(289, 578))).toEqual({ lines: cart, changed: false });
    const moved = pricesFromQuote(cart, { lines: [quoteLine(295, 2, 320)], total: 615 });
    expect(moved.changed).toBe(true);
    expect(moved.lines[0]).toMatchObject({ productId: 1, price: 295, mrp: 320, quantity: 2 });
    expect(moved.lines[1]).toBe(cart[1]);
    // A broken answer changes nothing (negative).
    expect(pricesFromQuote(cart, { lines: [{ productId: 1, price: 'x', mrp: 310 }] }).changed).toBe(false);
    expect(pricesFromQuote(cart, null)).toEqual({ lines: cart, changed: false });
  });

  it('asks for today\'s prices before taking payment and charges the server\'s total', async () => {
    const calls = mockApi({
      'POST /api/retail/sales/quote': () => [200, quoteOf(295, 590)],
      'POST /api/retail/sales': (url, body) => [200, paidBill(body, 590)],
    });
    show();
    const line = await twoAtta();
    expect(screen.getByTestId('retail-total')).toHaveTextContent('₹578.00');
    fireEvent.click(screen.getByRole('button', { name: 'Take payment' }));
    const dialog = await screen.findByRole('dialog', { name: 'Take ₹590.00' });
    expect(within(dialog).getByTestId('retail-price-note')).toHaveTextContent("Prices changed since these items were scanned. The bill now has today's prices.");
    expect(line).toHaveTextContent('₹295.00');
    expect(screen.getByTestId('retail-total')).toHaveTextContent('₹590.00');
    fireEvent.click(within(dialog).getByRole('button', { name: 'All cash' }));
    expect(screen.getByTestId('retail-pay-check')).toHaveTextContent('Give back ₹0.00');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save bill' }));
    expect(await screen.findByText('Bill 12 paid: ₹590.00')).toBeInTheDocument();
    const quote = calls.find((c) => c.key === 'POST /api/retail/sales/quote');
    expect(quote.body).toEqual({ lines: [{ productId: 1, quantity: 2 }], discountId: null, heldSaleId: null });
    expect(calls.find((c) => c.key === 'POST /api/retail/sales').body).toMatchObject({ cash: 590, upi: 0 });
  });

  it('opens the pay window with no note when nothing changed, and with the counter\'s total when the check can\'t be made', async () => {
    mockApi();
    show();
    await twoAtta();
    fireEvent.click(screen.getByRole('button', { name: 'Take payment' }));
    const dialog = await screen.findByRole('dialog', { name: 'Take ₹578.00' });
    expect(within(dialog).queryByTestId('retail-price-note')).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    cleanup();

    mockApi({ 'POST /api/retail/sales/quote': () => [500, {}] });
    show();
    await twoAtta();
    fireEvent.click(screen.getByRole('button', { name: 'Take payment' }));
    expect(await screen.findByRole('dialog', { name: 'Take ₹578.00' })).toBeInTheDocument();
  });

  it('keeps the pay window shut and shows the server\'s message when a discount was switched off (negative)', async () => {
    let discounts = [SENIOR];
    const calls = mockApi({
      'GET /api/retail/discounts': () => [200, discounts],
      'POST /api/retail/sales/quote': () => [400, { message: 'This discount is not available. Ask the owner.' }],
    });
    show();
    await twoAtta();
    fireEvent.change(screen.getByLabelText('Shop discount'), { target: { value: '2' } });
    discounts = [];
    fireEvent.click(screen.getByRole('button', { name: 'Take payment' }));
    expect(await screen.findByText('This discount is not available. Ask the owner.', { selector: '[role=alert]' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Shop discount')).toHaveValue(''));
    expect(within(screen.getByLabelText('Shop discount')).getAllByRole('option')).toHaveLength(1);
    expect(calls.some((c) => c.key === 'POST /api/retail/sales')).toBe(false);
  });

  it('opens a held bill with its discount and at today\'s prices', async () => {
    const calls = mockApi({
      'GET /api/retail/sales/held': () => [200, [{ id: 5, holdName: 'Blue bag', lines: 1, total: 549, createdAt: '2026-12-15T06:00:00Z' }]],
      'GET /api/retail/sales/5': () => [200, { id: 5, status: 'held', holdName: 'Blue bag', discountId: 2, discountName: 'Senior citizen', lines: [quoteLine(289)] }],
      'POST /api/retail/sales/quote': () => [200, quoteOf(295, 561)],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Held bills (1)' }, { timeout: 5000 }));
    fireEvent.click(within(await screen.findByTestId('retail-held-5')).getByRole('button', { name: 'Open' }));
    const line = await screen.findByTestId('retail-line-1');
    await waitFor(() => expect(line).toHaveTextContent('₹295.00'));
    expect(screen.getByLabelText('Shop discount')).toHaveValue('2');
    expect(screen.getByRole('alert')).toHaveTextContent("Prices changed since this bill was held. It now has today's prices.");
    expect(screen.getByTestId('retail-total')).toHaveTextContent('₹561.00');
    expect(calls.find((c) => c.key === 'POST /api/retail/sales/quote').body).toEqual({ lines: [{ productId: 1, quantity: 2 }], discountId: 2, heldSaleId: 5 });
  });

  it('opens a held bill without a discount that was switched off, and says so (negative)', async () => {
    mockApi({
      'GET /api/retail/discounts': () => [200, []],
      'GET /api/retail/sales/held': () => [200, [{ id: 5, holdName: 'Held bill 1', lines: 1, total: 549, createdAt: '2026-12-15T06:00:00Z' }]],
      'GET /api/retail/sales/5': () => [200, { id: 5, status: 'held', holdName: 'Held bill 1', discountId: 2, discountName: 'Staff', lines: [quoteLine(289)] }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Held bills (1)' }, { timeout: 5000 }));
    fireEvent.click(within(await screen.findByTestId('retail-held-5')).getByRole('button', { name: 'Open' }));
    expect(await screen.findByText('The discount on this held bill is switched off, so the bill opens without it.')).toBeInTheDocument();
    expect(screen.getByLabelText('Shop discount')).toHaveValue('');
    expect(screen.getByTestId('retail-total')).toHaveTextContent('₹578.00');
  });

  it('holds a bill under a typed name and shows the server\'s message for a name in use (negative)', async () => {
    let taken = false;
    const calls = mockApi({
      'POST /api/retail/sales': (url, body) => (taken
        ? [400, { message: 'Another held bill is already called Blue bag. Pick another name.' }]
        : [200, { id: 5, status: 'held', holdName: body.holdName }]),
    });
    show();
    await twoAtta();
    fireEvent.change(screen.getByLabelText('Name for held bill (optional)'), { target: { value: '  Blue bag ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hold bill' }));
    expect(await screen.findByText('Bill held as Blue bag.')).toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/retail/sales').body).toMatchObject({ hold: true, holdName: 'Blue bag' });
    expect(screen.getByLabelText('Name for held bill (optional)')).toHaveValue('');

    taken = true;
    await twoAtta();
    fireEvent.change(screen.getByLabelText('Name for held bill (optional)'), { target: { value: 'Blue bag' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hold bill' }));
    expect(await screen.findByText('Another held bill is already called Blue bag. Pick another name.', { selector: '[role=alert]' })).toBeInTheDocument();
    expect(screen.getByTestId('retail-line-1')).toBeInTheDocument();
    expect(screen.getByLabelText('Name for held bill (optional)')).toHaveValue('Blue bag');

    // No name typed: the server picks one.
    taken = false;
    fireEvent.change(screen.getByLabelText('Name for held bill (optional)'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hold bill' }));
    await waitFor(() => expect(calls.filter((c) => c.key === 'POST /api/retail/sales').pop().body.holdName).toBeNull());
  });
});
