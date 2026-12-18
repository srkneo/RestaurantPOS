// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import SettleDialog from './SettleDialog';

// SETTLE2 (Mahesh, 18 Dec 2026): Paid in cash / Paid by UPI in one tap in the Settle window (no typing the amount),
// and a tip of more than half the bill asks first (the whole UPI amount was typed in Tip by mistake).
const caps = vi.hoisted(() => ({ on: ['tips', 'due'] }));
vi.mock('../CapabilityContext', () => ({ useCapabilities: () => ({ has: (key) => caps.on.includes(key) }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  caps.on = ['tips', 'due'];
});

const BILL = { id: 7, invoiceNumber: 'INV/26-27/000007', status: 'Unpaid', total: 200, amountDue: 200, version: 3, payments: [] };
const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

function mockApi(bill = BILL) {
  const calls = [];
  const routes = {
    'GET /api/orders/11/bill': () => reply(200, bill),
    'POST /api/bills/7/payments': () => reply(200, { ...bill, status: 'Paid', amountDue: 0, version: 4 }),
    'POST /api/bills/7/tips': (b) => reply(200, { amount: b.amount, waiterName: 'Shared' }),
  };
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url}`;
    const body = options?.body ? JSON.parse(options.body) : undefined;
    calls.push({ key, body });
    return routes[key] ? routes[key](body) : reply(404, {});
  }));
  return calls;
}

const open = (props = {}) => render(
  <I18nProvider initialLang="en"><ToastProvider><SettleDialog orderId={11} onClose={() => {}} {...props} /></ToastProvider></I18nProvider>,
);
const pay = (calls) => calls.find((c) => c.key === 'POST /api/bills/7/payments');

describe('SETTLE2 Settle window', () => {
  it('Paid in cash settles the exact amount in one tap', async () => {
    const calls = mockApi();
    const onSettled = vi.fn();
    open({ onSettled });
    fireEvent.click(await screen.findByRole('button', { name: 'Paid in cash ₹200.00' }));
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(pay(calls).body).toEqual({ method: 'Cash', amount: 200, tendered: 200, reference: null, version: 3 });
    expect(calls.some((c) => c.key === 'POST /api/bills/7/tips')).toBe(false);
  });

  it('Paid by UPI settles the exact amount in one tap', async () => {
    const calls = mockApi();
    const onSettled = vi.fn();
    open({ onSettled });
    fireEvent.click(await screen.findByRole('button', { name: 'Paid by UPI ₹200.00' }));
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(pay(calls).body).toEqual({ method: 'Upi', amount: 200, tendered: null, reference: null, version: 3 });
  });

  it('an exact payment also saves a small tip typed before it', async () => {
    const calls = mockApi();
    const onSettled = vi.fn();
    open({ onSettled });
    await screen.findByTestId('settle-due');
    fireEvent.change(screen.getByLabelText('Tip amount'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Paid by UPI ₹200.00' }));
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(calls.find((c) => c.key === 'POST /api/bills/7/tips').body).toEqual({ method: 'Upi', amount: 10, waiterName: null });
  });

  it('negative: a tip of more than half the bill shows a warning and asks; No saves nothing', async () => {
    const calls = mockApi();
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    open();
    await screen.findByTestId('settle-due');
    fireEvent.click(screen.getByRole('button', { name: 'UPI' }));
    fireEvent.change(screen.getByLabelText('Tip amount'), { target: { value: '200' } });
    expect(screen.getByTestId('settle-bigtip')).toHaveTextContent('The tip (₹200.00) is more than half of the bill.');
    fireEvent.click(screen.getByRole('button', { name: 'Settle' }));
    expect(confirm).toHaveBeenCalledWith('Save a tip of ₹200.00 on a bill of ₹200.00?');
    fireEvent.click(screen.getByRole('button', { name: 'Paid by UPI ₹200.00' }));
    expect(confirm).toHaveBeenCalledTimes(2);
    await new Promise((r) => setTimeout(r, 20));
    expect(calls.some((c) => c.key.startsWith('POST'))).toBe(false);
  });

  it('a big tip saves when the cashier says yes', async () => {
    const calls = mockApi();
    vi.stubGlobal('confirm', vi.fn(() => true));
    const onSettled = vi.fn();
    open({ onSettled });
    await screen.findByTestId('settle-due');
    fireEvent.change(screen.getByLabelText('Tip amount'), { target: { value: '150' } });
    fireEvent.click(screen.getByRole('button', { name: 'Paid in cash ₹200.00' }));
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(calls.find((c) => c.key === 'POST /api/bills/7/tips').body).toEqual({ method: 'Cash', amount: 150, waiterName: null });
  });

  it('negative: no warning for a tip of half the bill or less', async () => {
    mockApi();
    open();
    await screen.findByTestId('settle-due');
    fireEvent.change(screen.getByLabelText('Tip amount'), { target: { value: '100' } });
    expect(screen.queryByTestId('settle-bigtip')).toBeNull();
  });

  it('negative: the exact buttons are off with a wrong tip, and not shown on a paid bill', async () => {
    mockApi();
    open();
    await screen.findByTestId('settle-due');
    fireEvent.change(screen.getByLabelText('Tip amount'), { target: { value: '0' } });
    expect(screen.getByRole('button', { name: 'Paid in cash ₹200.00' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Paid by UPI ₹200.00' })).toBeDisabled();
    cleanup();
    vi.unstubAllGlobals();
    mockApi({ ...BILL, status: 'Paid', amountDue: 0 });
    open();
    await screen.findByTestId('settle-paid');
    expect(screen.queryByRole('button', { name: /Paid in cash/ })).toBeNull();
  });
});
