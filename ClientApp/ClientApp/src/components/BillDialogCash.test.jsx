// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import BillDialog, { quickCashNotes } from './BillDialog';

const billFor = (amountDue) => ({
  id: 7,
  orderId: 3,
  invoiceNumber: 'INV/26-27/000007',
  status: 'Unpaid',
  total: amountDue,
  discount: 0,
  amountPaid: 0,
  amountDue,
  version: 1,
  payments: [],
});

function mockApi(routes) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url}`;
    calls.push({ key, body: options?.body ? JSON.parse(options.body) : undefined });
    if (url === '/api/auth/me') return { ok: true, status: 200, json: async () => ({ email: 'x@test.local', roles: ['cashier'] }) };
    if (url === '/api/print-settings') return { ok: true, status: 200, json: async () => ({ paperWidth: 80, printLanguage: 'en', upiReady: true }) };
    if (url === '/api/me/capabilities') return { ok: true, status: 200, json: async () => ({ capabilities: ['tables', 'tips'] }) };
    const route = routes[key];
    if (!route) return { ok: false, status: 404, json: async () => ({}) };
    const r = typeof route === 'function' ? route() : route;
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body };
  }));
  return calls;
}

const renderDialog = () => render(
  <I18nProvider initialLang="en">
    <AuthProvider>
      <ToastProvider>
        <BillDialog orderId={3} onClose={() => {}} />
      </ToastProvider>
    </AuthProvider>
  </I18nProvider>
);

const posted = (calls, key) => calls.filter((c) => c.key === key).map((c) => c.body);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Faster cash payment (PAY1)', () => {
  it('computes next notes without duplicates and at most 3 notes above the amount', () => {
    expect(quickCashNotes(105)).toEqual([110, 200, 500]);
    expect(quickCashNotes(105.5)).toEqual([110, 200, 500]);
    expect(quickCashNotes(1240)).toEqual([1300, 1500, 2000]);
    expect(quickCashNotes(2000)).toEqual([]);
    expect(quickCashNotes(0)).toEqual([]);
    expect(quickCashNotes(NaN)).toEqual([]);
  });

  it('empty Cash received means exact amount (Give back ₹0.00) and records payment immediately', async () => {
    const bill = billFor(105);
    const calls = mockApi({
      'GET /api/orders/3/bill': { status: 200, body: bill },
      'POST /api/bills/7/payments': {
        status: 200,
        body: { ...bill, status: 'Paid', amountPaid: 105, amountDue: 0, version: 2, payments: [{ id: 1, method: 'Cash', amount: 105, tendered: 105, change: 0 }] },
      },
    });
    renderDialog();

    const tendered = await screen.findByLabelText('Cash received', {}, { timeout: 5000 });
    expect(tendered).toHaveAttribute('placeholder', 'Exact amount');
    expect(tendered).toHaveValue('');
    expect(screen.getByText('Give back ₹0.00')).toBeInTheDocument();

    const record = screen.getByRole('button', { name: 'Record payment' });
    expect(record).toBeEnabled();
    fireEvent.click(record);

    expect(await screen.findByText('Paid in full')).toBeInTheDocument();
    expect(posted(calls, 'POST /api/bills/7/payments')).toEqual([
      { method: 'Cash', amount: 105, tendered: 105, reference: null, version: 1 },
    ]);
  });

  it('shows quick buttons for 105, 1240, and 2000 (Exact only when no higher note)', async () => {
    mockApi({ 'GET /api/orders/3/bill': { status: 200, body: billFor(105) } });
    renderDialog();
    await screen.findByLabelText('Cash received', {}, { timeout: 5000 });
    let group = screen.getByRole('group', { name: 'Quick cash amounts' });
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['Exact', '₹110', '₹200', '₹500']);
    cleanup();
    vi.unstubAllGlobals();

    mockApi({ 'GET /api/orders/3/bill': { status: 200, body: billFor(1240) } });
    renderDialog();
    await screen.findByLabelText('Cash received', {}, { timeout: 5000 });
    group = screen.getByRole('group', { name: 'Quick cash amounts' });
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['Exact', '₹1,300', '₹1,500', '₹2,000']);
    cleanup();
    vi.unstubAllGlobals();

    mockApi({ 'GET /api/orders/3/bill': { status: 200, body: billFor(2000) } });
    renderDialog();
    await screen.findByLabelText('Cash received', {}, { timeout: 5000 });
    group = screen.getByRole('group', { name: 'Quick cash amounts' });
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['Exact']);
  });

  it('tapping a quick button fills Cash received and shows the right Give back', async () => {
    mockApi({ 'GET /api/orders/3/bill': { status: 200, body: billFor(105) } });
    renderDialog();

    await screen.findByLabelText('Cash received', {}, { timeout: 5000 });
    fireEvent.click(screen.getByRole('button', { name: '₹200' }));
    expect(screen.getByLabelText('Cash received')).toHaveValue('200');
    expect(screen.getByText('Give back ₹95.00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Exact' }));
    expect(screen.getByLabelText('Cash received')).toHaveValue('105');
    expect(screen.getByText('Give back ₹0.00')).toBeInTheDocument();
  });

  it('shows warning and keeps Record payment disabled when Cash received is below the amount', async () => {
    const calls = mockApi({ 'GET /api/orders/3/bill': { status: 200, body: billFor(105) } });
    renderDialog();

    fireEvent.change(await screen.findByLabelText('Cash received', {}, { timeout: 5000 }), { target: { value: '100' } });
    expect(screen.getByText('Cash received is less than the amount.')).toBeInTheDocument();
    expect(screen.queryByText(/Give back/)).not.toBeInTheDocument();
    const record = screen.getByRole('button', { name: 'Record payment' });
    expect(record).toBeDisabled();
    fireEvent.click(record);
    expect(posted(calls, 'POST /api/bills/7/payments')).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'UPI' }));
    expect(screen.queryByRole('group', { name: 'Quick cash amounts' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record payment' })).toBeEnabled();
  });
});
