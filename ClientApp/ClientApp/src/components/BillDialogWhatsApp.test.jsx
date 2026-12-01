// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import BillDialog from './BillDialog';

const BASE_BILL = {
  id: 7,
  orderId: 3,
  invoiceNumber: 'INV/26-27/000007',
  status: 'Paid',
  total: 200,
  discount: 0,
  amountPaid: 200,
  amountDue: 0,
  version: 1,
  payments: [],
  store: { restaurantName: 'Anand Thali' },
  lines: [{ itemName: 'Thali', quantity: 1, amount: 200 }],
  shareToken: 'wa2-share-tok',
};

function mockApi(bill = BASE_BILL) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url}`;
    const body = options?.body ? JSON.parse(options.body) : undefined;
    calls.push({ key, body });
    if (url === '/api/auth/me') return { ok: true, status: 200, json: async () => ({ email: 'x@test.local', roles: ['cashier'] }) };
    if (url === '/api/print-settings') return { ok: true, status: 200, json: async () => ({ paperWidth: 80, printLanguage: 'en', upiReady: false }) };
    if (url === '/api/me/capabilities') return { ok: true, status: 200, json: async () => ({ capabilities: ['tables'] }) };
    if (key === 'GET /api/orders/3/bill') return { ok: true, status: 200, json: async () => bill };
    if (key === 'PUT /api/bills/7/customer-phone') return { ok: true, status: 200, json: async () => ({ ...bill, customerPhone: body.phone }) };
    return { ok: false, status: 404, json: async () => ({}) };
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

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Bill on WhatsApp to customer number (WA1)', () => {
  it('opens wa.me/91... directly when the bill already has a customer phone', async () => {
    const calls = mockApi({ ...BASE_BILL, customerPhone: '9876543210' });
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    renderDialog();

    fireEvent.click(await screen.findByRole('button', { name: 'Send on WhatsApp' }, { timeout: 5000 }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0]).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
    expect(decodeURIComponent(open.mock.calls[0][0])).toContain('/bill/wa2-share-tok');
    expect(screen.queryByLabelText('Customer WhatsApp number')).not.toBeInTheDocument();
    expect(calls.some((c) => c.key.includes('customer-phone'))).toBe(false);
  });

  it('asks for number when missing, validates 10-digit Indian mobile, cleans +91/0, and saves for next click', async () => {
    const calls = mockApi({ ...BASE_BILL, customerPhone: null });
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    renderDialog();

    fireEvent.click(await screen.findByRole('button', { name: 'Send on WhatsApp' }, { timeout: 5000 }));
    const ask = screen.getByRole('dialog', { name: 'Customer WhatsApp number' });
    const input = within(ask).getByLabelText('Customer WhatsApp number');

    for (const bad of ['987654321', '98765abc10', '5876543210']) {
      fireEvent.change(input, { target: { value: bad } });
      fireEvent.click(within(ask).getByRole('button', { name: 'Send' }));
      expect(within(ask).getByText('Enter a 10-digit mobile number')).toBeInTheDocument();
    }
    expect(open).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '+91 98765-43210' } });
    fireEvent.click(within(ask).getByRole('button', { name: 'Send' }));

    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0]).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
    expect(calls.filter((c) => c.key === 'PUT /api/bills/7/customer-phone').map((c) => c.body)).toEqual([{ phone: '9876543210' }]);

    // Second send goes straight to chat without asking again.
    fireEvent.click(screen.getByRole('button', { name: 'Send on WhatsApp' }));
    expect(open).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('dialog', { name: 'Customer WhatsApp number' })).not.toBeInTheDocument();
  });

  it('cleans 0-prefixed numbers and Cancel sends nothing', async () => {
    const calls = mockApi({ ...BASE_BILL, customerPhone: null });
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    renderDialog();

    fireEvent.click(await screen.findByRole('button', { name: 'Send on WhatsApp' }, { timeout: 5000 }));
    const ask = screen.getByRole('dialog', { name: 'Customer WhatsApp number' });
    fireEvent.click(within(ask).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog', { name: 'Customer WhatsApp number' })).not.toBeInTheDocument();
    expect(open).not.toHaveBeenCalled();
    expect(calls.some((c) => c.key.includes('customer-phone'))).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Send on WhatsApp' }));
    const ask2 = screen.getByRole('dialog', { name: 'Customer WhatsApp number' });
    fireEvent.change(within(ask2).getByLabelText('Customer WhatsApp number'), { target: { value: '09876543210' } });
    fireEvent.click(within(ask2).getByRole('button', { name: 'Send' }));
    expect(open.mock.calls[0][0]).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
  });
});
