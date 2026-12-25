// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import RetailKhataPage, { amountOf, phoneOf, customerBody, paymentBody } from './RetailKhataPage';

// RTL08d (Mahesh, 15 Dec 2026): the khata screen. Owners add customers with a limit; cashiers take payments.
const auth = vi.hoisted(() => ({ value: { user: { email: 'owner@pos.local', roles: ['admin'] } } }));
vi.mock('../AuthContext', () => ({ useAuth: () => auth.value }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  auth.value = { user: { email: 'owner@pos.local', roles: ['admin'] } };
});

const RAMESH = { id: 3, name: 'Ramesh Patel', phone: '9825012345', creditLimit: 500, isActive: true, note: null, balance: 150, available: 350 };
const SURESH = { id: 4, name: 'Suresh Shah', phone: null, creditLimit: 300, isActive: true, note: null, balance: 0, available: 300 };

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

const show = () => render(<I18nProvider initialLang="en"><ToastProvider><RetailKhataPage /></ToastProvider></I18nProvider>);

describe('khata helpers', () => {
  it('reads amounts and refuses words, 0, 3 decimals and more than the most (negative)', () => {
    expect(amountOf('99.50')).toEqual({ value: 99.5 });
    expect(amountOf('')).toEqual({ error: 'retail.khata.typeAmount' });
    expect(amountOf('abc')).toEqual({ error: 'retail.khata.amountNumbers' });
    expect(amountOf('0')).toEqual({ error: 'retail.khata.amountAbove0' });
    expect(amountOf('1.005')).toEqual({ error: 'retail.khata.amountDecimals' });
    expect(amountOf('151', 150)).toEqual({ error: 'retail.khata.amountMax' });
  });

  it('reads a mobile number with spaces, dashes or 91 in front', () => {
    expect(phoneOf('+91 98250 12345')).toBe('9825012345');
    expect(phoneOf('98250-12345')).toBe('9825012345');
    expect(phoneOf(' ')).toBeNull();
    expect(phoneOf('12345')).toBeUndefined();
  });

  it('builds the customer body and refuses bad fields (negative)', () => {
    expect(customerBody({ name: ' Ramesh ', phone: '9825012345', creditLimit: '500', note: '' })).toEqual({ body: { name: 'Ramesh', phone: '9825012345', creditLimit: 500, isActive: true, note: null } });
    expect(customerBody({ name: 'Ramesh', phone: '', creditLimit: '500', isActive: false }).body.isActive).toBe(false);
    expect(customerBody({ name: ' ', creditLimit: '500' })).toEqual({ error: 'retail.khata.nameNeeded' });
    expect(customerBody({ name: 'R', phone: '123', creditLimit: '500' })).toEqual({ error: 'retail.khata.phoneBad' });
    expect(customerBody({ name: 'R', creditLimit: '' })).toEqual({ error: 'retail.khata.limitNeeded' });
    expect(customerBody({ name: 'R', creditLimit: '100001' })).toEqual({ error: 'retail.khata.limitRange' });
    expect(customerBody({ name: 'R', creditLimit: '0' })).toEqual({ error: 'retail.khata.limitRange' });
  });

  it('builds the payment body and refuses more than owed or no mode (negative)', () => {
    expect(paymentBody(RAMESH, { amount: '100', mode: 'upi', note: ' Part ' })).toEqual({ body: { amount: 100, mode: 'upi', note: 'Part' } });
    expect(paymentBody(RAMESH, { amount: '200', mode: 'cash' })).toEqual({ error: 'retail.khata.amountMax', vars: { name: 'Ramesh Patel', owes: '₹150.00' } });
    expect(paymentBody(RAMESH, { amount: '100', mode: 'card' })).toEqual({ error: 'retail.khata.pickMode' });
    expect(paymentBody(SURESH, { amount: '10', mode: 'cash' })).toEqual({ error: 'retail.khata.nothingOwed', vars: { name: 'Suresh Shah' } });
  });
});

