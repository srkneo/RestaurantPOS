// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import BillDialog from './BillDialog';

vi.mock('../CapabilityContext', () => ({ useCapabilities: () => ({ has: (key) => key === 'due', type: null }) }));

// DUE2 (owner, 24 Dec 2026): after Put on due the bill window still asked for the payment, and Record payment made the bill paid.
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const BILL = {
  id: 121, orderId: 3, invoiceNumber: 'INV/26-27/000121', status: 'Unpaid', itemsTotal: 500, discount: 0, cgst: 0, sgst: 0, roundOff: 0,
  total: 500, amountPaid: 0, amountDue: 500, version: 2, payments: [], dueCustomerId: 4, dueAt: '2026-12-24T12:00:00Z',
  lines: [{ itemName: 'Thali', quantity: 1, unitPrice: 500, amount: 500, chargeKind: null }],
};

async function open(data, order = { id: 3, status: 'Received', tableId: null }) {
  const calls = [];
  const onClose = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    calls.push(`${init?.method ?? 'GET'} ${url}`);
    const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
    if (url === '/api/auth/me') return reply(200, { email: 'x@test.local', roles: ['cashier'] });
    if (url === '/api/print-settings') return reply(200, { paperWidth: 80, printLanguage: 'en' });
    if (url === '/api/dues/settings') return reply(200, { dueEnabled: true, maxDuePerGuest: 5000 });
    if (url === '/api/orders/3/bill') return reply(200, data);
    if (url === '/api/orders/3') return reply(200, order);
    if (url === '/api/orders/3/done') return reply(200, { done: true });
    if (url === '/api/bills/121/payments') return reply(200, { ...data, status: 'Paid', amountPaid: 500, amountDue: 0, version: 3, payments: [{ id: 1, method: 'Cash', amount: 500 }] });
    return reply(404, {});
  }));
  render(
    <I18nProvider><AuthProvider><ToastProvider><BillDialog orderId={3} onClose={onClose} /></ToastProvider></AuthProvider></I18nProvider>,
  );
  await screen.findByTestId('bill-items-list', {}, { timeout: 5000 });
  return { calls, onClose };
}

describe('DUE2 a bill on due', () => {
  it('says that the bill is finished and asks for no payment', async () => {
    await open(BILL);
    const box = screen.getByTestId('bill-pay-later');
    expect(box).toHaveTextContent('On due: ₹500.00');
    expect(box).toHaveTextContent('take the money under Orders, Dues');
    expect(screen.queryByTestId('bill-pay')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Record payment' })).toBeNull();
    expect(screen.queryByTestId('bill-add-items')).toBeNull();
    expect(screen.queryByTestId('bill-split')).toBeNull();
  });

  it('negative: Enter and Shift+C take no payment', async () => {
    const { calls } = await open(BILL);
    fireEvent.keyDown(window, { key: 'Enter' });
    fireEvent.keyDown(window, { key: 'C', shiftKey: true });
    fireEvent.keyDown(document.body, { key: 'C', shiftKey: true });
    await waitFor(() => expect(screen.getByTestId('bill-pay-later')).toBeInTheDocument());
    expect(calls.filter((c) => c.startsWith('POST'))).toEqual([]);
  });

  it('The guest pays now brings the payment back; after it the bill is paid and not on due', async () => {
    const { calls } = await open(BILL);
    fireEvent.click(screen.getByRole('button', { name: 'The guest pays now' }));
    expect(screen.queryByTestId('bill-pay-later')).toBeNull();
    expect(screen.getByTestId('bill-on-due')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));
    expect(await screen.findByText('Paid in full')).toBeInTheDocument();
    expect(calls).toContain('POST /api/bills/121/payments');
    expect(screen.queryByTestId('bill-on-due')).toBeNull();
  });

  it('the guest can leave the table although the bill is not paid', async () => {
    const { calls, onClose } = await open(BILL, { id: 3, status: 'Received', tableId: 6 });
    fireEvent.click(await screen.findByRole('button', { name: 'Customer left (free the table)' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(calls).toContain('POST /api/orders/3/done');
  });

  it('negative: an unpaid bill that is not on due keeps the payment', async () => {
    await open({ ...BILL, dueCustomerId: null, dueAt: null });
    expect(screen.getByTestId('bill-pay')).toBeInTheDocument();
    expect(screen.queryByTestId('bill-pay-later')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Customer left (free the table)' })).toBeNull();
  });
});
