// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import SettleDialog from './SettleDialog';

// SETTLE1 (billing gaps, spec 24): quick settle from the table view and the delivery list.
const caps = vi.hoisted(() => ({ on: ['tips', 'due'] }));
vi.mock('../CapabilityContext', () => ({ useCapabilities: () => ({ has: (key) => caps.on.includes(key) }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  caps.on = ['tips', 'due'];
});

const BILL = { id: 7, invoiceNumber: 'INV/26-27/000007', status: 'Unpaid', total: 450, amountDue: 450, version: 3, payments: [] };
const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

function mockApi(routes) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url}`;
    const body = options?.body ? JSON.parse(options.body) : undefined;
    calls.push({ key, body });
    const handler = routes[key];
    return handler ? handler(body) : reply(404, {});
  }));
  return calls;
}

const open = (props = {}) => render(
  <I18nProvider initialLang="en"><ToastProvider><SettleDialog orderId={11} onClose={() => {}} {...props} /></ToastProvider></I18nProvider>,
);

describe('SettleDialog', () => {
  it('shows the change and settles in cash with the cash given', async () => {
    const calls = mockApi({
      'GET /api/orders/11/bill': () => reply(200, BILL),
      'POST /api/bills/7/payments': () => reply(200, { ...BILL, status: 'Paid', amountDue: 0, version: 4 }),
    });
    const onSettled = vi.fn();
    open({ onSettled });
    expect(await screen.findByTestId('settle-due')).toHaveTextContent('₹450.00');
    fireEvent.change(screen.getByLabelText('Cash received'), { target: { value: '500' } });
    expect(screen.getByTestId('settle-change')).toHaveTextContent('Give back ₹50.00');
    fireEvent.click(screen.getByRole('button', { name: 'Settle' }));
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(calls.find((c) => c.key === 'POST /api/bills/7/payments').body)
      .toEqual({ method: 'Cash', amount: 450, tendered: 500, reference: null, version: 3 });
    expect(calls.some((c) => c.key === 'POST /api/bills/7/tips')).toBe(false);
  });

  it('keeps Settle off while the cash given is less than the amount due (negative)', async () => {
    const calls = mockApi({ 'GET /api/orders/11/bill': () => reply(200, BILL) });
    open();
    await screen.findByTestId('settle-due');
    fireEvent.change(screen.getByLabelText('Cash received'), { target: { value: '400' } });
    expect(screen.getByRole('button', { name: 'Settle' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Cash received is less than the amount.');
    fireEvent.change(screen.getByLabelText('Cash received'), { target: { value: 'abc' } });
    expect(screen.getByRole('button', { name: 'Settle' })).toBeDisabled();
    expect(calls.some((c) => c.key.startsWith('POST'))).toBe(false);
  });

  it('settles by UPI with a tip, and saves the tip apart', async () => {
    const calls = mockApi({
      'GET /api/orders/11/bill': () => reply(200, BILL),
      'POST /api/bills/7/payments': () => reply(200, { ...BILL, status: 'Paid', amountDue: 0, version: 4 }),
      'POST /api/bills/7/tips': () => reply(200, { amount: 20, waiterName: 'Shared' }),
    });
    const onSettled = vi.fn();
    open({ onSettled });
    await screen.findByTestId('settle-due');
    fireEvent.click(screen.getByRole('button', { name: 'UPI' }));
    expect(screen.queryByLabelText('Cash received')).toBeNull();
    fireEvent.change(screen.getByLabelText('Tip amount'), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Settle' }));
    await waitFor(() => expect(onSettled).toHaveBeenCalled());
    expect(calls.find((c) => c.key === 'POST /api/bills/7/payments').body).toMatchObject({ method: 'Upi', amount: 450, tendered: null });
    expect(calls.find((c) => c.key === 'POST /api/bills/7/tips').body).toEqual({ method: 'Upi', amount: 20, waiterName: null });
  });

  it('refuses a tip of 0 or less (negative)', async () => {
    mockApi({ 'GET /api/orders/11/bill': () => reply(200, BILL) });
    open();
    await screen.findByTestId('settle-due');
    fireEvent.change(screen.getByLabelText('Tip amount'), { target: { value: '0' } });
    expect(screen.getByRole('button', { name: 'Settle' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a tip above 0.');
  });

  it('shows no tip without the tips feature (negative)', async () => {
    caps.on = [];
    mockApi({ 'GET /api/orders/11/bill': () => reply(200, BILL) });
    open();
    await screen.findByTestId('settle-due');
    expect(screen.queryByLabelText('Tip amount')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pay later (due)' })).toBeNull();
  });

  it('offers Pay later only when the owner turned it on', async () => {
    mockApi({
      'GET /api/orders/11/bill': () => reply(200, BILL),
      'GET /api/dues/settings': () => reply(200, { dueEnabled: true, maxDuePerGuest: 5000 }),
    });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Pay later (due)' }));
    expect(screen.getByLabelText('Guest mobile number')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByTestId('settle-due')).toBeInTheDocument();
  });

  it('says so when there is no bill yet or it is already paid (negative)', async () => {
    mockApi({});
    open();
    expect(await screen.findByTestId('settle-nobill')).toHaveTextContent('Print the bill first');
    cleanup();
    mockApi({ 'GET /api/orders/11/bill': () => reply(200, { ...BILL, status: 'Paid', amountDue: 0 }) });
    open();
    expect(await screen.findByTestId('settle-paid')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Settle' })).toBeNull();
  });

  it('shows the server message and keeps the window open when the payment is refused', async () => {
    mockApi({
      'GET /api/orders/11/bill': () => reply(200, BILL),
      'POST /api/bills/7/payments': () => reply(400, { message: 'UPI is not set up.' }),
    });
    const onSettled = vi.fn();
    open({ onSettled });
    await screen.findByTestId('settle-due');
    fireEvent.click(screen.getByRole('button', { name: 'UPI' }));
    fireEvent.click(screen.getByRole('button', { name: 'Settle' }));
    expect(await screen.findByText('UPI is not set up.')).toBeInTheDocument();
    expect(onSettled).not.toHaveBeenCalled();
  });

  it('reloads the bill when it was changed on another screen', async () => {
    let gets = 0;
    mockApi({
      'GET /api/orders/11/bill': () => { gets += 1; return reply(200, BILL); },
      'POST /api/bills/7/payments': () => reply(409, { message: 'changed' }),
    });
    open();
    await screen.findByTestId('settle-due');
    fireEvent.click(screen.getByRole('button', { name: 'Settle' }));
    await waitFor(() => expect(gets).toBe(2));
  });
});
