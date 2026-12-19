// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import BillDialog from './BillDialog';

// BILLUI1b (Mahesh, 19 Dec 2026): with the split panel and Customer GST details in the same row, both used key={bill.id};
// the same key twice made React keep a second split panel after the first share was paid, and the shares stayed
// greyed out (e2e SPLIT2 failed). Each now has its own key.
const BILL = { id: 7, orderId: 3, invoiceNumber: 'INV/26-27/000007', status: 'Unpaid', total: 300, discount: 0, amountPaid: 0, amountDue: 300, version: 1, payments: [] };
const AFTER = { ...BILL, amountPaid: 100, amountDue: 200, version: 2, payments: [{ id: 1, method: 'Cash', amount: 100 }] };
const SHARES = { shares: [1, 2, 3].map((n) => ({ number: n, of: 3, percent: null, amount: 100 })) };

function mockApi() {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url}`;
    calls.push(key);
    const ok = (body) => ({ ok: true, status: 200, json: async () => body });
    if (url === '/api/auth/me') return ok({ email: 'x@test.local', roles: ['cashier'] });
    if (url === '/api/print-settings') return ok({ paperWidth: 80, printLanguage: 'en', upiReady: false });
    if (url === '/api/me/capabilities') return ok({ capabilities: ['tips'] });
    if (key === 'GET /api/orders/3/bill') return ok(BILL);
    if (key === 'GET /api/bills/7/shares?parts=3') return ok(SHARES);
    if (key === 'POST /api/bills/7/payments') return ok(AFTER);
    return { ok: false, status: 404, json: async () => ({}) };
  }));
  return calls;
}

const renderDialog = () => render(
  <I18nProvider initialLang="en"><AuthProvider><ToastProvider><BillDialog orderId={3} onClose={() => {}} /></ToastProvider></AuthProvider></I18nProvider>
);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('BILLUI1b split bill inside the extras row', () => {
  it('after the first share is paid the same panel stays, and the next share can be paid', async () => {
    const calls = mockApi();
    renderDialog();
    fireEvent.click(await screen.findByTestId('bill-split'));
    fireEvent.change(screen.getByLabelText('Number of people'), { target: { value: '3' } });
    fireEvent.click(screen.getByTestId('split-show'));
    fireEvent.click(await screen.findByTestId('split-cash-1'));
    await waitFor(() => expect(screen.getByTestId('split-share-1')).toHaveTextContent('Paid'));
    expect(screen.getAllByTestId('bill-split-panel')).toHaveLength(1);
    expect(screen.getByTestId('split-upi-2')).toBeEnabled();
    expect(calls.filter((c) => c === 'POST /api/bills/7/payments')).toHaveLength(1);
  });

  it('negative: no second Split bill button appears beside the open panel', async () => {
    mockApi();
    renderDialog();
    fireEvent.click(await screen.findByTestId('bill-split'));
    fireEvent.change(screen.getByLabelText('Number of people'), { target: { value: '3' } });
    fireEvent.click(screen.getByTestId('split-show'));
    fireEvent.click(await screen.findByTestId('split-cash-1'));
    await waitFor(() => expect(screen.getByTestId('split-share-1')).toHaveTextContent('Paid'));
    expect(screen.queryByTestId('bill-split')).toBeNull();
    expect(screen.getByRole('button', { name: 'Customer GST details' })).toBeInTheDocument();
  });
});
