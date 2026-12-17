// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import DuePanel from './DuePanel';
import DueSection from './DueSection';
import DuesPage from './DuesPage';

// DUE1b (Mahesh, 13 Dec 2026): pay later (due) in the bill window and the Dues page.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const BILL = { id: 7, invoiceNumber: 'INV/26-27/000007', status: 'Unpaid', total: 500, amountDue: 500, version: 2, customerPhone: null, customerName: 'Asha' };
const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

// routes: 'METHOD url' -> (body) => reply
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

const wrap = (node) => render(<I18nProvider initialLang="en"><ToastProvider>{node}</ToastProvider></I18nProvider>);

describe('Due in the bill window', () => {
  it('needs a guest before the bill can go on due', async () => {
    const calls = mockApi({
      'GET /api/customers?search=98765': () => reply(200, [{ id: 4, name: 'Asha', phone: '9876543210' }]),
      'POST /api/bills/7/due': () => reply(200, { ...BILL, dueCustomerId: 4, version: 3 }),
    });
    const onDone = vi.fn();
    wrap(<DuePanel bill={BILL} due={500} isApprover={false} onDone={onDone} onCancel={() => {}} />);
    const save = screen.getByRole('button', { name: 'Put on due' });
    expect(save).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Guest mobile number'), { target: { value: '98765' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find' }));
    fireEvent.click(await screen.findByRole('radio', { name: /Asha/ }));
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls.find((c) => c.key === 'POST /api/bills/7/due').body).toEqual({ customerId: 4, version: 2 });
  });

  it('adds a new guest only with their consent', async () => {
    const calls = mockApi({
      'GET /api/customers?search=9876543210': () => reply(200, []),
      'POST /api/customers': (body) => reply(201, { id: 9, name: body.name, phone: body.phone }),
    });
    wrap(<DuePanel bill={BILL} due={500} isApprover={false} onDone={() => {}} onCancel={() => {}} />);
    fireEvent.change(screen.getByLabelText('Guest mobile number'), { target: { value: '9876543210' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Add guest' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The guest must agree to be saved in the guest list.');
    expect(calls.some((c) => c.key === 'POST /api/customers')).toBe(false);

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Add guest' }));
    expect(await screen.findByTestId('due-chosen')).toHaveTextContent('Asha');
    expect(calls.find((c) => c.key === 'POST /api/customers').body).toEqual({ name: 'Asha', phone: '9876543210', consent: true });
  });

  it('shows the limit message and asks for a manager PIN', async () => {
    let tries = 0;
    const calls = mockApi({
      'GET /api/customers?search=98765': () => reply(200, [{ id: 4, name: 'Asha', phone: '9876543210' }]),
      'POST /api/bills/7/due': () => {
        tries += 1;
        return tries === 1
          ? reply(403, { code: 'pin-required', message: 'Asha would owe 5500 rupees, more than the limit of 5000 rupees. A manager PIN is needed.' })
          : reply(200, { ...BILL, dueCustomerId: 4 });
      },
    });
    const onDone = vi.fn();
    wrap(<DuePanel bill={BILL} due={500} isApprover={false} onDone={onDone} onCancel={() => {}} />);
    fireEvent.change(screen.getByLabelText('Guest mobile number'), { target: { value: '98765' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find' }));
    fireEvent.click(await screen.findByRole('radio', { name: /Asha/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Put on due' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('more than the limit of 5000 rupees');

    fireEvent.change(screen.getByLabelText('Manager PIN'), { target: { value: '4321' } });
    fireEvent.click(screen.getByRole('button', { name: 'Put on due' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(calls.filter((c) => c.key === 'POST /api/bills/7/due')[1].body).toEqual({ customerId: 4, version: 2, approverPin: '4321' });
  });

  it('hides the Due button while pay later is off, and marks a bill already on due', async () => {
    mockApi({ 'GET /api/dues/settings': () => reply(200, { dueEnabled: false, maxDuePerGuest: 5000 }) });
    const { unmount } = wrap(<DueSection bill={BILL} due={500} isApprover={false} onDone={() => {}} />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByTestId('bill-due')).toBeNull();
    unmount();

    mockApi({ 'GET /api/dues/settings': () => reply(200, { dueEnabled: true, maxDuePerGuest: 5000 }) });
    const second = wrap(<DueSection bill={BILL} due={500} isApprover={false} onDone={() => {}} />);
    expect(await screen.findByTestId('bill-due')).toHaveTextContent('Pay later (due)');
    second.unmount();

    wrap(<DueSection bill={{ ...BILL, dueCustomerId: 4 }} due={500} isApprover={false} onDone={() => {}} />);
    expect(screen.getByTestId('bill-on-due')).toHaveTextContent('On due');
  });
});

describe('Dues page', () => {
  it('collects part of a due bill and refuses more than is due', async () => {
    let owed = 500;
    const calls = mockApi({
      'GET /api/dues': () => reply(200, owed > 0 ? [{ customerId: 4, name: 'Asha', phone: '9876543210', bills: 1, total: owed, oldestAt: '2026-12-10T08:00:00Z' }] : []),
      'GET /api/dues/4': () => reply(200, { customerId: 4, name: 'Asha', phone: '9876543210', total: owed,
        bills: owed > 0 ? [{ billId: 7, invoiceNumber: 'INV/26-27/000007', businessDate: '2026-12-10', dueAt: '2026-12-10T08:00:00Z', total: 500, paid: 500 - owed, due: owed, version: 3 }] : [] }),
      'POST /api/bills/7/payments': (body) => { owed -= body.amount; return reply(200, { ...BILL, invoiceNumber: 'INV/26-27/000007' }); },
    });
    wrap(<DuesPage />);
    expect(await screen.findByTestId('dues-total')).toHaveTextContent('500');
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    const amount = await screen.findByLabelText('Amount to collect');
    fireEvent.change(amount, { target: { value: '600' } });
    fireEvent.click(screen.getByRole('button', { name: 'Collect' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Type an amount above 0 and up to');
    expect(calls.some((c) => c.key === 'POST /api/bills/7/payments')).toBe(false);

    fireEvent.change(amount, { target: { value: '200' } });
    fireEvent.click(screen.getByRole('button', { name: 'UPI' }));
    fireEvent.click(screen.getByRole('button', { name: 'Collect' }));
    await waitFor(() => expect(screen.getByTestId('dues-total')).toHaveTextContent('300'));
    expect(calls.find((c) => c.key === 'POST /api/bills/7/payments').body).toEqual({ method: 'Upi', amount: 200, version: 3 });
  });

  it('shows the plan message when pay later is not in the plan', async () => {
    mockApi({ 'GET /api/dues': () => reply(403, { message: 'Pay later (due) is not in your plan. Ask your provider to switch it on.' }) });
    wrap(<DuesPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('is not in your plan');
  });
});
