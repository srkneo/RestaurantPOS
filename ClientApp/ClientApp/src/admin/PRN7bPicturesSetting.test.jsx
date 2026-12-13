// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { I18nProvider } from '../i18n/I18nContext';
import { ToastProvider } from '../ui/ToastContext';
import BillingSettingsPage from './BillingSettingsPage';

// PRN7b: Billing settings has the owner switch Print logo and pictures on bills (off by default) with a note that
// Gujarati or Hindi labels and dish names need it on. An older server without the field: nothing shown or sent.

const LABEL = 'Print logo and pictures on bills';
const HINT = "Off: Bluetooth, USB and shop PC printers get plain English text and the printer's own QR codes, which print fast and clean. Turn it on for Gujarati or Hindi labels and dish names, and for the logo. The print window is not affected.";

const BILLING = {
  taxMode: 'None', pricesIncludeTax: false, billPrefix: 'INV', upiId: null, upiName: null, paperWidth: 80, printLanguage: 'en',
  logoOnBill: false, billQrOnBill: false, picturesOnBill: false,
};

function mockBilling(current = BILLING) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ url, options });
    if (options?.method === 'PUT') return { ok: true, status: 200, json: async () => JSON.parse(options.body) };
    return { ok: true, status: 200, json: async () => current };
  }));
  return calls;
}

const renderBilling = (lang = 'en') => render(<I18nProvider initialLang={lang}><ToastProvider><BillingSettingsPage /></ToastProvider></I18nProvider>);
const billingPut = (calls) => calls.find((c) => c.options?.method === 'PUT');

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PRN7b Print logo and pictures on bills switch', () => {
  it('is off by default with its note, and saves it on', async () => {
    const calls = mockBilling();
    renderBilling();
    const box = await screen.findByLabelText(LABEL, {}, { timeout: 5000 });
    expect(box).not.toBeChecked();
    expect(screen.getByText(HINT)).toBeInTheDocument();
    fireEvent.click(box);
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);
    expect(await screen.findByText('Billing settings saved.')).toBeInTheDocument();
    const body = JSON.parse(billingPut(calls).options.body);
    expect(body.picturesOnBill).toBe(true);
    expect(body.logoOnBill).toBe(false);
  });

  it('a saved on value shows checked and saving without a change keeps it on', async () => {
    const calls = mockBilling({ ...BILLING, picturesOnBill: true });
    renderBilling();
    expect(await screen.findByLabelText(LABEL, {}, { timeout: 5000 })).toBeChecked();
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);
    expect(await screen.findByText('Billing settings saved.')).toBeInTheDocument();
    expect(JSON.parse(billingPut(calls).options.body).picturesOnBill).toBe(true);
  });

  it('an older server without the switch shows none and sends none (negative)', async () => {
    const { picturesOnBill, ...older } = BILLING;
    const calls = mockBilling(older);
    renderBilling();
    expect(await screen.findByLabelText('Bill number prefix', {}, { timeout: 5000 })).toHaveValue('INV');
    expect(screen.queryByLabelText(LABEL)).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]);
    expect(await screen.findByText('Billing settings saved.')).toBeInTheDocument();
    expect('picturesOnBill' in JSON.parse(billingPut(calls).options.body)).toBe(false);
    expect(picturesOnBill).toBe(false);
  });
});
