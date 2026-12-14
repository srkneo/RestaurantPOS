// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { AuthProvider } from '../AuthContext';
import { ToastProvider } from '../ui/ToastContext';
import BillDialog from './BillDialog';
import { billWhatsAppUrl } from './billShare';
import en from '../i18n/en.json';
import hi from '../i18n/hi.json';
import gu from '../i18n/gu.json';

// CHG1b (Mahesh, 13 Dec 2026): packing and delivery charges in the bill window, the WhatsApp text and three languages.
const MADE = {
  id: 9, orderId: 3, invoiceNumber: 'INV/26-27/000009', status: 'Unpaid', total: 448, discount: 0, amountPaid: 0, amountDue: 448,
  version: 1, payments: [], store: { restaurantName: 'Anand Thali' }, packingCharge: 0, deliveryCharge: 50,
  lines: [{ itemName: 'Thali', quantity: 2, amount: 398 }, { itemName: 'Delivery charge', chargeKind: 'Delivery', quantity: 1, amount: 50 }],
};

function mockApi(orderType) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options?.method ?? 'GET'} ${url}`;
    const body = options?.body ? JSON.parse(options.body) : undefined;
    calls.push({ key, body });
    if (url === '/api/auth/me') return { ok: true, status: 200, json: async () => ({ email: 'x@test.local', roles: ['cashier'] }) };
    if (url === '/api/print-settings') return { ok: true, status: 200, json: async () => ({ paperWidth: 80, printLanguage: 'en', upiReady: false }) };
    if (url === '/api/me/capabilities') return { ok: true, status: 200, json: async () => ({ capabilities: ['tables'] }) };
    if (key === 'GET /api/orders/3') return { ok: true, status: 200, json: async () => ({ id: 3, orderType }) };
    if (key === 'POST /api/orders/3/bill') return { ok: true, status: 201, json: async () => MADE };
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

describe('CHG1b packing and delivery charges', () => {
  it('shows both charge boxes for delivery, sends 0 to remove one, and lists the charge that is left', async () => {
    const calls = mockApi('Delivery');
    renderDialog();
    fireEvent.change(await screen.findByLabelText('Packing charge (₹)'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Delivery charge (₹)'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Make bill' }));
    expect(await screen.findByTestId('bill-delivery-line')).toHaveTextContent('50');
    expect(screen.queryByTestId('bill-packing-line')).not.toBeInTheDocument();
    expect(calls.find((c) => c.key === 'POST /api/orders/3/bill').body).toEqual({ packingCharge: 0, deliveryCharge: 50 });
  });

  it('takeaway shows the packing box only and an empty box keeps the usual charge', async () => {
    const calls = mockApi('Takeaway');
    renderDialog();
    expect(await screen.findByLabelText('Packing charge (₹)')).toBeInTheDocument();
    expect(screen.queryByLabelText('Delivery charge (₹)')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Make bill' }));
    await screen.findByTestId('bill-delivery-line');
    expect(calls.find((c) => c.key === 'POST /api/orders/3/bill').body).toEqual({});
  });

  it('dine-in has no charge boxes', async () => {
    mockApi('DineIn');
    renderDialog();
    expect(await screen.findByRole('button', { name: 'Make bill' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Packing charge (₹)')).not.toBeInTheDocument();
  });

  it('refuses a negative or too-high charge without calling the server', async () => {
    const calls = mockApi('Delivery');
    renderDialog();
    fireEvent.change(await screen.findByLabelText('Packing charge (₹)'), { target: { value: '-5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Make bill' }));
    expect(await screen.findByText(en['bill.badCharge'])).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Packing charge (₹)'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Delivery charge (₹)'), { target: { value: '1001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Make bill' }));
    expect(await screen.findByText(en['bill.badCharge'])).toBeInTheDocument();
    expect(calls.some((c) => c.key === 'POST /api/orders/3/bill')).toBe(false);
  });

  it('the WhatsApp text names the charge in the reader language', () => {
    const t = (key, vars = {}) => Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, v), gu[key] ?? key);
    const text = decodeURIComponent(billWhatsAppUrl(MADE, t).split('text=')[1]);
    expect(text).toContain(gu['print.chargeDelivery']);
    expect(text).not.toContain('Delivery charge');
  });

  it('has every charge text in English, Hindi and Gujarati', () => {
    for (const key of ['settings.packingCharge', 'settings.deliveryCharge', 'settings.chargesHelp', 'bill.packingCharge', 'bill.deliveryCharge',
      'bill.usualCharge', 'bill.chargeHint', 'bill.badCharge', 'print.chargePacking', 'print.chargeDelivery']) {
      for (const dict of [en, hi, gu]) expect(dict[key], key).toBeTruthy();
    }
  });
});