describe('RetailKhataPage', () => {
  it('lists customers with what they owe and the total', async () => {
    mockApi({ 'GET /api/retail/khata/customers': () => [200, [RAMESH, SURESH]] });
    show();
    const row = await screen.findByTestId('retail-khata-3');
    expect(row).toHaveTextContent('Ramesh Patel');
    expect(row).toHaveTextContent('₹150.00');
    expect(row).toHaveTextContent('₹350.00');
    expect(screen.getByTestId('retail-khata-owed')).toHaveTextContent('owe ₹150.00 in all');
    expect(screen.getByRole('button', { name: 'Take payment from Suresh Shah' })).toBeDisabled();
  });

  it('tells the owner khata stays off until a customer is added', async () => {
    mockApi({ 'GET /api/retail/khata/customers': () => [200, []] });
    show();
    expect(await screen.findByText('No khata customers yet. Khata stays off until you add one.')).toBeInTheDocument();
  });

  it('adds a customer and shows the server message for a used mobile number (negative)', async () => {
    let answer = [409, { message: 'Another customer has this mobile number.' }];
    const calls = mockApi({
      'GET /api/retail/khata/customers': () => [200, []],
      'POST /api/retail/khata/customers': () => answer,
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Add customer' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Ramesh Patel' } });
    fireEvent.change(within(dialog).getByLabelText('Mobile (optional)'), { target: { value: '98250 12345' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save customer' }));
    expect(await within(dialog).findByText('Type the credit limit.')).toBeInTheDocument();
    expect(calls.some((c) => c.key.startsWith('POST'))).toBe(false);
    fireEvent.change(within(dialog).getByLabelText('Credit limit'), { target: { value: '500' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save customer' }));
    expect(await within(dialog).findByText('Another customer has this mobile number.')).toBeInTheDocument();
    answer = [201, { ...RAMESH, balance: 0, available: 500 }];
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save customer' }));
    expect(await screen.findByText('Ramesh Patel added to the khata.')).toBeInTheDocument();
    expect(calls.filter((c) => c.key === 'POST /api/retail/khata/customers').at(-1).body).toEqual({ name: 'Ramesh Patel', phone: '9825012345', creditLimit: 500, isActive: true, note: null });
  });

  it('lets a cashier take a UPI payment but not add or open customers', async () => {
    auth.value = { user: { email: 'cashier@pos.local', roles: ['cashier'] } };
    const calls = mockApi({
      'GET /api/retail/khata/customers': () => [200, [RAMESH]],
      'POST /api/retail/khata/customers/3/payments': (_, body) => [200, { ...RAMESH, balance: 150 - body.amount, available: 350 + body.amount }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Take payment from Ramesh Patel' }));
    expect(screen.queryByRole('button', { name: 'Add customer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit Ramesh Patel' })).not.toBeInTheDocument();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('Amount paid')).toHaveValue('150');
    fireEvent.change(within(dialog).getByLabelText('Amount paid'), { target: { value: '200' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save payment' }));
    expect(await within(dialog).findByText('Ramesh Patel owes ₹150.00. Take at most that.')).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Amount paid'), { target: { value: '100' } });
    fireEvent.click(within(dialog).getByLabelText('UPI'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save payment' }));
    expect(await screen.findByText('Ramesh Patel paid ₹100.00 by UPI. Still owes ₹50.00.')).toBeInTheDocument();
    expect(calls.find((c) => c.key.endsWith('/payments')).body).toEqual({ amount: 100, mode: 'upi', note: null });
  });

  it('opens the khata with bills, payments and returns', async () => {
    mockApi({
      'GET /api/retail/khata/customers': () => [200, [RAMESH]],
      'GET /api/retail/khata/customers/3': () => [200, { customer: RAMESH, entries: [
        { id: 9, kind: 'payment', amount: 50, mode: 'cash', saleNumber: null, note: null, createdAt: '2026-12-15T08:00:00Z', createdBy: 'cashier' },
        { id: 8, kind: 'return', amount: 40, mode: null, saleNumber: 12, note: 'Return on bill 12', createdAt: '2026-12-15T07:00:00Z', createdBy: 'owner' },
        { id: 7, kind: 'bill', amount: 240, mode: null, saleNumber: 12, note: null, createdAt: '2026-12-15T06:00:00Z', createdBy: 'cashier' },
      ] }],
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Open the khata of Ramesh Patel' }));
    expect(await screen.findByTestId('retail-khata-entry-7')).toHaveTextContent('Bill 12');
    expect(screen.getByTestId('retail-khata-entry-7')).toHaveTextContent('+₹240.00');
    expect(screen.getByTestId('retail-khata-entry-8')).toHaveTextContent('Return on bill 12');
    expect(screen.getByTestId('retail-khata-entry-9')).toHaveTextContent('Paid in cash');
    expect(screen.getByTestId('retail-khata-entry-9')).toHaveTextContent('-₹50.00');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('shows the error state when the list fails (negative)', async () => {
    mockApi({ 'GET /api/retail/khata/customers': () => [500, {}] });
    show();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  // KHFIX1 (owner, 24 Dec 2026)
  it('takes a wrong payment back with a reason; a corrected line and a cashier have no button (negative)', async () => {
    let taken = false;
    const calls = mockApi({
      'GET /api/retail/khata/customers': () => [200, [RAMESH]],
      'GET /api/retail/khata/customers/3': () => [200, { customer: RAMESH, entries: taken
        ? [{ id: 9, kind: 'payment', amount: -100, mode: 'cash', note: 'Correction: 10, not 100', createdAt: '2026-12-15T06:00:00Z', correctsId: 8 }, { id: 8, kind: 'payment', amount: 100, mode: 'cash', note: null, createdAt: '2026-12-15T05:00:00Z', corrected: true }]
        : [{ id: 8, kind: 'payment', amount: 100, mode: 'cash', note: null, createdAt: '2026-12-15T05:00:00Z' }, { id: 7, kind: 'bill', amount: 250, saleNumber: 4, createdAt: '2026-12-14T05:00:00Z' }] }],
      'POST /api/retail/khata/payments/8/take-back': () => { taken = true; return [200, { ...RAMESH, balance: 250 }]; },
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Open the khata of Ramesh Patel' }, { timeout: 5000 }));
    fireEvent.click(await screen.findByRole('button', { name: 'Take back the payment of ₹100.00' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, take it back' }));
    expect(screen.getByText('Write why the payment is taken back.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Why is it taken back?'), { target: { value: '10, not 100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Yes, take it back' }));
    expect(await screen.findByText('Payment taken back')).toBeInTheDocument();
    expect(screen.getByTestId('retail-khata-entry-9')).toHaveTextContent('+₹100.00');
    expect(screen.queryByRole('button', { name: /Take back the payment/ })).not.toBeInTheDocument();
    expect(calls.find((c) => c.key.startsWith('POST')).body).toEqual({ reason: '10, not 100' });
  });
});
