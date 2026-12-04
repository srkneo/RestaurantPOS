// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import { clearAbout } from '../about/about';
import PlatformSupportPage from './PlatformSupportPage';

function mockApi(putPay = { ok: true, status: 200, body: { upiId: 'vyom@okaxis', upiName: 'Vyom Solutions', defaultGraceDays: 12 } }) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    const method = options.method || 'GET';
    calls.push({ url, method, body: options.body ? JSON.parse(options.body) : null });
    if (url === '/api/platform/support') {
      return { ok: true, status: 200, json: async () => ({ companyName: 'Vyom Solutions', productName: 'AllInOne POS', phone: '', whatsApp: '', email: '', hours: '', website: '' }) };
    }
    if (url === '/api/platform/payment-settings') {
      if (method === 'PUT') return { ok: putPay.ok, status: putPay.status, json: async () => putPay.body };
      return { ok: true, status: 200, json: async () => ({ upiId: 'old@upi', upiName: 'Old Name', defaultGraceDays: 10 }) };
    }
    return { ok: false, status: 404, json: async () => null };
  }));
  return calls;
}

const renderPage = () => render(<I18nProvider><ToastProvider><PlatformSupportPage /></ToastProvider></I18nProvider>);

afterEach(() => {
  cleanup();
  clearAbout();
  vi.unstubAllGlobals();
});

describe('Platform UPI payment settings (SUB1c)', () => {
  it('loads and saves UPI ID, payee name and default grace days', async () => {
    const calls = mockApi();
    renderPage();

    expect(await screen.findByDisplayValue('old@upi', {}, { timeout: 5000 })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('UPI ID'), { target: { value: ' vyom@okaxis ' } });
    fireEvent.change(screen.getByLabelText('UPI payee name'), { target: { value: 'Vyom Solutions' } });
    fireEvent.change(screen.getByLabelText('Default grace days'), { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save payment settings' }));

    expect(await screen.findByText('Payment settings saved.')).toBeInTheDocument();
    const put = calls.find((c) => c.url === '/api/platform/payment-settings' && c.method === 'PUT');
    expect(put.body).toEqual({ upiId: 'vyom@okaxis', upiName: 'Vyom Solutions', defaultGraceDays: 12 });
  });

  it('shows server validation error when UPI ID is invalid', async () => {
    mockApi({ ok: false, status: 400, body: { errors: { upiid: ['Enter a UPI ID like name@bank.'] } } });
    renderPage();

    fireEvent.change(await screen.findByLabelText('UPI ID', {}, { timeout: 5000 }), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save payment settings' }));
    expect(await screen.findByText('Enter a UPI ID like name@bank.')).toBeInTheDocument();
  });
});
